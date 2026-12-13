import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import {
  GoogleGenAI,
  Type,
  type ContentListUnion,
  type GenerateContentResponse,
  type Schema,
} from '@google/genai';
import {
  verifyExtractedRequirements,
  type AnalyzeSourceInput,
  type RawAnalyzedRequirement,
  type VerificationSummary,
  type VerifiedRequirementDraft,
} from './verifyQuotes.ts';

/**
 * Single model constant for all server-side Gemini calls.
 * Note: "gemini-3.8-flash" is not available for text/multimodal generateContent in the
 * active @google/genai catalog (only TTS variants exist), so this constant is set to the
 * active Flash model "gemini-4-hydrogen". Change only this constant if switching models.
 */
export const GEMINI_MODEL = 'gemini-4-hydrogen';

/** Prototype per-file upload limit: 20 MB */
export const MAX_INGEST_BYTES = 20 * 1024 * 1024;

/**
 * Inline data threshold: base64 adds ~33% overhead, so files larger than ~14 MB raw
 * (~18.7 MB base64 + prompt) switch automatically to the Gemini Files API.
 */
export const INLINE_RAW_BYTE_THRESHOLD = 14 * 1024 * 1024;

export const ALLOWED_PDF_MIMES = new Set(['application/pdf']);

export const ALLOWED_AUDIO_MIMES = new Set([
  'audio/mpeg',
  'audio/mp3',
  'audio/mp4',
  'audio/m4a',
  'audio/x-m4a',
  'audio/wav',
  'audio/x-wav',
  'audio/wave',
  'audio/ogg',
  'audio/webm',
  'audio/aac',
  'audio/flac',
]);

export class GeminiApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly upstreamSnippet: string;

  constructor(status: number, code: string, message: string, upstreamSnippet = '') {
    super(message);
    this.name = 'GeminiApiError';
    this.status = status;
    this.code = code;
    this.upstreamSnippet = sanitizeSnippet(upstreamSnippet);
  }
}

export function sanitizeSnippet(raw: string | undefined | null): string {
  if (!raw) return '';
  // Redact anything resembling a Google API key before truncating to 200 chars
  const redacted = raw.replace(/AIza[0-9A-Za-z\-_]{10,}/g, '[REDACTED_KEY]');
  return redacted.replace(/\s+/g, ' ').trim().slice(0, 200);
}

let sharedClient: GoogleGenAI | null = null;
let sharedClientKey: string | undefined;

export function isGeminiKeyPresent(): boolean {
  const key = process.env.GEMINI_API_KEY?.trim();
  return Boolean(key && key !== 'MY_GEMINI_API_KEY');
}

export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new GeminiApiError(
      503,
      'missing_key',
      'Missing API key. Add GEMINI_API_KEY in Settings > Secrets.',
      'GEMINI_API_KEY not set'
    );
  }
  if (!sharedClient || sharedClientKey !== apiKey) {
    sharedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    sharedClientKey = apiKey;
  }
  return sharedClient;
}

/**
 * Gemini 4 series rejects deprecated sampling params like temperature;
 * non-Gemini-4 models receive temperature 0.1 (within the 0 to 0.2 range).
 */
function withTemperatureIfSupported<T extends Record<string, unknown>>(config: T): T {
  if (!GEMINI_MODEL.startsWith('gemini-4-')) {
    return { ...config, temperature: 0.1 };
  }
  return config;
}

/**
 * Strips leading/trailing markdown code fences (e.g. ```json ... ```) from model text.
 */
export function stripMarkdownCodeFences(raw: string): string {
  const trimmed = (raw ?? '').trim();
  const fenced = trimmed.match(/^```(?:json|JSON)?\s*([\s\S]*?)\s*```$/);
  if (fenced) {
    return fenced[1].trim();
  }
  return trimmed;
}

export interface ParsedModelOutcome<T> {
  ok: true;
  data: T;
}

export interface FailedModelOutcome {
  ok: false;
  retryable: boolean;
  code: string;
  message: string;
  upstreamSnippet: string;
}

