import type {
  ChecksRunStatus,
  RequirementCategory,
  RequirementChecks,
  Source,
} from './types';

export const MAX_INGEST_BYTES = 20 * 1024 * 1024; // 20 MB prototype limit

const ANALYZE_POLL_INTERVAL_MS = 1200;
const ANALYZE_MAX_WAIT_MS = 5 * 60 * 1000; // 5 minutes max client wait

export interface HealthResponse {
  ok: boolean;
  workspace: string;
  geminiKeyConfigured: boolean;
  model: string;
  maxIngestBytes: number;
}

export type GeminiHealthResponse =
  | { ok: true; model: string }
  | {
      ok: false;
      reason: string;
      code?: 'missing_key' | 'invalid_key' | 'model_not_found' | 'quota' | 'network' | 'error';
    };

export interface PdfIngestResponse {
  text: string;
  pageCount: number;
  usedFilesApi: boolean;
}

export interface AudioIngestResponse {
  text: string;
  segmentCount: number;
  lastTimestamp: string | null;
  usedFilesApi: boolean;
}

export interface VerifiedRequirementDraft {
  title: string;
  description: string;
  category: RequirementCategory;
  sourceId: string | null;
  location: string | null;
  quote: string | null;
  quoteVerified: boolean;
  decisionNeeded: string | null;
  questionForClient: string | null;
  suggestedSection: string | null;
  checks?: RequirementChecks | null;
}

export interface AnalyzeSummary {
  total: number;
  confirmed: number;
  unclear: number;
  missing: number;
  unverifiedQuotes: number;
  downgradedCount: number;
}

export interface AnalyzeResponse {
  requirements: VerifiedRequirementDraft[];
  summary: AnalyzeSummary;
  model: string;
  checksStatus: ChecksRunStatus;
}

interface AnalyzeStartResponse {
  ok?: boolean;
  jobId?: string;
  status?: 'running' | 'completed' | 'failed';
  requirements?: VerifiedRequirementDraft[];
  summary?: AnalyzeSummary;
  model?: string;
  checksStatus?: ChecksRunStatus;
  error?: string;
  code?: string;
}

interface AnalyzeJobPollResponse {
  ok?: boolean;
  jobId?: string;
  status?: 'running' | 'completed' | 'failed';
  requirements?: VerifiedRequirementDraft[];
  summary?: AnalyzeSummary;
  model?: string;
  checksStatus?: ChecksRunStatus;
  error?: string;
  code?: string;
}

function summarizeBody(rawText: string): string {
  const collapsed = rawText.replace(/\s+/g, ' ').trim();
  if (!collapsed) return '(empty body)';
  return collapsed.slice(0, 200);
}

/**
 * Shared JSON fetch helper used by every API call.
 * Reads response.text() first, validates content-type and HTTP status,
 * parses JSON in try/catch, and throws a clear diagnostic message containing
 * the HTTP status and first 200 chars of the body on non-JSON / error responses.
 */
export async function apiFetchJson<T>(
  url: string,
  init?: RequestInit,
  options?: { allowOkFalse?: boolean }
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new Error(`Network error calling ${url}: ${detail}`);
  }

  const rawText = await res.text();
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const preview = summarizeBody(rawText);

  const looksLikeHtml = contentType.includes('text/html') || /^\s*</.test(rawText);
  if (looksLikeHtml) {
    throw new Error(`Server returned HTML (${res.status}) for ${url}: ${preview}`);
  }

  if (!contentType.includes('application/json')) {
    throw new Error(`Server returned non-JSON (${res.status}) for ${url}: ${preview}`);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error(`Server returned invalid JSON (${res.status}) for ${url}: ${preview}`);
  }

  const record =
    parsed !== null && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;

  if (!res.ok) {
    const serverMsg =
      (typeof record?.error === 'string' && record.error) ||
      (typeof record?.reason === 'string' && record.reason) ||
      null;
    throw new Error(
      serverMsg
        ? `${serverMsg} (HTTP ${res.status})`
        : `Request failed (${res.status}) for ${url}: ${preview}`
    );
  }

  if (!options?.allowOkFalse && record && record.ok === false) {
    const serverMsg =
      (typeof record.error === 'string' && record.error) ||
      (typeof record.reason === 'string' && record.reason) ||
      `Request failed (${res.status}) for ${url}: ${preview}`;
    throw new Error(serverMsg);
  }

  return parsed as T;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      if (!base64) {
        reject(new Error(`Could not read file "${file.name}".`));
        return;
      }
      resolve(base64);
    };
    reader.onerror = () => reject(new Error(`Failed to read file "${file.name}".`));
    reader.readAsDataURL(file);
  });
}

