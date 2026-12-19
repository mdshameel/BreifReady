import type { AnalyzeSummary, VerifiedRequirementDraft } from './api';
import type { ChecksRunStatus, CreateRequirementInput, Requirement, Section } from './types';

export interface AnalysisMergePlan {
  preserved: Requirement[];
  replaceableAi: Requirement[];
  incomingNew: CreateRequirementInput[];
  skippedDuplicates: number;
  summary: AnalyzeSummary;
  analyzedSourceIds: string[];
  checksStatus?: ChecksRunStatus;
}

function normalizeTitle(title: string): string {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

export function isUserProtectedRequirement(
  req: Requirement,
  editedRequirementIds: Set<string>
): boolean {
  if (req.origin === 'manual') return true;
  if (req.reviewed || req.completed) return true;
  if (editedRequirementIds.has(req.id)) return true;
  return false;
}

export function draftToCreateInput(
  draft: VerifiedRequirementDraft,
  sections: Section[]
): CreateRequirementInput {
  const matchedSection = draft.suggestedSection
    ? sections.find(
        (s) => s.name.trim().toLowerCase() === draft.suggestedSection!.trim().toLowerCase()
      )
    : undefined;

  return {
    title: draft.title,
    description: draft.description,
    category: draft.category,
    sourceId: draft.category === 'missing' ? null : draft.sourceId,
    location: draft.category === 'missing' ? null : draft.location,
    quote: draft.category === 'missing' ? null : draft.quote,
    quoteVerified: draft.category === 'missing' ? false : draft.quoteVerified,
    decisionNeeded: draft.decisionNeeded,
    questionForClient: draft.questionForClient,
    sectionId: matchedSection ? matchedSection.id : null,
    assigneeId: null,
    origin: 'ai',
    reviewed: false,
    completed: false,
    clientConfirmed: 'not_sent',
    ...(draft.checks !== undefined ? { checks: draft.checks } : {}),
  };
}

/**
 * Computes a diff-safe merge plan so re-running Gemini analysis NEVER deletes
 * manually added, reviewed, completed, or user-edited requirements.
 */
export function buildAnalysisMergePlan(params: {
  existing: Requirement[];
  editedRequirementIds: Set<string>;
  drafts: VerifiedRequirementDraft[];
  sections: Section[];
  summary: AnalyzeSummary;
  analyzedSourceIds: string[];
  checksStatus?: ChecksRunStatus;
}): AnalysisMergePlan {
  const preserved: Requirement[] = [];
  const replaceableAi: Requirement[] = [];

  for (const req of params.existing) {
    if (isUserProtectedRequirement(req, params.editedRequirementIds)) {
      preserved.push(req);
    } else {
      replaceableAi.push(req);
    }
  }

  const preservedTitleSet = new Set(preserved.map((r) => normalizeTitle(r.title)));
  const seenIncoming = new Set<string>();
  const incomingNew: CreateRequirementInput[] = [];
  let skippedDuplicates = 0;

  for (const draft of params.drafts) {
    const key = normalizeTitle(draft.title);
    if (!key || preservedTitleSet.has(key) || seenIncoming.has(key)) {
      skippedDuplicates += 1;
      continue;
    }
    seenIncoming.add(key);
    incomingNew.push(draftToCreateInput(draft, params.sections));
  }

  return {
    preserved,
    replaceableAi,
    incomingNew,
    skippedDuplicates,
    summary: params.summary,
    analyzedSourceIds: params.analyzedSourceIds,
    ...(params.checksStatus !== undefined ? { checksStatus: params.checksStatus } : {}),
  };
}

export function computeAttentionCount(requirements: Requirement[]): number {
  return requirements.filter(
    (r) =>
      r.category === 'unclear' ||
      r.category === 'missing' ||
      (!r.quoteVerified && r.origin === 'ai')
  ).length;
}