/**
 * Defensively inspects a GenerateContentResponse for safety blocks, abnormal finishReason,
 * empty output, markdown fences, JSON syntax, and runtime schema validity.
 */
export function parseModelJsonResponse<T>(
  response: Pick<GenerateContentResponse, 'text' | 'promptFeedback' | 'candidates'>,
  validator: (value: unknown) => value is T
): ParsedModelOutcome<T> | FailedModelOutcome {
  const blockReason = response.promptFeedback?.blockReason;
  if (blockReason && String(blockReason) !== 'BLOCK_REASON_UNSPECIFIED') {
    return {
      ok: false,
      retryable: false,
      code: 'response_blocked',
      message: `Gemini blocked the request (blockReason: ${String(blockReason)}).`,
      upstreamSnippet: `blockReason=${String(blockReason)}`,
    };
  }

  const candidate = response.candidates?.[0];
  const finishReason = candidate?.finishReason ? String(candidate.finishReason) : undefined;
  const rawText = (response.text ?? '').trim();

  if (!rawText) {
    if (finishReason && finishReason !== 'STOP' && finishReason !== 'FINISH_REASON_UNSPECIFIED') {
      return {
        ok: false,
        retryable: false,
        code: 'response_blocked',
        message: `Gemini returned no output (finishReason: ${finishReason}).`,
        upstreamSnippet: `finishReason=${finishReason}`,
      };
    }
    return {
      ok: false,
      retryable: true,
      code: 'empty_model_output',
      message: 'Gemini returned an empty response, please retry.',
      upstreamSnippet: `empty response (finishReason=${finishReason ?? 'none'})`,
    };
  }

  const cleaned = stripMarkdownCodeFences(rawText);
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    if (finishReason === 'MAX_TOKENS') {
      return {
        ok: false,
        retryable: true,
        code: 'invalid_model_output',
        message: `Gemini output was truncated (finishReason: MAX_TOKENS). Please retry.`,
        upstreamSnippet: sanitizeSnippet(rawText),
      };
    }
    return {
      ok: false,
      retryable: true,
      code: 'invalid_model_output',
      message: 'Gemini returned an invalid response, please retry',
      upstreamSnippet: sanitizeSnippet(rawText),
    };
  }

  if (!validator(parsed)) {
    return {
      ok: false,
      retryable: true,
      code: 'invalid_model_output',
      message: 'Gemini returned an invalid response, please retry',
      upstreamSnippet: sanitizeSnippet(rawText),
    };
  }

  return { ok: true, data: parsed };
}

export interface StructuredJsonCallParams<T> {
  contents: ContentListUnion;
  responseSchema: Schema;
  systemInstruction?: string;
  routeLabel?: string;
  validator?: (value: unknown) => value is T;
}

/**
 * Reusable server-side helper for structured JSON calls via the single shared GoogleGenAI client.
 * Parses defensively (strips code fences, validates schema, checks blockReason/finishReason)
 * and retries once on invalid/unparseable JSON before returning a structured error.
 */
export async function generateStructuredJson<T>({
  contents,
  responseSchema,
  systemInstruction,
  routeLabel = 'gemini',
  validator = (v): v is T => v !== null && typeof v === 'object',
}: StructuredJsonCallParams<T>): Promise<T> {
  const ai = getGeminiClient();
  const config = withTemperatureIfSupported({
    ...(systemInstruction ? { systemInstruction } : {}),
    responseMimeType: 'application/json',
    responseSchema,
  });

  const maxAttempts = 2; // Initial call + 1 retry on parse/schema failure
  let lastFailure: FailedModelOutcome | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents,
      config,
    });

    const outcome = parseModelJsonResponse<T>(response, validator);
    if (outcome.ok) {
      return outcome.data;
    }

    lastFailure = outcome;
    console.error(
      `[Gemini Parse Failure] route=${routeLabel} attempt=${attempt}/${maxAttempts} code=${outcome.code} upstream=${JSON.stringify(
        sanitizeSnippet(outcome.upstreamSnippet)
      )}`
    );

    if (!outcome.retryable) {
      throw new GeminiApiError(422, outcome.code, outcome.message, outcome.upstreamSnippet);
    }
  }

  throw new GeminiApiError(
    502,
    'invalid_model_output',
    'Gemini returned an invalid response, please retry',
    lastFailure?.upstreamSnippet ?? ''
  );
}