export async function fetchServerHealth(): Promise<HealthResponse> {
  return apiFetchJson<HealthResponse>('/api/health', { cache: 'no-store' });
}

export async function fetchGeminiHealth(): Promise<GeminiHealthResponse> {
  try {
    return await apiFetchJson<GeminiHealthResponse>(
      '/api/gemini/health',
      { cache: 'no-store' },
      { allowOkFalse: true }
    );
  } catch (err) {
    return {
      ok: false,
      code: 'network',
      reason: err instanceof Error ? err.message : 'Could not reach Gemini health endpoint.',
    };
  }
}

export async function ingestPdfFile(file: File): Promise<PdfIngestResponse> {
  if (file.size > MAX_INGEST_BYTES) {
    throw new Error(`"${file.name}" exceeds the 20 MB maximum file size.`);
  }
  const base64Data = await fileToBase64(file);
  return apiFetchJson<PdfIngestResponse>('/api/ingest/pdf', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fileName: file.name,
      mimeType: file.type || 'application/pdf',
      base64Data,
    }),
  });
}

export async function ingestAudioFile(file: File): Promise<AudioIngestResponse> {
  if (file.size > MAX_INGEST_BYTES) {
    throw new Error(`"${file.name}" exceeds the 20 MB maximum file size.`);
  }
  const base64Data = await fileToBase64(file);
  const rawType = (file.type || '').toLowerCase().split(';')[0].trim();
  const lowerName = file.name.toLowerCase();
  const inferredMime =
    rawType ||
    (lowerName.endsWith('.webm')
      ? 'audio/webm'
      : lowerName.endsWith('.m4a')
      ? 'audio/mp4'
      : lowerName.endsWith('.mp3')
      ? 'audio/mpeg'
      : lowerName.endsWith('.wav')
      ? 'audio/wav'
      : lowerName.endsWith('.ogg')
      ? 'audio/ogg'
      : lowerName.endsWith('.aac')
      ? 'audio/aac'
      : lowerName.endsWith('.flac')
      ? 'audio/flac'
      : 'audio/mpeg');

  return apiFetchJson<AudioIngestResponse>('/api/ingest/audio', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fileName: file.name,
      mimeType: inferredMime,
      base64Data,
    }),
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function analyzeProjectSources(params: {
  projectName: string;
  clientName: string;
  sources: Source[];
  sectionNames: string[];
}): Promise<AnalyzeResponse> {
  const start = await apiFetchJson<AnalyzeStartResponse>('/api/analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      projectName: params.projectName,
      clientName: params.clientName,
      sources: params.sources.map((s) => ({
        id: s.id,
        name: s.name,
        type: s.type,
        status: s.status,
        text: s.text,
      })),
      sectionNames: params.sectionNames,
    }),
  });

  // Direct synchronous payload fallback (if ever returned synchronously)
  if (Array.isArray(start.requirements) && start.summary && start.model) {
    return {
      requirements: start.requirements,
      summary: start.summary,
      model: start.model,
      checksStatus: start.checksStatus ?? 'unavailable',
    };
  }

  if (!start.jobId) {
    throw new Error(
      start.error || 'Server did not return an analysis job ID. Please retry.'
    );
  }

  const pollUrl = `/api/analyze/jobs/${encodeURIComponent(start.jobId)}`;
  const deadline = Date.now() + ANALYZE_MAX_WAIT_MS;

  while (Date.now() < deadline) {
    await sleep(ANALYZE_POLL_INTERVAL_MS);
    const poll = await apiFetchJson<AnalyzeJobPollResponse>(
      pollUrl,
      { cache: 'no-store' },
      { allowOkFalse: true }
    );

    if (poll.status === 'completed' && Array.isArray(poll.requirements) && poll.summary && poll.model) {
      return {
        requirements: poll.requirements,
        summary: poll.summary,
        model: poll.model,
        checksStatus: poll.checksStatus ?? 'unavailable',
      };
    }

    if (poll.status === 'failed' || poll.ok === false) {
      throw new Error(poll.error || 'Gemini analysis failed. Please retry.');
    }
  }

  throw new Error('Analysis timed out after 5 minutes. Please retry.');
}
