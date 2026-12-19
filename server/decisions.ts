import { GoogleGenAI } from '@google/genai';
import { sanitizeSnippet } from './gemini.ts';
import type {
  AnalyzeSourceInput,
  RequirementChecksDraft,
  VerifiedRequirementDraft,
} from './verifyQuotes.ts';

export const DECISION_MODEL = 'gemini-decision-2';
export const DECISION_FALLBACK_MODEL = 'gemini-decision-1';
export const DECISIONS_TIMEOUT_MS = 10_000;

// Calibrated thresholds tuned on the Meridian sample project
export const EXPLICIT_PASS_THRESHOLD = 0.8;
export const EXPLICIT_WEAK_THRESHOLD = 0.5;
export const VAGUE_SCORE_THRESHOLD = 1.0;
export const SECTION_CHOICE_THRESHOLD = 0.6;

export const RESPONSIBILITY_UNCLEAR_OPTION = 'Responsibility unclear';
export const AUTOMATED_NOT_STATED_DECISION =
  'Not clearly stated in the source (automated check)';

export type DecisionsCheckStatus = 'done' | 'unavailable';

export interface DecisionNoulAnswer {
  type: 'noul';
  noul: number;
  confidence?: number;
}

export interface DecisionScoreAnswer {
  type: 'score';
  score: number;
  confidence?: number;
  probabilities?: Record<string, number>;
}

export interface DecisionChoiceAnswer {
  type: 'choice';
  choice: string;
  confidence?: number;
  probabilities?: Record<string, number>;
}

export type DecisionAnswer =
  | DecisionNoulAnswer
  | DecisionScoreAnswer
  | DecisionChoiceAnswer;

export type DecisionQuestionSpec =
  | {
      type: 'noul';
      instructions: string;
      criteria?: { true_description?: string; false_description?: string };
    }
  | {
      type: 'score';
      instructions: string;
      criteria: string[];
    }
  | {
      type: 'choice';
      instructions: string;
      criteria: Record<string, string>;
    };

export interface DecisionsCreateRequest {
  model: string;
  input: string;
  questions: Record<string, DecisionQuestionSpec>;
}

export interface DecisionsCreateResponse {
  answers?: Record<string, DecisionAnswer>;
}

export type DecisionsCaller = (
  req: DecisionsCreateRequest
) => Promise<DecisionsCreateResponse>;

let decisionsClient: GoogleGenAI | null = null;
let decisionsClientKey: string | undefined;

export function getDecisionsGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured.');
  }
  if (!decisionsClient || decisionsClientKey !== apiKey) {
    decisionsClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    decisionsClientKey = apiKey;
  }
  return decisionsClient;
}

function isModelNotFoundError(err: unknown): boolean {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  const lower = raw.toLowerCase();
  const status =
    err && typeof err === 'object' && 'status' in err
      ? Number((err as { status?: unknown }).status)
      : undefined;
  return (
    status === 404 ||
    lower.includes('not_found') ||
    lower.includes('is not found') ||
    lower.includes('not supported for') ||
    /\b404\b/.test(lower)
  );
}

export async function callDecisionsWithModelFallback(
  caller: DecisionsCaller,
  req: Omit<DecisionsCreateRequest, 'model'>
): Promise<{ response: DecisionsCreateResponse; modelUsed: string }> {
  try {
    const response = await caller({ ...req, model: DECISION_MODEL });
    return { response, modelUsed: DECISION_MODEL };
  } catch (err) {
    if (isModelNotFoundError(err)) {
      const response = await caller({ ...req, model: DECISION_FALLBACK_MODEL });
      return { response, modelUsed: DECISION_FALLBACK_MODEL };
    }
    throw err;
  }
}

export function mapExplicitProbability(pYes: number): 'pass' | 'weak' | 'fail' {
  if (!Number.isFinite(pYes)) return 'fail';
  if (pYes >= EXPLICIT_PASS_THRESHOLD) return 'pass';
  if (pYes >= EXPLICIT_WEAK_THRESHOLD) return 'weak';
  return 'fail';
}

export function mapClarityScore(score: number): boolean {
  if (!Number.isFinite(score)) return true;
  return score < VAGUE_SCORE_THRESHOLD;
}