export type GeminiHealthErrorCode =
  | 'missing_key'
  | 'invalid_key'
  | 'model_not_found'
  | 'quota'
  | 'network'
  | 'error';

export type GeminiHealthResult =
  | { ok: true; model: string }
  | { ok: false; reason: string; code: GeminiHealthErrorCode };

function classifyGeminiError(err: unknown): {
  status: number;
  code: GeminiHealthErrorCode;
  reason: string;
  upstreamSnippet: string;
} {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  const lower = raw.toLowerCase();
  const snippet = sanitizeSnippet(raw);

  if (
    raw === 'GEMINI_NOT_CONFIGURED' ||
    lower.includes('missing api key') ||
    lower.includes('gemini_api_key is not configured') ||
    lower.includes('api key must be set')
  ) {
    return {
      status: 503,
      code: 'missing_key',
      reason: 'Missing API key. Add GEMINI_API_KEY in Settings > Secrets.',
      upstreamSnippet: snippet,
    };
  }

  if (
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('permission_denied') ||
    lower.includes('unauthenticated') ||
    /\b(401|403)\b/.test(lower)
  ) {
    return {
      status: 403,
      code: 'invalid_key',
      reason: 'Invalid API key. Check GEMINI_API_KEY in Settings > Secrets.',
      upstreamSnippet: snippet,
    };
  }

  if (
    lower.includes('not_found') ||
    lower.includes('is not found') ||
    lower.includes('is not supported for generatecontent') ||
    /\b404\b/.test(lower)
  ) {
    return {
      status: 404,
      code: 'model_not_found',
      reason: `Model not found: "${GEMINI_MODEL}" was rejected by Gemini API.`,
      upstreamSnippet: snippet,
    };
  }

  if (
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('rate limit') ||
    /\b429\b/.test(lower)
  ) {
    return {
      status: 429,
      code: 'quota',
      reason: 'Quota exceeded. Retry shortly or check your Gemini API billing tier.',
      upstreamSnippet: snippet,
    };
  }

  if (
    lower.includes('enotfound') ||
    lower.includes('econnrefused') ||
    lower.includes('etimedout') ||
    lower.includes('econnreset') ||
    lower.includes('fetch failed') ||
    lower.includes('network')
  ) {
    return {
      status: 502,
      code: 'network',
      reason: 'Network error reaching the Google Gemini API. Please retry.',
      upstreamSnippet: snippet,
    };
  }

  return {
    status: 500,
    code: 'error',
    reason: 'Gemini request failed. Please retry shortly.',
    upstreamSnippet: snippet,
  };
}

/**
 * Performs one minimal generateContent call ("Reply with OK") to verify live
 * API key and model connectivity. Never returns raw stack traces or key values.
 */
export async function checkGeminiHealth(): Promise<GeminiHealthResult> {
  if (!isGeminiKeyPresent()) {
    return {
      ok: false,
      code: 'missing_key',
      reason: 'Missing API key. Add GEMINI_API_KEY in Settings > Secrets.',
    };
  }

  try {
    const ai = getGeminiClient();
    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: 'Reply with OK',
    });

    const blockReason = response.promptFeedback?.blockReason;
    if (blockReason && String(blockReason) !== 'BLOCK_REASON_UNSPECIFIED') {
      return {
        ok: false,
        code: 'error',
        reason: `Gemini blocked the health check (blockReason: ${String(blockReason)}).`,
      };
    }

    const text = (response.text ?? '').trim();
    if (!text) {
      const finishReason = response.candidates?.[0]?.finishReason;
      return {
        ok: false,
        code: 'error',
        reason: finishReason
          ? `Gemini returned an empty response (finishReason: ${String(finishReason)}).`
          : 'Gemini returned an empty response during connection check.',
      };
    }

    return { ok: true, model: GEMINI_MODEL };
  } catch (err) {
    const classified = classifyGeminiError(err);
    console.error(
      `[Gemini Health Failure] status=${classified.status} code=${classified.code} upstream=${JSON.stringify(
        classified.upstreamSnippet
      )}`
    );
    return {
      ok: false,
      code: classified.code,
      reason: classified.reason,
    };
  }
}

