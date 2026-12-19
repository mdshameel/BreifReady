import crypto from 'crypto';
import { Router, type NextFunction, type Request, type Response } from 'express';
import {
  ALLOWED_AUDIO_MIMES,
  ALLOWED_PDF_MIMES,
  analyzeSourcesWithGemini,
  checkGeminiHealth,
  GEMINI_MODEL,
  ingestAudioWithGemini,
  ingestPdfWithGemini,
  isGeminiKeyPresent,
  mapGeminiError,
  MAX_INGEST_BYTES,
  sanitizeSnippet,
  type AnalyzeProjectResult,
} from './gemini.ts';
import { verifyWithDecisions, type DecisionsCheckStatus } from './decisions.ts';
import type { AnalyzeSourceInput } from './verifyQuotes.ts';

export function logApiFailure(route: string, status: number, upstream?: string): void {
  const snippet = sanitizeSnippet(upstream);
  console.error(
    `[API Error] route=${route} status=${status} upstream=${JSON.stringify(snippet)}`
  );
}

interface AnalysisJobRecord {
  id: string;
  status: 'running' | 'completed' | 'failed';
  createdAt: number;
  result?: AnalyzeProjectResult & { checksStatus: DecisionsCheckStatus };
  error?: string;
  code?: string;
}

const JOB_TTL_MS = 15 * 60 * 1000;
const analysisJobs = new Map<string, AnalysisJobRecord>();

function pruneExpiredJobs(): void {
  const cutoff = Date.now() - JOB_TTL_MS;
  for (const [id, job] of analysisJobs.entries()) {
    if (job.createdAt < cutoff) {
      analysisJobs.delete(id);
    }
  }
}

function decodeValidatedBase64(
  base64Data: unknown,
  maxBytes: number
): { buffer: Buffer } | { error: string; code: string } {
  if (typeof base64Data !== 'string' || base64Data.trim().length === 0) {
    return { error: 'File content is required.', code: 'empty_file' };
  }
  const clean = base64Data.includes(',') ? base64Data.split(',')[1] : base64Data;
  const buffer = Buffer.from(clean, 'base64');
  if (buffer.length === 0) {
    return { error: 'Uploaded file could not be decoded or is empty.', code: 'empty_file' };
  }
  if (buffer.length > maxBytes) {
    const mb = Math.round(maxBytes / (1024 * 1024));
    return {
      error: `File exceeds the ${mb} MB limit (${(buffer.length / (1024 * 1024)).toFixed(1)} MB).`,
      code: 'file_too_large',
    };
  }
  return { buffer };
}

