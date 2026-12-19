import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AUTOMATED_NOT_STATED_DECISION,
  DECISION_FALLBACK_MODEL,
  DECISION_MODEL,
  mapClarityScore,
  mapExplicitProbability,
  mapSectionChoice,
  RESPONSIBILITY_UNCLEAR_OPTION,
  verifyWithDecisions,
  type DecisionsCreateRequest,
  type DecisionsCreateResponse,
} from './decisions.ts';
import { buildAnalysisMergePlan } from '../src/lib/mergeAnalysis.ts';
import type { Requirement, Section } from '../src/lib/types.ts';
import type { AnalyzeSourceInput, VerifiedRequirementDraft } from './verifyQuotes.ts';

test('threshold mapping functions map explicit, clarity, and section choice accurately', () => {
  assert.equal(mapExplicitProbability(0.8), 'pass');
  assert.equal(mapExplicitProbability(0.95), 'pass');
  assert.equal(mapExplicitProbability(0.799), 'weak');
  assert.equal(mapExplicitProbability(0.5), 'weak');
  assert.equal(mapExplicitProbability(0.499), 'fail');
  assert.equal(mapExplicitProbability(0.1), 'fail');

  assert.equal(mapClarityScore(0.99), true);
  assert.equal(mapClarityScore(0.2), true);
  assert.equal(mapClarityScore(1.0), false);
  assert.equal(mapClarityScore(1.7), false);

  const keyToSection = new Map([
    ['Designer', 'Designer'],
    ['Frontend', 'Frontend'],
    ['Backend', 'Backend'],
  ]);

  assert.deepEqual(
    mapSectionChoice({
      choice: 'Frontend',
      probabilities: { Frontend: 0.6 },
      keyToSection,
    }),
    { suggestedSection: 'Frontend', placement: 'suggested' }
  );

  assert.deepEqual(
    mapSectionChoice({
      choice: 'Frontend',
      probabilities: { Frontend: 0.59 },
      keyToSection,
    }),
    { suggestedSection: null, placement: 'uncertain' }
  );

  assert.deepEqual(
    mapSectionChoice({
      choice: RESPONSIBILITY_UNCLEAR_OPTION,
      probabilities: { [RESPONSIBILITY_UNCLEAR_OPTION]: 0.88 },
      keyToSection,
    }),
    { suggestedSection: null, placement: 'uncertain' }
  );
});