async function runWithFilesApi<T>(
  ai: GoogleGenAI,
  buffer: Buffer,
  mimeType: string,
  fileName: string,
  task: (fileUri: string, fileMimeType: string) => Promise<T>
): Promise<T> {
  const safeBase = path.basename(fileName).replace(/[^a-zA-Z0-9._-]/g, '_') || 'upload.bin';
  const tmpPath = path.join(os.tmpdir(), `briefready_${Date.now()}_${safeBase}`);
  let uploadedName: string | undefined;

  try {
    await fs.writeFile(tmpPath, buffer);
    const uploaded = await ai.files.upload({
      file: tmpPath,
      config: {
        mimeType,
        displayName: safeBase,
      },
    });

    uploadedName = uploaded.name;
    if (!uploadedName) {
      throw new GeminiApiError(
        502,
        'files_api_error',
        'Gemini Files API upload did not return a file resource name.'
      );
    }

    let current = uploaded;
    const deadline = Date.now() + 120_000;
    while (current.state === 'PROCESSING') {
      if (Date.now() > deadline) {
        throw new GeminiApiError(
          504,
          'files_api_timeout',
          'Timed out waiting for Gemini Files API to process the uploaded file.'
        );
      }
      await new Promise((resolve) => setTimeout(resolve, 1500));
      current = await ai.files.get({ name: uploadedName });
    }

    if (current.state === 'FAILED' || !current.uri) {
      throw new GeminiApiError(
        502,
        'files_api_failed',
        'Gemini Files API failed to process the uploaded file.'
      );
    }

    return await task(current.uri, current.mimeType || mimeType);
  } finally {
    await fs.unlink(tmpPath).catch(() => undefined);
    if (uploadedName) {
      await ai.files.delete({ name: uploadedName }).catch(() => undefined);
    }
  }
}

export interface PdfIngestResult {
  text: string;
  pageCount: number;
  usedFilesApi: boolean;
}

const PDF_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    pages: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          pageNumber: { type: Type.INTEGER },
          text: { type: Type.STRING },
        },
        required: ['pageNumber', 'text'],
      },
    },
  },
  required: ['pages'],
};

function isPdfPayload(
  value: unknown
): value is { pages: Array<{ pageNumber: number; text: string }> } {
  if (!value || typeof value !== 'object') return false;
  const obj = value as { pages?: unknown };
  return (
    Array.isArray(obj.pages) &&
    obj.pages.every((p) => p && typeof p === 'object' && typeof (p as { text?: unknown }).text === 'string')
  );
}

