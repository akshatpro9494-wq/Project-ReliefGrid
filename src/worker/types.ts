import type { R2Bucket } from '@cloudflare/workers-types';

/**
 * Shared Cloudflare Worker runtime environment contract.
 * Kept strictly compatible with standard Fetch API + optional Cloudflare bindings
 * so it can execute inside `workerd` AND be adapted locally inside `server.ts`.
 */
export interface StaticAssetsBinding {
  fetch(input: Request | string | URL, init?: RequestInit): Promise<Response>;
}

export interface CloudflareRateLimiterBinding {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface WorkerExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException?(): void;
}

export interface ReliefGridWorkerEnv {
  // Cloudflare Workers Static Assets binding (configured in wrangler.jsonc)
  ASSETS?: StaticAssetsBinding;
  // Optional Cloudflare Rate Limiting binding (if enabled on the account)
  RATE_LIMITER?: CloudflareRateLimiterBinding;
  REQUEST_PHOTOS?: R2Bucket;

  // Non-secret public runtime variables (wrangler.jsonc `vars`)
  APP_ENV?: string;
  RELIEFGRID_FIREBASE_ENABLED?: string;
  FIREBASE_AUTH_PROXY_ENABLED?: string;
  RELEASE_VERSION?: { id: string; tag?: string };
  AI_PROVIDER?: string;
  FIREBASE_PROJECT_ID?: string;
  FIRESTORE_DATABASE_ID?: string;
  FIREBASE_AUTH_DOMAIN?: string;
  FIREBASE_STORAGE_BUCKET?: string;
  FIREBASE_APP_ID?: string;
  MAX_SOLVER_ITEMS?: string;
  MAX_REQUEST_BODY_BYTES?: string;
  ALLOWED_ORIGINS?: string;
  VITE_SIMULATION_MODE?: string;

  // Confidential runtime secrets (ONLY via `wrangler secret put` or gitignored `.dev.vars`)
  GEMINI_API_KEY?: string;
  CRON_SECRET?: string;
  FIREBASE_SERVICE_ACCOUNT_JSON?: string;

  // Optional injected runtime label ('cloudflare-workers' | 'node-dev-adapter')
  RUNTIME_NAME?: 'cloudflare-workers' | 'node-dev-adapter';
}
