/**
 * Cloudflare Worker entrypoint for ReliefGrid (Workers with Static Assets).
 * - `/api/*` requests run Worker-first (`run_worker_first: ["/api/*"]` in wrangler.jsonc)
 *   and ALWAYS receive JSON/CSV API responses (never SPA HTML on unknown API routes).
 * - Static files and SPA deep links are served via `env.ASSETS` with
 *   `not_found_handling: "single-page-application"`.
 * - Optional `scheduled()` handler is idempotent and dormant until Cron Triggers are enabled.
 */
import { handleApiRequest } from './api';
import { handleFirebaseAuthHelper } from './firebaseAuthHelper';
import type { ReliefGridWorkerEnv, WorkerExecutionContext } from './types';

export interface ScheduledControllerLike {
  cron: string;
  scheduledTime: number;
  noRetry(): void;
}

export default {
  async fetch(
    request: Request,
    env: ReliefGridWorkerEnv,
    ctx: WorkerExecutionContext
  ): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/__/auth/') || url.pathname === '/__/firebase/init.json') {
      return handleFirebaseAuthHelper(request, url, env);
    }

    // Strictly handle /api and /api/* inside the Worker — never fall through to SPA HTML
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      return handleApiRequest(
        request,
        { ...env, RUNTIME_NAME: env.RUNTIME_NAME ?? 'cloudflare-workers' },
        ctx
      );
    }

    // Delegate non-API static assets & SPA routes to Workers Static Assets binding
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response(
      JSON.stringify({
        error: {
          code: 'ASSETS_BINDING_MISSING',
          message: 'Static assets binding is unavailable.',
        },
      }),
      {
        status: 500,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store, private',
        },
      }
    );
  },

  async scheduled(
    controller: ScheduledControllerLike,
    env: ReliefGridWorkerEnv,
    ctx: WorkerExecutionContext
  ): Promise<void> {
    // Idempotent, safe maintenance hook (dormant unless triggers.crons is enabled in wrangler.jsonc)
    const run = async () => {
      const hasServiceAccount = Boolean(env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim());
      if (!hasServiceAccount) {
        // Starter-tier posture: no background privileged writes without configured service account
        return;
      }
      // Reserved for future idempotent reservation TTL expiration sweep once live operations are authorized.
      void controller.cron;
    };
    ctx.waitUntil(run());
  },
};