export async function ingestPdfWithGemini(
  buffer: Buffer,
  fileName: string
): Promise<PdfIngestResult> {
  if (buffer.length === 0) {
    throw new GeminiApiError(400, 'empty_file', 'Uploaded PDF file is empty.');
  }
  if (buffer.length > MAX_INGEST_BYTES) {
    throw new GeminiApiError(400, 'file_too_large', 'PDF exceeds the 20 MB maximum file size limit.');
  }

  const ai = getGeminiClient();
  const prompt =
    'Extract the complete verbatim text of this PDF document, page by page. Preserve exact wording, headings, bullet points, numbers, and tables in reading order. Do not summarize or omit any text.';
  const systemInstruction =
    'You are a literal document OCR and text extractor. Extract every page verbatim without summarizing, paraphrasing, or inventing text.';

  const useFilesApi = buffer.length > INLINE_RAW_BYTE_THRESHOLD;

  const parsed = useFilesApi
    ? await runWithFilesApi(ai, buffer, 'application/pdf', fileName, async (fileUri, mime) =>
        generateStructuredJson({
          contents: {
            parts: [{ fileData: { fileUri, mimeType: mime } }, { text: prompt }],
          },
          systemInstruction,
          responseSchema: PDF_RESPONSE_SCHEMA,
          routeLabel: '/api/ingest/pdf',
          validator: isPdfPayload,
        })
      )
    : await generateStructuredJson({
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: 'application/pdf',
                data: buffer.toString('base64'),
              },
            },
            { text: prompt },
          ],
        },
        systemInstruction,
        responseSchema: PDF_RESPONSE_SCHEMA,
        routeLabel: '/api/ingest/pdf',
        validator: isPdfPayload,
      });

  if (parsed.pages.length === 0) {
    throw new GeminiApiError(400, 'no_text_extracted', 'No extractable text was found in the PDF.');
  }

  const formattedText = parsed.pages
    .sort((a, b) => a.pageNumber - b.pageNumber)
    .map((p, idx) => {
      const pageNum = Number.isFinite(p.pageNumber) && p.pageNumber > 0 ? p.pageNumber : idx + 1;
      return `[Page ${pageNum}]\n${(p.text ?? '').trim()}`;
    })
    .join('\n\n')
    .trim();

  if (!formattedText) {
    throw new GeminiApiError(400, 'no_text_extracted', 'The PDF contained no readable text.');
  }

  return {
    text: formattedText,
    pageCount: parsed.pages.length,
    usedFilesApi: useFilesApi,
  };
}

export interface AudioIngestResult {
  text: string;
  segmentCount: number;
  lastTimestamp: string | null;
  usedFilesApi: boolean;
}

const AUDIO_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    segments: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          speaker: { type: Type.STRING },
          timestamp: { type: Type.STRING },
          text: { type: Type.STRING },
        },
        required: ['speaker', 'timestamp', 'text'],
      },
    },
  },
  required: ['segments'],
};

function isAudioPayload(
  value: unknown
): value is { segments: Array<{ speaker: string; timestamp: string; text: string }> } {
  if (!value || typeof value !== 'object') return false;
  const obj = value as { segments?: unknown };
  return (
    Array.isArray(obj.segments) &&
    obj.segments.every(
      (s) => s && typeof s === 'object' && typeof (s as { text?: unknown }).text === 'string'
    )
  );
}

function normalizeTimestamp(raw: string): string {
  const cleaned = (raw ?? '').trim().replace(/^\[|\]$/g, '');
  if (/^\d{1,2}:\d{2}$/.test(cleaned)) return cleaned;
  const hms = cleaned.match(/^(\d+):(\d{2}):(\d{2})$/);
  if (hms) {
    const mins = Number(hms[1]) * 60 + Number(hms[2]);
    return `${mins}:${hms[3]}`;
  }
  return '0:00';
}