test('verifyWithDecisions downgrades explicit fail, keeps weak as confirmed, flags vague, and replaces suggestedSection', async () => {
  const sources: AnalyzeSourceInput[] = [
    {
      id: 'src_wa',
      name: 'WhatsApp thread',
      type: 'text',
      text: 'Customers need a product catalog. We will send our SKU spreadsheet later.',
    },
  ];

  const drafts: VerifiedRequirementDraft[] = [
    {
      title: 'Product catalog with categories',
      description: 'Browsable catalog with categories.',
      category: 'confirmed',
      sourceId: 'src_wa',
      location: 'WhatsApp',
      quote: 'Customers need a product catalog.',
      quoteVerified: true,
      decisionNeeded: null,
      questionForClient: null,
      suggestedSection: 'Other', // Free-text guess to be replaced by Check C
    },
    {
      title: 'Client will send a SKU spreadsheet',
      description: 'Client will send a SKU spreadsheet.',
      category: 'confirmed',
      sourceId: 'src_wa',
      location: 'WhatsApp',
      quote: 'We will send our SKU spreadsheet later.',
      quoteVerified: true,
      decisionNeeded: null,
      questionForClient: null,
      suggestedSection: 'Backend',
    },
    {
      title: 'Clean layout',
      description: 'Clean and modern layout.',
      category: 'confirmed',
      sourceId: 'src_wa',
      location: 'WhatsApp',
      quote: 'Customers need a product catalog.',
      quoteVerified: true,
      decisionNeeded: null,
      questionForClient: null,
      suggestedSection: 'Frontend',
    },
    {
      title: 'Shipping options',
      description: 'No shipping details yet.',
      category: 'missing',
      sourceId: null,
      location: null,
      quote: null,
      quoteVerified: false,
      decisionNeeded: 'Confirm shipping rules',
      questionForClient: 'What shipping regions are needed?',
      suggestedSection: 'Backend',
    },
  ];

  const result = await verifyWithDecisions({
    requirements: drafts,
    sources,
    sectionNames: ['Designer', 'Frontend', 'Backend', 'Other'],
    caller: async (req: DecisionsCreateRequest): Promise<DecisionsCreateResponse> => {
      assert.equal(req.model, DECISION_MODEL);
      const keys = Object.keys(req.questions);
      if (keys.some((k) => k.startsWith('a_'))) {
        return {
          answers: {
            a_0: { type: 'noul', noul: 0.91 },
            a_1: { type: 'noul', noul: 0.12 }, // Fail -> downgraded to unclear
            a_2: { type: 'noul', noul: 0.64 }, // Weak -> stays confirmed
          },
        };
      }
      if (keys.some((k) => k.startsWith('b_'))) {
        return {
          answers: {
            b_0: { type: 'score', score: 1.7 }, // Not vague
            b_1: { type: 'score', score: 1.2 }, // Not vague
            b_2: { type: 'score', score: 0.4 }, // Vague
          },
        };
      }
      return {
        answers: {
          c_0: { type: 'choice', choice: 'Frontend', probabilities: { Frontend: 0.78 } },
          c_1: {
            type: 'choice',
            choice: RESPONSIBILITY_UNCLEAR_OPTION,
            probabilities: { [RESPONSIBILITY_UNCLEAR_OPTION]: 0.85 },
          },
          c_2: { type: 'choice', choice: 'Designer', probabilities: { Designer: 0.55 } }, // Below 0.6
          c_3: { type: 'choice', choice: 'Backend', probabilities: { Backend: 0.71 } },
        },
      };
    },
  });

  assert.equal(result.checksStatus, 'done');
  assert.equal(result.downgradedCount, 1);

  // Item 0: confirmed pass, not vague, Check C replaced 'Other' -> 'Frontend'
  assert.equal(result.requirements[0].category, 'confirmed');
  assert.equal(result.requirements[0].suggestedSection, 'Frontend');
  assert.deepEqual(result.requirements[0].checks, {
    explicit: 'pass',
    vague: false,
    placement: 'suggested',
  });

  // Item 1: "Client will send a SKU spreadsheet" -> fail -> downgraded to unclear + cleared section
  assert.equal(result.requirements[1].category, 'unclear');
  assert.equal(result.requirements[1].decisionNeeded, AUTOMATED_NOT_STATED_DECISION);
  assert.equal(result.requirements[1].suggestedSection, null);
  assert.deepEqual(result.requirements[1].checks, {
    explicit: 'fail',
    vague: false,
    placement: 'uncertain',
  });

  // Item 2: weak explicit stays confirmed, vague=true, placement below 0.6 -> null
  assert.equal(result.requirements[2].category, 'confirmed');
  assert.equal(result.requirements[2].suggestedSection, null);
  assert.deepEqual(result.requirements[2].checks, {
    explicit: 'weak',
    vague: true,
    placement: 'uncertain',
  });

  // Item 3: missing item gets Check C placement
  assert.equal(result.requirements[3].category, 'missing');
  assert.equal(result.requirements[3].suggestedSection, 'Backend');
  assert.deepEqual(result.requirements[3].checks, {
    explicit: 'unavailable',
    vague: null,
    placement: 'suggested',
  });
});

test('verifyWithDecisions falls back to gemini-decision-1 when gemini-decision-2 returns 404', async () => {
  const modelsSeen: string[] = [];
  const drafts: VerifiedRequirementDraft[] = [
    {
      title: 'Product catalog',
      description: 'Storefront catalog with categories.',
      category: 'confirmed',
      sourceId: 'src_1',
      location: 'p.1',
      quote: 'Storefront catalog with categories.',
      quoteVerified: true,
      decisionNeeded: null,
      questionForClient: null,
      suggestedSection: null,
    },
  ];

  const result = await verifyWithDecisions({
    requirements: drafts,
    sources: [{ id: 'src_1', name: 'Brief', type: 'text', text: 'Storefront catalog with categories.' }],
    sectionNames: ['Frontend', 'Backend'],
    caller: async (req) => {
      modelsSeen.push(req.model);
      if (req.model === DECISION_MODEL) {
        const err = new Error('404 NOT_FOUND: Model gemini-decision-2 is not found');
        throw err;
      }
      const key = Object.keys(req.questions)[0];
      if (key.startsWith('a_')) {
        return { answers: { [key]: { type: 'noul', noul: 0.88 } } };
      }
      if (key.startsWith('b_')) {
        return { answers: { [key]: { type: 'score', score: 1.8 } } };
      }
      return {
        answers: { [key]: { type: 'choice', choice: 'Frontend', probabilities: { Frontend: 0.72 } } },
      };
    },
  });

  assert.equal(result.checksStatus, 'done');
  assert.equal(result.modelUsed, DECISION_FALLBACK_MODEL);
  assert.ok(modelsSeen.includes(DECISION_MODEL));
  assert.ok(modelsSeen.includes(DECISION_FALLBACK_MODEL));
});

