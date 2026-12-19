export type ExtractedCategory = 'confirmed' | 'unclear' | 'missing';

export interface AnalyzeSourceInput {
  id: string;
  name: string;
  type: string;
  text: string;
}

export interface RawAnalyzedRequirement {
  title: string;
  description: string;
  category: ExtractedCategory;
  sourceId: string | null;
  location: string | null;
  quote: string | null;
  decisionNeeded: string | null;
  questionForClient: string | null;
  suggestedSection: string | null;
}

export interface RequirementChecksDraft {
  explicit: 'pass' | 'weak' | 'fail' | 'unavailable';
  vague: boolean | null;
  placement: 'suggested' | 'uncertain' | 'unavailable';
}

export interface VerifiedRequirementDraft {
  title: string;
  description: string;
  category: ExtractedCategory;
  sourceId: string | null;
  location: string | null;
  quote: string | null;
  quoteVerified: boolean;
  decisionNeeded: string | null;
  questionForClient: string | null;
  suggestedSection: string | null;
  checks?: RequirementChecksDraft | null;
}

export interface VerificationSummary {
  total: number;
  confirmed: number;
  unclear: number;
  missing: number;
  unverifiedQuotes: number;
  downgradedCount: number;
}

/**
 * Normalizes text for deterministic substring quote verification:
 * - case-insensitive (lowercase)
 * - smart/curly single and double quotes unified to ASCII ' and "
 * - unicode dashes/hyphens (em-dash, en-dash, minus, figure dash) unified to ASCII -
 * - unicode ellipsis unified to ...
 * - non-breaking spaces and consecutive whitespace collapsed to a single space
 */
export function normalizeForQuoteMatch(input: string): string {
  return input
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u2018\u2019\u201A\u201B\u2032\u0060]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F\u2033]/g, '"')
    .replace(/[\u2010\u2011\u2012\u2013\u2014\u2015\u2212]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u00A0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Checks whether a quote is an exact normalized substring of the cited source text.
 */
export function isQuoteInSource(
  quote: string | null | undefined,
  sourceText: string | null | undefined
): boolean {
  if (!quote || !sourceText) return false;
  const normalizedQuote = normalizeForQuoteMatch(quote);
  const normalizedSource = normalizeForQuoteMatch(sourceText);
  if (!normalizedQuote || !normalizedSource) return false;
  return normalizedSource.includes(normalizedQuote);
}

function clampString(value: string | null | undefined, maxLen: number): string {
  if (!value) return '';
  const trimmed = value.trim();
  if (trimmed.length <= maxLen) return trimmed;
  return `${trimmed.slice(0, Math.max(0, maxLen - 1)).trimEnd()}…`;
}

function cleanOptionalString(value: string | null | undefined, maxLen: number): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return clampString(trimmed, maxLen);
}

/**
 * Verifies every Gemini-extracted requirement on the server:
 * 1. Missing items MUST have no quote, no sourceId, no location, quoteVerified=false.
 * 2. Confirmed & unclear items check normalized quote against cited source text.
 * 3. If verification fails, quoteVerified=false and any confirmed item is downgraded to unclear.
 * 4. suggestedSection must match an existing section name or be null.
 */
export function verifyExtractedRequirements(
  rawItems: RawAnalyzedRequirement[],
  sources: AnalyzeSourceInput[],
  validSectionNames: string[]
): { requirements: VerifiedRequirementDraft[]; summary: VerificationSummary } {
  const sourceById = new Map<string, AnalyzeSourceInput>();
  for (const s of sources) {
    sourceById.set(s.id, s);
  }

  const sectionLookup = new Map<string, string>();
  for (const name of validSectionNames) {
    const trimmed = name.trim();
    if (trimmed && trimmed.toLowerCase() !== 'unassigned') {
      sectionLookup.set(trimmed.toLowerCase(), trimmed);
    }
  }

  let downgradedCount = 0;
  let unverifiedQuotes = 0;

  const verified: VerifiedRequirementDraft[] = rawItems
    .filter((item) => item && typeof item.title === 'string' && item.title.trim().length > 0)
    .map((item) => {
      const rawCategory: ExtractedCategory =
        item.category === 'confirmed' || item.category === 'unclear' || item.category === 'missing'
          ? item.category
          : 'unclear';

      const title = clampString(item.title, 80);
      const description = clampString(item.description, 200);
      const suggestedSection =
        item.suggestedSection && sectionLookup.has(item.suggestedSection.trim().toLowerCase())
          ? sectionLookup.get(item.suggestedSection.trim().toLowerCase())!
          : null;

      // Missing items MUST have no quote / source citation
      if (rawCategory === 'missing') {
        return {
          title,
          description,
          category: 'missing',
          sourceId: null,
          location: null,
          quote: null,
          quoteVerified: false,
          decisionNeeded: cleanOptionalString(item.decisionNeeded, 1000),
          questionForClient:
            cleanOptionalString(item.questionForClient, 1000) ??
            `${title.replace(/\?+$/, '')}?`,
          suggestedSection,
        };
      }

      const citedSource = item.sourceId ? sourceById.get(item.sourceId) ?? null : null;
      const cleanQuote = cleanOptionalString(item.quote, 2000);
      const cleanLocation = cleanOptionalString(item.location, 160);

      const quoteMatches = Boolean(citedSource && cleanQuote && isQuoteInSource(cleanQuote, citedSource.text));

      let finalCategory: ExtractedCategory = rawCategory;
      let decisionNeeded = cleanOptionalString(item.decisionNeeded, 1000);

      if (!quoteMatches) {
        unverifiedQuotes += 1;
        if (rawCategory === 'confirmed') {
          finalCategory = 'unclear';
          downgradedCount += 1;
          if (!decisionNeeded) {
            decisionNeeded =
              'Quote could not be verified in the cited source. Confirm the exact wording against the original input.';
          }
        }
      }

      return {
        title,
        description,
        category: finalCategory,
        sourceId: citedSource ? citedSource.id : null,
        location: citedSource ? cleanLocation : null,
        quote: cleanQuote,
        quoteVerified: quoteMatches,
        decisionNeeded,
        questionForClient: cleanOptionalString(item.questionForClient, 1000),
        suggestedSection,
      };
    });

  const summary: VerificationSummary = {
    total: verified.length,
    confirmed: verified.filter((r) => r.category === 'confirmed').length,
    unclear: verified.filter((r) => r.category === 'unclear').length,
    missing: verified.filter((r) => r.category === 'missing').length,
    unverifiedQuotes,
    downgradedCount,
  };

  return { requirements: verified, summary };
}