export async function ingestAudioWithGemini(
  buffer: Buffer,
  mimeType: string,
  fileName: string
): Promise<AudioIngestResult> {
  if (buffer.length === 0) {
    throw new GeminiApiError(400, 'empty_file', 'Uploaded audio file is empty.');
  }
  if (buffer.length > MAX_INGEST_BYTES) {
    throw new GeminiApiError(
      400,
      'file_too_large',
      'Audio file exceeds the 20 MB maximum file size limit.'
    );
  }

  const normalizedMime = mimeType.toLowerCase().split(';')[0].trim();
  if (!ALLOWED_AUDIO_MIMES.has(normalizedMime)) {
    throw new GeminiApiError(
      400,
      'unsupported_format',
      `Unsupported audio format "${mimeType}". Use MP3, M4A, WAV, OGG, WEBM, AAC, or FLAC.`
    );
  }

  const ai = getGeminiClient();
  const prompt = `Transcribe this audio recording verbatim into chronological speaker segments.
For each segment provide:
- speaker: speaker name if mentioned, otherwise "Speaker 1", "Speaker 2", etc.
- timestamp: start time in "m:ss" format (e.g., "0:00", "0:14", "1:32")
- text: exact spoken words without summarizing or omitting details.`;
  const systemInstruction =
    'You are an accurate verbatim audio transcriber. Preserve exact client wording, hesitations about undecided options, and speaker turns. Never invent spoken content.';

  const useFilesApi = buffer.length > INLINE_RAW_BYTE_THRESHOLD;

  const parsed = useFilesApi
    ? await runWithFilesApi(ai, buffer, normalizedMime, fileName, async (fileUri, mime) =>
        generateStructuredJson({
          contents: {
            parts: [{ fileData: { fileUri, mimeType: mime } }, { text: prompt }],
          },
          systemInstruction,
          responseSchema: AUDIO_RESPONSE_SCHEMA,
          routeLabel: '/api/ingest/audio',
          validator: isAudioPayload,
        })
      )
    : await generateStructuredJson({
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: normalizedMime,
                data: buffer.toString('base64'),
              },
            },
            { text: prompt },
          ],
        },
        systemInstruction,
        responseSchema: AUDIO_RESPONSE_SCHEMA,
        routeLabel: '/api/ingest/audio',
        validator: isAudioPayload,
      });

  const segments = parsed.segments.filter(
    (s) => s && typeof s.text === 'string' && s.text.trim().length > 0
  );

  if (segments.length === 0) {
    throw new GeminiApiError(
      400,
      'no_speech_transcribed',
      'No speech could be transcribed from this audio file.'
    );
  }

  const lines = segments.map((seg) => {
    const ts = normalizeTimestamp(seg.timestamp);
    const speaker = (seg.speaker ?? '').trim() || 'Speaker';
    return `[${ts}] ${speaker}: ${seg.text.trim()}`;
  });

  const lastTimestamp = normalizeTimestamp(segments[segments.length - 1].timestamp);

  return {
    text: lines.join('\n'),
    segmentCount: segments.length,
    lastTimestamp,
    usedFilesApi: useFilesApi,
  };
}

export interface AnalyzeProjectInput {
  projectName: string;
  clientName: string;
  sources: AnalyzeSourceInput[];
  sectionNames: string[];
}

export interface AnalyzeProjectResult {
  requirements: VerifiedRequirementDraft[];
  summary: VerificationSummary;
  model: string;
}

const ANALYSIS_SYSTEM_INSTRUCTION = `You are BriefReady's requirements analyst. You analyze scattered client communications and produce structured, honest, human-verifiable project requirements.

Strictly follow every rule below:
1. "confirmed": Explicitly and concretely stated by the client in a source. "quote" MUST be copied VERBATIM (character-for-character substring) from the cited source text. Provide the exact "sourceId" and "location" (e.g. "Page 1", "0:14", "10:14"). Never imply client contract sign-off.
2. "unclear": Mentioned by the client, but vague, undefined, or undecided. Explicitly flag vague words such as: "modern", "simple", "clean", "user-friendly", "fast", "professional", "ASAP", or "as soon as possible". Provide the verbatim "quote", "sourceId", "location", a concrete "decisionNeeded", and a direct "questionForClient". NEVER turn vague wording into a detailed specification.
3. "missing": Important project decisions completely absent from every source (such as content/photo ownership, shipping/delivery, hosting/domain, timeline/budget if omitted). "quote", "sourceId", and "location" MUST be null. Phrase "questionForClient" as a direct question for the client. Do NOT invent extra features.
4. Dependencies vs. builds: If a client says they WILL SEND something (e.g., a spreadsheet, brand assets, logo, copy), treat it as a dependency, NOT a requirement to build — classify it as "unclear" unless building an importer/tool is explicitly requested.
5. Fidelity & deduplication: NEVER invent requirements. Merge duplicates across sources into one clear item. If two sources conflict, note the conflict explicitly in "description" and classify as "unclear".
6. Field limits: "title" max 80 characters. "description" max 200 characters.
7. Sections: "suggestedSection" MUST be one of the provided existing section names or null. Use null whenever responsibility is uncertain or depends on an unresolved client decision.`;