test('verifyWithDecisions returns checksStatus unavailable on failure or timeout without altering extracted requirements', async () => {
  const drafts: VerifiedRequirementDraft[] = [
    {
      title: 'Catalog navigation',
      description: 'Three categories up front.',
      category: 'confirmed',
      sourceId: 'src_1',
      location: '0:00',
      quote: 'Three categories up front.',
      quoteVerified: true,
      decisionNeeded: null,
      questionForClient: null,
      suggestedSection: 'Frontend', // Fallback free-text preserved on unavailable!
    },
  ];
  const sources: AnalyzeSourceInput[] = [
    { id: 'src_1', name: 'Voice', type: 'transcript', text: 'Three categories up front.' },
  ];

  const failedResult = await verifyWithDecisions({
    requirements: drafts,
    sources,
    sectionNames: ['Frontend', 'Backend'],
    caller: async () => {
      throw new Error('503 Service unavailable');
    },
  });

  assert.equal(failedResult.checksStatus, 'unavailable');
  assert.equal(failedResult.downgradedCount, 0);
  assert.equal(failedResult.requirements[0].category, 'confirmed');
  assert.equal(failedResult.requirements[0].suggestedSection, 'Frontend');
  assert.deepEqual(failedResult.requirements[0].checks, {
    explicit: 'unavailable',
    vague: null,
    placement: 'unavailable',
  });

  const timedOutResult = await verifyWithDecisions({
    requirements: drafts,
    sources,
    sectionNames: ['Frontend', 'Backend'],
    timeoutMs: 25,
    caller: () => new Promise(() => {}),
  });

  assert.equal(timedOutResult.checksStatus, 'unavailable');
  assert.equal(timedOutResult.requirements[0].suggestedSection, 'Frontend');
  assert.deepEqual(timedOutResult.requirements[0].checks, {
    explicit: 'unavailable',
    vague: null,
    placement: 'unavailable',
  });
});

test('buildAnalysisMergePlan preserves manual and user-edited requirements and never changes review/completed/clientConfirmed', () => {
  const now = '2026-12-16T00:00:00.000Z';
  const sections: Section[] = [
    { id: 'sec_fe', projectId: 'p1', name: 'Frontend', order: 0, assigneeId: null, createdAt: now, updatedAt: now },
  ];

  const existing: Requirement[] = [
    {
      id: 'req_manual',
      projectId: 'p1',
      title: 'Custom accessibility audit',
      description: 'WCAG AA check',
      category: 'confirmed',
      sourceId: null,
      location: null,
      quote: null,
      quoteVerified: false,
      decisionNeeded: null,
      questionForClient: null,
      sectionId: 'sec_fe',
      assigneeId: null,
      origin: 'manual',
      reviewed: true,
      completed: true,
      clientConfirmed: 'confirmed',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'req_edited',
      projectId: 'p1',
      title: 'Product catalog',
      description: 'Edited by user',
      category: 'confirmed',
      sourceId: 'src_1',
      location: 'p.1',
      quote: 'product catalog',
      quoteVerified: true,
      decisionNeeded: null,
      questionForClient: null,
      sectionId: 'sec_fe',
      assigneeId: null,
      origin: 'ai',
      reviewed: true,
      completed: false,
      clientConfirmed: 'not_sent',
      createdAt: now,
      updatedAt: now,
    },
  ];

  const drafts: VerifiedRequirementDraft[] = [
    {
      title: 'Product catalog',
      description: 'Fresh AI extraction',
      category: 'unclear',
      sourceId: 'src_1',
      location: 'p.1',
      quote: 'product catalog',
      quoteVerified: true,
      decisionNeeded: AUTOMATED_NOT_STATED_DECISION,
      questionForClient: null,
      suggestedSection: 'Frontend',
      checks: { explicit: 'fail', vague: false, placement: 'suggested' },
    },
    {
      title: 'Checkout payments',
      description: 'Online payments needed',
      category: 'unclear',
      sourceId: 'src_1',
      location: 'p.2',
      quote: 'online payments',
      quoteVerified: true,
      decisionNeeded: 'Confirm Stripe vs Shopify',
      questionForClient: 'Stripe or Shopify?',
      suggestedSection: 'Frontend',
      checks: { explicit: 'unavailable', vague: null, placement: 'suggested' },
    },
  ];

  const plan = buildAnalysisMergePlan({
    existing,
    editedRequirementIds: new Set(['req_edited']),
    drafts,
    sections,
    summary: {
      total: 2,
      confirmed: 0,
      unclear: 2,
      missing: 0,
      unverifiedQuotes: 0,
      downgradedCount: 1,
    },
    analyzedSourceIds: ['src_1'],
    checksStatus: 'done',
  });

  assert.equal(plan.preserved.length, 2);
  assert.equal(plan.preserved[0].reviewed, true);
  assert.equal(plan.preserved[0].completed, true);
  assert.equal(plan.preserved[0].clientConfirmed, 'confirmed');
  assert.equal(plan.preserved[1].category, 'confirmed'); // Edited item not downgraded!
  assert.equal(plan.replaceableAi.length, 0);
  assert.equal(plan.incomingNew.length, 1);
  assert.equal(plan.incomingNew[0].title, 'Checkout payments');
  assert.deepEqual(plan.incomingNew[0].checks, {
    explicit: 'unavailable',
    vague: null,
    placement: 'suggested',
  });
  assert.equal(plan.checksStatus, 'done');
});