export function createApiRouter(): Router {
  const router = Router();

  router.get('/health', (_req, res) => {
    res.json({
      ok: true,
      workspace: 'Vance Studio',
      geminiKeyConfigured: isGeminiKeyPresent(),
      model: GEMINI_MODEL,
      maxIngestBytes: MAX_INGEST_BYTES,
    });
  });

  // Live Gemini connectivity check ("Reply with OK") — returns { ok: true, model } or { ok: false, reason, code }
  router.get('/gemini/health', async (_req, res) => {
    const result = await checkGeminiHealth();
    res.json(result);
  });

  // 1a. Ingest PDF natively with Gemini ([Page N] markers)
  router.post('/ingest/pdf', async (req, res) => {
    try {
      const { fileName, mimeType, base64Data } = (req.body ?? {}) as {
        fileName?: string;
        mimeType?: string;
        base64Data?: string;
      };

      const normalizedMime = (mimeType ?? '').toLowerCase().split(';')[0].trim();
      const lowerName = (fileName ?? '').toLowerCase();
      if (!ALLOWED_PDF_MIMES.has(normalizedMime) && !lowerName.endsWith('.pdf')) {
        logApiFailure('/api/ingest/pdf', 400, `Unsupported file type: ${mimeType || fileName}`);
        res.status(400).json({
          ok: false,
          code: 'unsupported_format',
          error: 'Only PDF files are accepted on this endpoint.',
        });
        return;
      }

      const decoded = decodeValidatedBase64(base64Data, MAX_INGEST_BYTES);
      if ('error' in decoded) {
        logApiFailure('/api/ingest/pdf', 400, decoded.error);
        res.status(400).json({ ok: false, code: decoded.code, error: decoded.error });
        return;
      }

      const result = await ingestPdfWithGemini(decoded.buffer, fileName || 'document.pdf');
      res.json({ ok: true, ...result });
    } catch (err) {
      const mapped = mapGeminiError(err);
      logApiFailure('/api/ingest/pdf', mapped.status, mapped.upstreamSnippet || mapped.message);
      res.status(mapped.status).json({ ok: false, code: mapped.code, error: mapped.message });
    }
  });

  // 1b. Ingest Audio with Gemini ({speaker, timestamp "m:ss", text} -> "[0:14] Speaker: ...")
  router.post('/ingest/audio', async (req, res) => {
    try {
      const { fileName, mimeType, base64Data } = (req.body ?? {}) as {
        fileName?: string;
        mimeType?: string;
        base64Data?: string;
      };

      const normalizedMime = (mimeType ?? '').toLowerCase().split(';')[0].trim();
      if (!ALLOWED_AUDIO_MIMES.has(normalizedMime)) {
        const msg = `Unsupported audio type "${mimeType || 'unknown'}". Supported formats: MP3, M4A, WAV, OGG, WEBM, AAC, or FLAC.`;
        logApiFailure('/api/ingest/audio', 400, msg);
        res.status(400).json({ ok: false, code: 'unsupported_format', error: msg });
        return;
      }

      const decoded = decodeValidatedBase64(base64Data, MAX_INGEST_BYTES);
      if ('error' in decoded) {
        logApiFailure('/api/ingest/audio', 400, decoded.error);
        res.status(400).json({ ok: false, code: decoded.code, error: decoded.error });
        return;
      }

      const result = await ingestAudioWithGemini(
        decoded.buffer,
        normalizedMime,
        fileName || 'recording.m4a'
      );
      res.json({ ok: true, ...result });
    } catch (err) {
      const mapped = mapGeminiError(err);
      logApiFailure('/api/ingest/audio', mapped.status, mapped.upstreamSnippet || mapped.message);
      res.status(mapped.status).json({ ok: false, code: mapped.code, error: mapped.message });
    }
  });

  // 1c. Video ingestion explicitly disabled in this build
  router.post('/ingest/video', (_req, res) => {
    res.status(501).json({
      ok: false,
      code: 'not_enabled',
      error: 'Video ingestion is not enabled in this build.',
    });
  });

  // 2 & 3. Analyze all Ready sources asynchronously with job polling to prevent proxy timeouts
  router.post('/analyze', (req, res) => {
    pruneExpiredJobs();

    const { projectName, clientName, sources, sectionNames } = (req.body ?? {}) as {
      projectName?: string;
      clientName?: string;
      sources?: Array<AnalyzeSourceInput & { status?: string }>;
      sectionNames?: string[];
    };

    if (!Array.isArray(sources) || sources.length === 0) {
      const msg = 'At least one Ready source is required for analysis.';
      logApiFailure('/api/analyze', 400, msg);
      res.status(400).json({ ok: false, code: 'no_ready_sources', error: msg });
      return;
    }

    const notReady = sources.filter((s) => s.status && s.status !== 'ready');
    if (notReady.length > 0) {
      const msg = 'All sources must have status Ready before analysis can run.';
      logApiFailure('/api/analyze', 400, msg);
      res.status(400).json({ ok: false, code: 'sources_not_ready', error: msg });
      return;
    }

    const readySources: AnalyzeSourceInput[] = sources
      .filter(
        (s) => typeof s.id === 'string' && typeof s.text === 'string' && s.text.trim().length > 0
      )
      .map((s) => ({
        id: s.id,
        name: s.name || 'Untitled source',
        type: s.type || 'text',
        text: s.text,
      }));

    if (readySources.length === 0) {
      const msg = 'None of the Ready sources contain readable text to analyze.';
      logApiFailure('/api/analyze', 400, msg);
      res.status(400).json({ ok: false, code: 'empty_sources', error: msg });
      return;
    }

    if (!isGeminiKeyPresent()) {
      const msg = 'Missing API key. Add GEMINI_API_KEY in Settings > Secrets.';
      logApiFailure('/api/analyze', 503, 'GEMINI_API_KEY missing');
      res.status(503).json({ ok: false, code: 'missing_key', error: msg });
      return;
    }

    const jobId = `job_${crypto.randomBytes(8).toString('hex')}`;
    const record: AnalysisJobRecord = {
      id: jobId,
      status: 'running',
      createdAt: Date.now(),
    };
    analysisJobs.set(jobId, record);

    const cleanSectionNames = Array.isArray(sectionNames) ? sectionNames : [];

    // Run Gemini analysis + Decisions verification pass asynchronously so HTTP responds immediately
    void (async () => {
      const baseResult = await analyzeSourcesWithGemini({
        projectName: projectName || 'Untitled Project',
        clientName: clientName || 'Client',
        sources: readySources,
        sectionNames: cleanSectionNames,
      });

      const decisionsResult = await verifyWithDecisions({
        requirements: baseResult.requirements,
        sources: readySources,
        sectionNames: cleanSectionNames,
      });

      const finalRequirements = decisionsResult.requirements;
      record.status = 'completed';
      record.result = {
        requirements: finalRequirements,
        summary: {
          ...baseResult.summary,
          total: finalRequirements.length,
          confirmed: finalRequirements.filter((r) => r.category === 'confirmed').length,
          unclear: finalRequirements.filter((r) => r.category === 'unclear').length,
          missing: finalRequirements.filter((r) => r.category === 'missing').length,
          downgradedCount:
            baseResult.summary.downgradedCount + decisionsResult.downgradedCount,
        },
        model: baseResult.model,
        checksStatus: decisionsResult.checksStatus,
      };
    })().catch((err) => {
      const mapped = mapGeminiError(err);
      logApiFailure(
        `/api/analyze (job ${jobId})`,
        mapped.status,
        mapped.upstreamSnippet || mapped.message
      );
      record.status = 'failed';
      record.code = mapped.code;
      record.error = mapped.message;
    });

    res.status(202).json({
      ok: true,
      jobId,
      status: 'running',
    });
  });

  // Poll analysis job status
  router.get('/analyze/jobs/:jobId', (req, res) => {
    pruneExpiredJobs();
    const job = analysisJobs.get(req.params.jobId);
    if (!job) {
      logApiFailure(`/api/analyze/jobs/${req.params.jobId}`, 404, 'Analysis job not found');
      res.status(404).json({
        ok: false,
        code: 'job_not_found',
        error: 'Analysis job expired or was not found. Please retry.',
      });
      return;
    }

    if (job.status === 'running') {
      res.json({ ok: true, jobId: job.id, status: 'running' });
      return;
    }

    if (job.status === 'completed' && job.result) {
      res.json({
        ok: true,
        jobId: job.id,
        status: 'completed',
        ...job.result,
      });
      return;
    }

    res.json({
      ok: false,
      jobId: job.id,
      status: 'failed',
      code: job.code || 'analysis_failed',
      error: job.error || 'Gemini analysis failed. Please retry.',
    });
  });

  // Unknown /api/* paths ALWAYS return 404 JSON — never fall through to SPA HTML
  router.use((req: Request, res: Response) => {
    logApiFailure(req.originalUrl || req.path, 404, 'Unknown API path');
    res.status(404).json({ ok: false, error: 'Not found', code: 'not_found' });
  });

  // Express error-handling middleware so every /api error returns JSON, never HTML/text
  router.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    const mapped = mapGeminiError(err);
    logApiFailure(
      req.originalUrl || req.path,
      mapped.status,
      mapped.upstreamSnippet || mapped.message
    );
    res.status(mapped.status).json({
      ok: false,
      error: mapped.message,
      code: mapped.code,
    });
  });

  return router;
}