export function mapSectionChoice(params: {
  choice: string | undefined;
  probabilities?: Record<string, number>;
  confidence?: number;
  keyToSection: Map<string, string>;
}): { suggestedSection: string | null; placement: 'suggested' | 'uncertain' } {
  const { choice, probabilities, confidence, keyToSection } = params;
  if (!choice || choice === RESPONSIBILITY_UNCLEAR_OPTION) {
    return { suggestedSection: null, placement: 'uncertain' };
  }
  const matchedSection = keyToSection.get(choice);
  if (!matchedSection) {
    return { suggestedSection: null, placement: 'uncertain' };
  }
  const prob =
    probabilities && typeof probabilities[choice] === 'number'
      ? probabilities[choice]
      : typeof confidence === 'number'
        ? confidence
        : 0;
  if (prob >= SECTION_CHOICE_THRESHOLD) {
    return { suggestedSection: matchedSection, placement: 'suggested' };
  }
  return { suggestedSection: null, placement: 'uncertain' };
}

function buildSectionCriteria(sectionNames: string[]): {
  criteria: Record<string, string>;
  keyToSection: Map<string, string>;
} {
  const criteria: Record<string, string> = {};
  const keyToSection = new Map<string, string>();
  const seenLower = new Set<string>();

  for (const rawName of sectionNames) {
    const clean = rawName.trim();
    if (!clean) continue;
    const lower = clean.toLowerCase();
    if (lower === 'unassigned' || lower === RESPONSIBILITY_UNCLEAR_OPTION.toLowerCase()) {
      continue;
    }
    if (seenLower.has(lower)) continue;
    seenLower.add(lower);

    let key = clean.slice(0, 64);
    let suffix = 2;
    while (Object.prototype.hasOwnProperty.call(criteria, key)) {
      const tag = `_${suffix++}`;
      key = `${clean.slice(0, Math.max(1, 64 - tag.length))}${tag}`;
    }
    criteria[key] = `Requirements primarily belonging to the ${clean} section.`;
    keyToSection.set(key, clean);
  }

  criteria[RESPONSIBILITY_UNCLEAR_OPTION] =
    'Responsibility is unclear, spans multiple sections, or depends on an unresolved client decision.';

  return { criteria, keyToSection };
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Decisions verification timed out after ${timeoutMs}ms.`));
    }, timeoutMs);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

export interface DecisionsVerificationResult {
  requirements: VerifiedRequirementDraft[];
  downgradedCount: number;
  checksStatus: DecisionsCheckStatus;
  modelUsed: string | null;
}

function makeUnavailableChecks(
  requirements: VerifiedRequirementDraft[]
): VerifiedRequirementDraft[] {
  return requirements.map((req) => ({
    ...req,
    checks: {
      explicit: 'unavailable',
      vague: null,
      placement: 'unavailable',
    },
  }));
}

/**
 * Runs the 3 Gemini Decisions checks over already-extracted requirements:
 * - Check A: Explicit in source (yes/no per source for Confirmed items)
 * - Check B: Wording clarity (1 score call for Confirmed items)
 * - Check C: Section sorting (1 choice call for all items)
 * Never extracts requirements, never writes quotes, never logs source text,
 * and falls back gracefully with checksStatus: 'unavailable' on failure or timeout.
 */
export async function verifyWithDecisions(params: {
  requirements: VerifiedRequirementDraft[];
  sources: AnalyzeSourceInput[];
  sectionNames: string[];
  caller?: DecisionsCaller;
  timeoutMs?: number;
}): Promise<DecisionsVerificationResult> {
  const { requirements, sources, sectionNames, timeoutMs = DECISIONS_TIMEOUT_MS } = params;

  if (requirements.length === 0) {
    return {
      requirements: [],
      downgradedCount: 0,
      checksStatus: 'done',
      modelUsed: null,
    };
  }

  let caller: DecisionsCaller;
  try {
    if (params.caller) {
      caller = params.caller;
    } else {
      const ai = getDecisionsGeminiClient();
      caller = (req) =>
        ai.decisions.create(req as never) as Promise<DecisionsCreateResponse>;
    }
  } catch (err) {
    console.warn(
      `[Gemini Decisions] Unavailable (client init): ${JSON.stringify(
        sanitizeSnippet(err instanceof Error ? err.message : String(err))
      )}`
    );
    return {
      requirements: makeUnavailableChecks(requirements),
      downgradedCount: 0,
      checksStatus: 'unavailable',
      modelUsed: null,
    };
  }

  try {
    return await withTimeout(
      runDecisionsChecks({ requirements, sources, sectionNames, caller }),
      timeoutMs
    );
  } catch (err) {
    console.warn(
      `[Gemini Decisions] Failed or timed out, falling back to unavailable: ${JSON.stringify(
        sanitizeSnippet(err instanceof Error ? err.message : String(err))
      )}`
    );
    return {
      requirements: makeUnavailableChecks(requirements),
      downgradedCount: 0,
      checksStatus: 'unavailable',
      modelUsed: null,
    };
  }
}

async function runDecisionsChecks(params: {
  requirements: VerifiedRequirementDraft[];
  sources: AnalyzeSourceInput[];
  sectionNames: string[];
  caller: DecisionsCaller;
}): Promise<DecisionsVerificationResult> {
  const { requirements, sources, sectionNames, caller } = params;
  const sourceById = new Map<string, AnalyzeSourceInput>(sources.map((s) => [s.id, s]));

  // Group Confirmed requirement indices by sourceId for Check A
  const confirmedIndices: number[] = [];
  const confirmedBySource = new Map<string, number[]>();

  requirements.forEach((req, idx) => {
    if (req.category === 'confirmed') {
      confirmedIndices.push(idx);
      if (req.sourceId && sourceById.has(req.sourceId)) {
        const list = confirmedBySource.get(req.sourceId) ?? [];
        list.push(idx);
        confirmedBySource.set(req.sourceId, list);
      }
    }
  });

  let modelUsed: string | null = null;
  const checkALogs = new Map<number, { status: 'pass' | 'weak' | 'fail'; pYes: number }>();
  const checkBLogs = new Map<number, { vague: boolean; score: number }>();
  const checkCLogs = new Map<
    number,
    { suggestedSection: string | null; placement: 'suggested' | 'uncertain'; choice: string; prob: number }
  >();

  const tasks: Array<Promise<void>> = [];

  // Check A — Explicit in source (1 call per source that has Confirmed requirements)
  for (const [sourceId, indices] of confirmedBySource.entries()) {
    const source = sourceById.get(sourceId);
    if (!source || !source.text.trim()) continue;

    const questions: Record<string, DecisionQuestionSpec> = {};
    for (const idx of indices) {
      const req = requirements[idx];
      questions[`a_${idx}`] = {
        type: 'noul',
        instructions: `Does the source explicitly state this? Requirement: ${req.title}: ${req.description}. Answer yes only if the client clearly says it. Answer no if it is only implied, or is something the client will do or send rather than something to be built.`,
      };
    }

    tasks.push(
      callDecisionsWithModelFallback(caller, {
        input: source.text,
        questions,
      }).then(({ response, modelUsed: m }) => {
        modelUsed = modelUsed ?? m;
        const answers = response.answers ?? {};
        for (const idx of indices) {
          const ans = answers[`a_${idx}`];
          if (ans?.type === 'noul' && typeof ans.noul === 'number') {
            checkALogs.set(idx, {
              status: mapExplicitProbability(ans.noul),
              pYes: ans.noul,
            });
          }
        }
      })
    );
  }

  // Check B — Wording clarity (1 score call for Confirmed requirements)
  if (confirmedIndices.length > 0) {
    const inputB = requirements
      .map(
        (req, idx) =>
          `${idx + 1}. ${req.title}: ${req.description}${req.quote ? ` (Quote: "${req.quote}")` : ''}`
      )
      .join('\n');

    const questionsB: Record<string, DecisionQuestionSpec> = {};
    for (const idx of confirmedIndices) {
      const req = requirements[idx];
      questionsB[`b_${idx}`] = {
        type: 'score',
        instructions: `Rate the wording clarity of requirement #${idx + 1} (${req.title}).`,
        criteria: [
          'vague or subjective',
          'partly specific',
          'specific and buildable',
        ],
      };
    }

    tasks.push(
      callDecisionsWithModelFallback(caller, {
        input: inputB,
        questions: questionsB,
      }).then(({ response, modelUsed: m }) => {
        modelUsed = modelUsed ?? m;
        const answers = response.answers ?? {};
        for (const idx of confirmedIndices) {
          const ans = answers[`b_${idx}`];
          if (ans?.type === 'score' && typeof ans.score === 'number') {
            checkBLogs.set(idx, {
              vague: mapClarityScore(ans.score),
              score: ans.score,
            });
          }
        }
      })
    );
  }

  // Check C — Section sorting (1 choice call for all requirements)
  const { criteria: sectionCriteria, keyToSection } = buildSectionCriteria(sectionNames);
  if (keyToSection.size > 0) {
    const inputC = requirements
      .map((req, idx) => `${idx + 1}. [${req.category}] ${req.title}: ${req.description}`)
      .join('\n');

    const questionsC: Record<string, DecisionQuestionSpec> = {};
    requirements.forEach((req, idx) => {
      questionsC[`c_${idx}`] = {
        type: 'choice',
        instructions: `Which section should requirement #${idx + 1} (${req.title}) be placed in?`,
        criteria: sectionCriteria,
      };
    });

    tasks.push(
      callDecisionsWithModelFallback(caller, {
        input: inputC,
        questions: questionsC,
      }).then(({ response, modelUsed: m }) => {
        modelUsed = modelUsed ?? m;
        const answers = response.answers ?? {};
        requirements.forEach((_req, idx) => {
          const ans = answers[`c_${idx}`];
          if (ans?.type === 'choice') {
            const mapped = mapSectionChoice({
              choice: ans.choice,
              probabilities: ans.probabilities,
              confidence: ans.confidence,
              keyToSection,
            });
            const prob =
              ans.probabilities && typeof ans.probabilities[ans.choice] === 'number'
                ? ans.probabilities[ans.choice]
                : typeof ans.confidence === 'number'
                  ? ans.confidence
                  : 0;
            checkCLogs.set(idx, {
              suggestedSection: mapped.suggestedSection,
              placement: mapped.placement,
              choice: ans.choice,
              prob,
            });
          }
        });
      })
    );
  }

  await Promise.all(tasks);

  let downgradedCount = 0;

  const updated: VerifiedRequirementDraft[] = requirements.map((req, idx) => {
    const aRes = checkALogs.get(idx);
    const bRes = checkBLogs.get(idx);
    const cRes = checkCLogs.get(idx);

    const explicit: RequirementChecksDraft['explicit'] = aRes ? aRes.status : 'unavailable';
    const vague: boolean | null = bRes ? bRes.vague : null;
    const placement: RequirementChecksDraft['placement'] =
      keyToSection.size === 0
        ? 'uncertain'
        : cRes
          ? cRes.placement
          : 'unavailable';

    const suggestedSection =
      keyToSection.size === 0
        ? null
        : cRes
          ? cRes.suggestedSection
          : req.suggestedSection;

    let category = req.category;
    let decisionNeeded = req.decisionNeeded;

    if (explicit === 'fail' && category === 'confirmed') {
      category = 'unclear';
      decisionNeeded = AUTOMATED_NOT_STATED_DECISION;
      downgradedCount += 1;
    }

    return {
      ...req,
      category,
      decisionNeeded,
      suggestedSection,
      checks: {
        explicit,
        vague,
        placement,
      },
    };
  });

  // Server-only probability logging (NEVER log source text or quotes)
  const logRows = updated.map((req, idx) => {
    const a = checkALogs.get(idx);
    const b = checkBLogs.get(idx);
    const c = checkCLogs.get(idx);
    return {
      idx,
      title: req.title,
      category: req.category,
      explicit: req.checks?.explicit,
      explicitPYes: a ? Number(a.pYes.toFixed(4)) : null,
      vague: req.checks?.vague,
      clarityScore: b ? Number(b.score.toFixed(4)) : null,
      placement: req.checks?.placement,
      sectionChoice: c ? c.choice : null,
      sectionProb: c ? Number(c.prob.toFixed(4)) : null,
    };
  });
  console.info(
    `[Gemini Decisions] model=${modelUsed ?? 'none'} items=${updated.length} downgraded=${downgradedCount} results=${JSON.stringify(logRows)}`
  );

  return {
    requirements: updated,
    downgradedCount,
    checksStatus: 'done',
    modelUsed,
  };
}