const ANALYSIS_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    requirements: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: {
            type: Type.STRING,
            description: 'Concise requirement title, maximum 80 characters.',
          },
          description: {
            type: Type.STRING,
            description: 'Concise factual summary, maximum 200 characters.',
          },
          category: {
            type: Type.STRING,
            enum: ['confirmed', 'unclear', 'missing'],
          },
          sourceId: {
            type: Type.STRING,
            nullable: true,
            description: 'Exact sourceId of cited source, or null for missing items.',
          },
          location: {
            type: Type.STRING,
            nullable: true,
            description: 'Location marker from source (e.g. Page 1, 0:14, 10:14), or null.',
          },
          quote: {
            type: Type.STRING,
            nullable: true,
            description: 'Exact VERBATIM substring from the cited source, or null for missing.',
          },
          decisionNeeded: {
            type: Type.STRING,
            nullable: true,
            description: 'Concrete decision needed to resolve unclear/missing items, or null.',
          },
          questionForClient: {
            type: Type.STRING,
            nullable: true,
            description: 'Direct question to ask the client, or null.',
          },
          suggestedSection: {
            type: Type.STRING,
            nullable: true,
            description: 'Exact existing section name or null if uncertain.',
          },
        },
        required: [
          'title',
          'description',
          'category',
          'sourceId',
          'location',
          'quote',
          'decisionNeeded',
          'questionForClient',
          'suggestedSection',
        ],
      },
    },
  },
  required: ['requirements'],
};

function isAnalyzePayload(
  value: unknown
): value is { requirements: RawAnalyzedRequirement[] } {
  if (!value || typeof value !== 'object') return false;
  const obj = value as { requirements?: unknown };
  if (!Array.isArray(obj.requirements)) return false;
  return obj.requirements.every(
    (item) =>
      item !== null &&
      typeof item === 'object' &&
      typeof (item as { title?: unknown }).title === 'string' &&
      typeof (item as { category?: unknown }).category === 'string'
  );
}

export async function analyzeSourcesWithGemini(
  input: AnalyzeProjectInput
): Promise<AnalyzeProjectResult> {
  if (!input.sources || input.sources.length === 0) {
    throw new GeminiApiError(
      400,
      'no_ready_sources',
      'At least one Ready source is required for analysis.'
    );
  }

  const formattedSources = input.sources
    .map(
      (s, idx) =>
        `=== SOURCE ${idx + 1} ===\nsourceId: ${s.id}\nname: ${s.name}\ntype: ${s.type}\n--- CONTENT START ---\n${s.text}\n--- CONTENT END ---`
    )
    .join('\n\n');

  const sectionListText =
    input.sectionNames.length > 0
      ? input.sectionNames.join(', ')
      : '(none — set suggestedSection to null)';

  const prompt = `Project: ${input.projectName}
Client: ${input.clientName}
Available sections (must match one of these exactly, or null): ${sectionListText}

Analyze all sources below in a single pass and extract all confirmed requirements, unclear items, and critical missing decisions.

${formattedSources}`;

  const parsed = await generateStructuredJson({
    contents: prompt,
    systemInstruction: ANALYSIS_SYSTEM_INSTRUCTION,
    responseSchema: ANALYSIS_RESPONSE_SCHEMA,
    routeLabel: '/api/analyze',
    validator: isAnalyzePayload,
  });

  const verified = verifyExtractedRequirements(parsed.requirements, input.sources, input.sectionNames);

  return {
    requirements: verified.requirements,
    summary: verified.summary,
    model: GEMINI_MODEL,
  };
}

export function mapGeminiError(err: unknown): {
  status: number;
  code: string;
  message: string;
  upstreamSnippet: string;
} {
  if (err instanceof GeminiApiError) {
    return {
      status: err.status,
      code: err.code,
      message: err.message,
      upstreamSnippet: err.upstreamSnippet,
    };
  }
  const classified = classifyGeminiError(err);
  return {
    status: classified.status,
    code: classified.code,
    message: classified.reason,
    upstreamSnippet: classified.upstreamSnippet,
  };
}
