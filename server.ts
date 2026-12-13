import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { createApiRouter, logApiFailure } from './server/routes.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const isProduction = process.env.NODE_ENV === 'production';
const PORT = isProduction ? Number(process.env.PORT || 3000) : 3000;

async function startServer() {
  const app = express();

  // Body parser with generous limit (>= 10mb; 30mb supports 20 MB base64 PDF/audio uploads)
  app.use(express.json({ limit: '30mb' }));

  // Catch JSON body parser errors (malformed JSON / payload too large) on /api as JSON, never HTML
  app.use('/api', (err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (!err) {
      next();
      return;
    }
    const errObj = err as { status?: number; type?: string; message?: string };
    const status =
      errObj.type === 'entity.too.large'
        ? 413
        : typeof errObj.status === 'number' && errObj.status >= 400 && errObj.status < 600
        ? errObj.status
        : 400;
    const code =
      errObj.type === 'entity.too.large'
        ? 'payload_too_large'
        : errObj.type === 'entity.parse.failed'
        ? 'invalid_json_body'
        : 'bad_request';
    const message =
      errObj.type === 'entity.too.large'
        ? 'Request payload is too large. Please keep uploads under 20 MB.'
        : errObj.type === 'entity.parse.failed'
        ? 'Malformed JSON in request body.'
        : 'Invalid API request.';

    logApiFailure(req.originalUrl || req.path, status, errObj.message || code);
    res.status(status).json({ ok: false, error: message, code });
  });

  // Register ALL /api routes BEFORE Vite dev middleware and static/SPA fallback
  app.use('/api', createApiRouter());

  // Final safety net: never let any /api/* request fall through to Vite or SPA HTML
  app.use('/api', (req: Request, res: Response) => {
    logApiFailure(req.originalUrl || req.path, 404, 'Unknown API route');
    res.status(404).json({ ok: false, error: 'Not found', code: 'not_found' });
  });

  const httpServer = http.createServer(app);
  // Generous timeouts for large PDF/audio uploads and long-running operations
  httpServer.requestTimeout = 300_000;
  httpServer.headersTimeout = 305_000;
  httpServer.keepAliveTimeout = 65_000;

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
        watch: process.env.DISABLE_HMR === 'true' ? null : {},
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (req: Request, res: Response) => {
      // Double-guard: SPA fallback must never handle /api/*
      if (req.path.startsWith('/api')) {
        res.status(404).json({ ok: false, error: 'Not found', code: 'not_found' });
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    const hasGeminiKey = Boolean(
      process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
    );
    console.log(`GEMINI_API_KEY present: ${hasGeminiKey}`);
    console.log(`BriefReady server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start BriefReady server:', err);
  process.exit(1);
});
