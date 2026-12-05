/**
 * Thin local Node.js / Vite preview adapter (port 3000) for AI Studio development.
 * Delegates ALL `/api/*` requests directly to the exact same pure Web Fetch API
 * handler (`src/worker/api.ts`) used by the Cloudflare Workers production entrypoint.
 *
 * For Cloudflare Workers deployment (`wrangler deploy`), `server.ts` is NOT bundled;
 * Cloudflare runs `src/worker/index.ts` directly with Workers Static Assets (`./dist`).
 */
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import express, { type Request as ExpressRequest, type Response as ExpressResponse } from 'express';
import { createServer as createViteServer } from 'vite';
import { handleApiRequest } from './src/worker/api';
import type { ReliefGridWorkerEnv } from './src/worker/types';

const PORT = Number(process.env.PORT ?? 3000);
const IS_PROD = process.env.NODE_ENV === 'production';
const ROOT_DIR = process.cwd();

interface AppletFirebaseConfig {
  projectId?: string;
  apiKey?: string;
  authDomain?: string;
  firestoreDatabaseId?: string;
  storageBucket?: string;
  appId?: string;
}

function readFirebaseConfigSafe(): AppletFirebaseConfig | null {
  try {
    const filePath = path.resolve(ROOT_DIR, 'firebase-applet-config.json');
    if (!fs.existsSync(filePath)) return null;
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf8')) as AppletFirebaseConfig;
    if (!raw.projectId || raw.projectId === 'remixed-project-id') return null;
    return raw;
  } catch {
    return null;
  }
}

function buildLocalWorkerEnv(): ReliefGridWorkerEnv {
  const fb = readFirebaseConfigSafe();
  return {
    RUNTIME_NAME: 'node-dev-adapter',
    APP_ENV: IS_PROD ? 'production' : 'development',
    AI_PROVIDER: process.env.AI_PROVIDER ?? 'none',
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    CRON_SECRET: process.env.CRON_SECRET,
    FIREBASE_SERVICE_ACCOUNT_JSON: process.env.FIREBASE_SERVICE_ACCOUNT_JSON,
    ALLOWED_ORIGINS: process.env.ALLOWED_ORIGINS ?? '',
    VITE_SIMULATION_MODE: process.env.VITE_SIMULATION_MODE ?? 'false',
    MAX_SOLVER_ITEMS: process.env.MAX_SOLVER_ITEMS ?? '120',
    MAX_REQUEST_BODY_BYTES: process.env.MAX_REQUEST_BODY_BYTES ?? '1048576',
    FIREBASE_PROJECT_ID: process.env.FIREBASE_PROJECT_ID ?? fb?.projectId,
    FIRESTORE_DATABASE_ID: process.env.FIRESTORE_DATABASE_ID ?? fb?.firestoreDatabaseId,
    FIREBASE_AUTH_DOMAIN: process.env.FIREBASE_AUTH_DOMAIN ?? fb?.authDomain,
    FIREBASE_STORAGE_BUCKET: process.env.FIREBASE_STORAGE_BUCKET ?? fb?.storageBucket,
    FIREBASE_APP_ID: process.env.FIREBASE_APP_ID ?? fb?.appId,
  };
}

async function readRawBody(req: ExpressRequest): Promise<Buffer | undefined> {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    return undefined;
  }
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  return chunks.length > 0 ? Buffer.concat(chunks) : undefined;
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');

  // Baseline edge-equivalent security headers for local dev preview
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(self), geolocation=(self), microphone=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    if (req.path === '/sw.js') {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    }
    next();
  });

  // Delegate ALL /api and /api/* traffic to the shared Cloudflare Worker Fetch API handler
  app.all(['/api', '/api/*'], async (req: ExpressRequest, res: ExpressResponse) => {
    try {
      const protocol = (req.headers['x-forwarded-proto'] as string)?.split(',')[0]?.trim() || 'http';
      const host = req.headers.host || `localhost:${PORT}`;
      const fullUrl = `${protocol}://${host}${req.originalUrl}`;

      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) {
        if (typeof v === 'string') headers.set(k, v);
        else if (Array.isArray(v)) headers.set(k, v.join(', '));
      }

      const rawBody = await readRawBody(req);
      const webReq = new Request(fullUrl, {
        method: req.method,
        headers,
        body: rawBody ? new Uint8Array(rawBody) : undefined,
      });

      const webRes = await handleApiRequest(webReq, buildLocalWorkerEnv(), {
        waitUntil: (p) => {
          void p.catch(() => undefined);
        },
      });

      res.status(webRes.status);
      webRes.headers.forEach((value, key) => {
        res.setHeader(key, value);
      });
      const buf = Buffer.from(await webRes.arrayBuffer());
      res.send(buf);
    } catch {
      res.status(500).json({
        error: {
          code: 'LOCAL_ADAPTER_ERROR',
          message: 'Local preview adapter failed to forward request.',
        },
      });
    }
  });

  // Frontend Vite middleware (dev) or static dist/ (prod)
  if (!IS_PROD) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(ROOT_DIR, 'dist');
    app.use(express.static(distDir, { index: false }));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ReliefGrid dev adapter listening on http://0.0.0.0:${PORT} (shared Worker Fetch API)`);
  });
}

startServer().catch((err) => {
  console.error('Fatal startup error:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
