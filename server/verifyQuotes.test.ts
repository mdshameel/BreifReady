import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  isQuoteInSource,
  normalizeForQuoteMatch,
  verifyExtractedRequirements,
  type AnalyzeSourceInput,
  type RawAnalyzedRequirement,
} from './verifyQuotes.ts';

describe('normalizeForQuoteMatch', () => {
  it('normalizes case, whitespace, curly quotes, and unicode dashes', () => {
    const a = normalizeForQuoteMatch('  “We want\n  a   modern—simple’s   store”  ');
    const b = normalizeForQuoteMatch('"we want a modern-simple\'s store"');
    assert.equal(a, b);
  });

  it('normalizes non-breaking spaces and ellipsis', () => {
    const a = normalizeForQuoteMatch('Lighting,\u00A0Seating…');
    const b = normalizeForQuoteMatch('lighting, seating...');
    assert.equal(a, b);
  });
});

describe('isQuoteInSource', () => {
  const sourceText =
    '[10:14] Sarah: First thing — customers really need a “clean product catalog” with categories.\n' +
    'They can browse lighting,   seating, and textiles.';

  it('matches quotes despite dash, quote, case, and whitespace differences', () => {
    const ok = isQuoteInSource(
      'First thing - customers really need a "clean product catalog" with categories. They can browse lighting, seating, and textiles.',
      sourceText
    );
    assert.equal(ok, true);
  });

  it('returns false when quote is paraphrased or absent', () => {
    const ok = isQuoteInSource('customers require faceted search filters', sourceText);
    assert.equal(ok, false);
  });

  it('returns false for empty or null values', () => {
    assert.equal(isQuoteInSource(null, sourceText), false);
    assert.equal(isQuoteInSource('   ', sourceText), false);
    assert.equal(isQuoteInSource('catalog', ''), false);
  });
});

describe('verifyExtractedRequirements', () => {
  const sources: AnalyzeSourceInput[] = [
    {
      id: 'src_pdf',
      name: 'Meridian_Store_Brief.pdf',
      type: 'file',
      text: '[Page 1]\nEvery item page must display dimensions, care instructions, and showroom availability.\nWe want a modern, simple interface — ready ASAP.',
    },
    {
      id: 'src_audio',
      name: 'Kickoff_Voice_Note.m4a',
      type: 'audio',
      text: '[0:14] Sarah: We need online payment, though we haven’t decided between Stripe or Shopify Payments.',
    },
  ];

  const validSections = ['Designer', 'Frontend', 'Backend', 'Other'];

  it('keeps verified confirmed requirements as confirmed with quoteVerified=true', () => {
    const raw: RawAnalyzedRequirement[] = [
      {
        title: 'Product detail information',
        description: 'Show dimensions, care instructions, and showroom availability.',
        category: 'confirmed',
        sourceId: 'src_pdf',
        location: 'Page 1',
        quote: 'Every item page must display dimensions, care instructions, and showroom availability.',
        decisionNeeded: null,
        questionForClient: null,
        suggestedSection: 'designer',
      },
    ];

    const { requirements, summary } = verifyExtractedRequirements(raw, sources, validSections);
    assert.equal(requirements.length, 1);
    assert.equal(requirements[0].category, 'confirmed');
    assert.equal(requirements[0].quoteVerified, true);
    assert.equal(requirements[0].suggestedSection, 'Designer');
    assert.equal(summary.confirmed, 1);
    assert.equal(summary.downgradedCount, 0);
  });

  it('downgrades confirmed requirements to unclear when quote is not in cited source', () => {
    const raw: RawAnalyzedRequirement[] = [
      {
        title: 'Multi-currency checkout',
        description: 'Support USD and EUR at checkout.',
        category: 'confirmed',
        sourceId: 'src_audio',
        location: '0:14',
        quote: 'We need multi-currency checkout in USD and EUR',
        decisionNeeded: null,
        questionForClient: null,
        suggestedSection: 'Backend',
      },
    ];

    const { requirements, summary } = verifyExtractedRequirements(raw, sources, validSections);
    assert.equal(requirements[0].category, 'unclear');
    assert.equal(requirements[0].quoteVerified, false);
    assert.ok(requirements[0].decisionNeeded);
    assert.equal(summary.confirmed, 0);
    assert.equal(summary.unclear, 1);
    assert.equal(summary.downgradedCount, 1);
    assert.equal(summary.unverifiedQuotes, 1);
  });

  it('downgrades confirmed requirements when sourceId does not exist', () => {
    const raw: RawAnalyzedRequirement[] = [
      {
        title: 'Showroom availability',
        description: 'Show Portland availability.',
        category: 'confirmed',
        sourceId: 'src_unknown',
        location: 'Page 1',
        quote: 'Every item page must display dimensions',
        decisionNeeded: null,
        questionForClient: null,
        suggestedSection: 'Frontend',
      },
    ];

    const { requirements } = verifyExtractedRequirements(raw, sources, validSections);
    assert.equal(requirements[0].category, 'unclear');
    assert.equal(requirements[0].quoteVerified, false);
    assert.equal(requirements[0].sourceId, null);
  });

  it('strips quotes and source references from missing requirements', () => {
    const raw: RawAnalyzedRequirement[] = [
      {
        title: 'Shipping regions and freight rules',
        description: 'No source mentions shipping options.',
        category: 'missing',
        sourceId: 'src_pdf',
        location: 'Page 1',
        quote: 'accidental quote',
        decisionNeeded: 'Confirm delivery coverage',
        questionForClient: 'Which regions will you ship to?',
        suggestedSection: 'UnknownSection',
      },
    ];

    const { requirements, summary } = verifyExtractedRequirements(raw, sources, validSections);
    assert.equal(requirements[0].category, 'missing');
    assert.equal(requirements[0].quote, null);
    assert.equal(requirements[0].sourceId, null);
    assert.equal(requirements[0].location, null);
    assert.equal(requirements[0].quoteVerified, false);
    assert.equal(requirements[0].suggestedSection, null);
    assert.equal(summary.missing, 1);
    assert.equal(summary.unverifiedQuotes, 0);
  });

  it('clamps title to 80 chars and description to 200 chars', () => {
    const raw: RawAnalyzedRequirement[] = [
      {
        title: 'A'.repeat(120),
        description: 'B'.repeat(260),
        category: 'unclear',
        sourceId: 'src_audio',
        location: '0:14',
        quote: "we haven't decided between Stripe or Shopify Payments",
        decisionNeeded: 'Pick payment gateway',
        questionForClient: 'Stripe or Shopify Payments?',
        suggestedSection: 'Backend',
      },
    ];

    const { requirements } = verifyExtractedRequirements(raw, sources, validSections);
    assert.ok(requirements[0].title.length <= 80);
    assert.ok(requirements[0].description.length <= 200);
    assert.equal(requirements[0].quoteVerified, true);
  });
});
