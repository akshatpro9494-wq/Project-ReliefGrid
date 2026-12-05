/**
 * Unified, runtime-agnostic Web Fetch API router for ReliefGrid (`/api/*`).
 * Executes natively inside Cloudflare Workers (`workerd`) AND via the thin
 * Node/Express adapter (`server.ts`) during local AI Studio preview.
 *
 * ZERO Node.js built-ins. ZERO Express dependency. ZERO in-memory authoritative DB state.
 */
import { z } from 'zod';
import { runBaselineAllocation, runMinCostEquityAllocation } from '../domain/allocation';
import {
  exportOcha3w4wCsv,
  exportPublicGeoJson,
  exportRequirementsCsv,
} from '../domain/analytics';
import { RESOURCE_CATALOG } from '../domain/catalog';
import { scoreDuplicatePair } from '../domain/duplicates';
import { AtomicReservationStore } from '../domain/inventory';
import { allocationRecommendRequestSchema } from '../domain/schemas';
import {
  buildSimulationDataset,
  runAlgorithmicBenchmark,
} from '../domain/simulation';
import { DEFAULT_LIVE_SETTINGS } from '../domain/workspace';
import { evaluateVolunteerEligibility } from '../domain/volunteers';
import {
  extractBearerToken,
  verifyFirebaseIdToken,
  type JsonWebKeyWithKid,
} from './firebaseAuth';
import {
  FirestoreRestClient,
  getServiceAccountAccessToken,
  parseServiceAccountJson,
} from './firestoreRest';
import {
  applySecurityHeaders,
  checkRateLimit,
  errorResponse,
  jsonResponse,
  readJsonBodyBounded,
  redactPii,
  timingSafeEqual,
} from './security';
import type { ReliefGridWorkerEnv, WorkerExecutionContext } from './types';
import { handleRequestPhoto } from './requestPhoto';

declare const RELIEFGRID_EXERCISE_APIS: false | undefined;

export interface ApiHandlerDependencies {
  fetchFn?: typeof fetch;
  jwksOverride?: { keys: JsonWebKeyWithKid[] };
  nowSec?: number;
}

const DEFAULT_MAX_BODY_BYTES = 1_048_576; // 1 MiB
const DEFAULT_MAX_SOLVER_ITEMS = 120; // Protects Cloudflare Workers Free 10 ms CPU ceiling
const FREE_PLAN_CPU_MS_BUDGET = 10;

const concSchema = z
  .object({
    requirementQty: z.number().positive().max(100_000).default(500),
    offers: z
      .array(
        z.object({
          orgLabel: z.string().min(1).max(80),
          batchAvail: z.number().positive().max(100_000),
          requestedQty: z.number().positive().max(100_000),
          idempotencyKey: z.string().min(2).max(80),
        })
      )
      .min(1)
      .max(100),
  })
  .strict();

const duplicateScoreSchema = z.object({ a: z.any(), b: z.any() }).strict();

const volunteerMatchSchema = z
  .object({
    profile: z.any(),
    task: z.any(),
    existingAssignments: z.array(z.any()).default([]),
    actorMode: z.enum(['self', 'coordinator']).default('self'),
  })
  .strict();

const exportSchema = z
  .object({
    format: z.enum(['requirements_csv', 'ocha_3w4w_csv', 'geojson', 'json']),
    dataset: z.enum(['simulation']).default('simulation'),
    includeRestricted: z.boolean().default(false),
  })
  .strict();

function getMaxBodyBytes(env: ReliefGridWorkerEnv): number {
  const n = Number(env.MAX_REQUEST_BODY_BYTES);
  if (Number.isFinite(n) && n >= 1024 && n <= 5_242_880) return Math.floor(n);
  return DEFAULT_MAX_BODY_BYTES;
}

function getMaxSolverItems(env: ReliefGridWorkerEnv): number {
  const n = Number(env.MAX_SOLVER_ITEMS);
  if (Number.isFinite(n) && n >= 10 && n <= 1000) return Math.floor(n);
  return DEFAULT_MAX_SOLVER_ITEMS;
}

function handlePreflight(request: Request, env: ReliefGridWorkerEnv, allowMethods: string): Response {
  const headers = new Headers();
  applySecurityHeaders(headers, request, env, {
    cacheControl: 'no-store, private',
    allowMethods,
  });
  return new Response(null, { status: 204, headers });
}

function methodNotAllowed(request: Request, env: ReliefGridWorkerEnv, allow: string): Response {
  return errorResponse(
    request,
    env,
    405,
    'METHOD_NOT_ALLOWED',
    `HTTP method ${request.method} is not allowed for this endpoint. Allowed: ${allow}.`,
    { Allow: allow }
  );
}

export async function handleApiRequest(
  request: Request,
  env: ReliefGridWorkerEnv,
  _ctx?: WorkerExecutionContext,
  deps: ApiHandlerDependencies = {}
): Promise<Response> {
  const url = new URL(request.url);
  const pathname = url.pathname.replace(/\/+$/, '') || '/';
  const method = request.method.toUpperCase();
  const maxBodyBytes = getMaxBodyBytes(env);
  const production = env.APP_ENV === 'production';
  const firebaseEnabled = !production || env.RELIEFGRID_FIREBASE_ENABLED === 'true';

  try {
    const photoRequest = /^\/api\/v1\/requests\/([a-zA-Z0-9_-]{1,128})\/photo$/.exec(pathname);
    if (photoRequest) return await handleRequestPhoto(request, photoRequest[1], env, deps);
    // ── GET /api/health ───────────────────────────────────────────────────────
    if (pathname === '/api/health') {
      if (method === 'OPTIONS') return handlePreflight(request, env, 'GET, OPTIONS');
      if (method !== 'GET') return methodNotAllowed(request, env, 'GET, OPTIONS');

      const rl = await checkRateLimit({
        request,
        bucket: 'health',
        maxRequests: 60,
        windowMs: 60_000,
        binding: env.RATE_LIMITER,
      });
      if (!rl.allowed) {
        return errorResponse(
          request,
          env,
          429,
          'RATE_LIMIT_EXCEEDED',
          `Too many requests. Retry in ${rl.retryAfterSec}s.`,
          { 'Retry-After': String(rl.retryAfterSec) }
        );
      }

      const projectId = env.FIREBASE_PROJECT_ID?.trim() || null;
      const databaseId = env.FIRESTORE_DATABASE_ID?.trim() || '(default)';
      const authDomainConfigured = Boolean(env.FIREBASE_AUTH_DOMAIN?.trim());
      const storageConfigured = Boolean(env.FIREBASE_STORAGE_BUCKET?.trim());
      const appConfigured = Boolean(projectId && projectId !== 'remixed-project-id' && env.FIREBASE_APP_ID?.trim());
      const saCreds = parseServiceAccountJson(env.FIREBASE_SERVICE_ACCOUNT_JSON);
      const aiProvider = (env.AI_PROVIDER ?? 'none').trim().toLowerCase();
      const aiKeyConfigured = Boolean(
        aiProvider !== 'none' &&
          env.GEMINI_API_KEY &&
          env.GEMINI_API_KEY.trim().length > 0 &&
          env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
      );

      // Optional opt-in live REST connectivity check (`?verify=1`) so standard health probes stay instant & zero-subrequest
      let restProbe: {
        checked: boolean;
        reachable: boolean;
        rulesResponding: boolean;
        detail: string;
      } = {
        checked: false,
        reachable: false,
        rulesResponding: false,
        detail: 'Pass ?verify=1 to run a live Firestore REST read-only reachability probe.',
      };

      if (firebaseEnabled && url.searchParams.get('verify') === '1' && projectId && projectId !== 'remixed-project-id') {
        const client = new FirestoreRestClient({
          projectId,
          databaseId,
          fetchFn: deps.fetchFn ?? fetch,
        });
        let saToken: string | undefined;
        if (saCreds) {
          try {
            saToken = await getServiceAccountAccessToken(saCreds, deps.fetchFn ?? fetch);
          } catch {
            saToken = undefined;
          }
        }
        const probeResult = await client.checkReachability(saToken);
        restProbe = {
          checked: true,
          reachable: probeResult.reachable,
          rulesResponding: probeResult.rulesResponding,
          detail: probeResult.detail,
        };
      }

      return jsonResponse(
        {
          worker: {
            available: true,
            runtime: env.RUNTIME_NAME ?? 'cloudflare-workers',
            edgeRateLimiterBound: Boolean(env.RATE_LIMITER),
            staticAssetsBound: Boolean(env.ASSETS),
          },
          app: {
            status: 'ok',
            name: 'ReliefGrid',
            version: '1.5.0',
            environment: env.APP_ENV || 'development',
            deploymentVersion: env.RELEASE_VERSION?.id ?? null,
            revision: env.RELEASE_VERSION?.tag ?? null,
            simulationModeEnv: env.VITE_SIMULATION_MODE === 'true',
          },
          config: {
            firebaseClientConfigured: appConfigured,
            firebaseAccessEnabled: firebaseEnabled,
            firebaseAuthConfigured: authDomainConfigured && Boolean(projectId),
            tokenVerifierMode: 'webcrypto_rs256_jwks',
            firestoreDatabaseConfigured: Boolean(projectId && databaseId),
            firestoreAdapterMode: saCreds ? 'rest_v1_service_account' : 'client_sdk_with_rules_and_rest_passthrough',
            serviceAccountConfigured: Boolean(saCreds),
            storageBucketConfigured: storageConfigured,
            privatePhotoStorageAvailable: firebaseEnabled && Boolean(env.REQUEST_PHOTOS),
            aiProvider,
            aiKeyConfigured,
            cronSecretConfigured: Boolean(env.CRON_SECRET && env.CRON_SECRET.trim().length > 0),
          },
          liveVerification: {
            note: 'Configuration and service verification are reported separately.',
            firestoreRestProbe: firebaseEnabled ? restProbe : { ...restProbe, detail: 'Firestore probing is disabled for this release.' },
            firebaseAuthenticationVerified: false,
            firestorePersistenceVerified: false,
            storageBucketProvisioned: 'unverified',
            storagePersistenceVerified: false,
          },
          operationalFlags: {
            source: 'firestore_authoritative',
            institutionalActivation: 'not_reported_by_worker',
            publicIncidentInfo: false,
            citizenRequests: DEFAULT_LIVE_SETTINGS.citizenRequests,
            orgOnboarding: DEFAULT_LIVE_SETTINGS.orgOnboarding,
            volunteerRegistration: DEFAULT_LIVE_SETTINGS.volunteerRegistration,
            liveCommitments: DEFAULT_LIVE_SETTINGS.liveCommitments,
            allocationApprovals: DEFAULT_LIVE_SETTINGS.allocationApprovals,
            dispatchManagement: DEFAULT_LIVE_SETTINGS.dispatchManagement,
            distributionRecording: DEFAULT_LIVE_SETTINGS.distributionRecording,
            optionalAiEnabled: false,
            emergencySuspension: DEFAULT_LIVE_SETTINGS.emergencySuspension,
          },
          checkedAt: new Date().toISOString(),
        },
        request,
        env,
        { cacheControl: 'no-store, private' }
      );
    }

    // ── GET /api/v1/public/catalog ────────────────────────────────────────────
    if (pathname === '/api/v1/public/catalog') {
      if (method === 'OPTIONS') return handlePreflight(request, env, 'GET, OPTIONS');
      if (method !== 'GET') return methodNotAllowed(request, env, 'GET, OPTIONS');

      const rl = await checkRateLimit({
        request,
        bucket: 'catalog',
        maxRequests: 120,
        windowMs: 60_000,
        binding: env.RATE_LIMITER,
      });
      if (!rl.allowed) {
        return errorResponse(request, env, 429, 'RATE_LIMIT_EXCEEDED', 'Too many catalog requests.', {
          'Retry-After': String(rl.retryAfterSec),
        });
      }

      return jsonResponse(
        {
          categoriesCount: RESOURCE_CATALOG.length,
          items: RESOURCE_CATALOG,
        },
        request,
        env,
        { cacheControl: 'public, max-age=300' }
      );
    }

    // ── GET /api/v1/auth/verify (Cryptographic Web Crypto Firebase ID Token check) ──
    if (pathname === '/api/v1/auth/verify') {
      if (method === 'OPTIONS') return handlePreflight(request, env, 'GET, OPTIONS');
      if (method !== 'GET') return methodNotAllowed(request, env, 'GET, OPTIONS');

      const rl = await checkRateLimit({
        request,
        bucket: 'auth_verify',
        maxRequests: 30,
        windowMs: 60_000,
        binding: env.RATE_LIMITER,
      });
      if (!rl.allowed) {
        return errorResponse(request, env, 429, 'RATE_LIMIT_EXCEEDED', 'Too many authentication checks.', {
          'Retry-After': String(rl.retryAfterSec),
        });
      }

      const token = extractBearerToken(request);
      if (!token) {
        return errorResponse(
          request,
          env,
          401,
          'AUTH_REQUIRED',
          'Missing or invalid Authorization: Bearer <Firebase ID Token> header.'
        );
      }
      if (!firebaseEnabled) {
        return errorResponse(request, env, 503, 'FIREBASE_DISABLED', 'Account access is unavailable.');
      }

      const saCreds = parseServiceAccountJson(env.FIREBASE_SERVICE_ACCOUNT_JSON);
      let saToken: string | undefined;
      if (saCreds) {
        try {
          saToken = await getServiceAccountAccessToken(saCreds, deps.fetchFn ?? fetch);
        } catch {
          saToken = undefined;
        }
      }

      const verified = await verifyFirebaseIdToken(token, {
        projectId: env.FIREBASE_PROJECT_ID?.trim() ?? '',
        fetchFn: deps.fetchFn ?? fetch,
        jwksOverride: deps.jwksOverride,
        nowSec: deps.nowSec,
        serviceAccountAccessToken: saToken,
      });

      if (!verified.ok) {
        return errorResponse(request, env, verified.status, verified.code, verified.message);
      }

      return jsonResponse(
        {
          authenticated: true,
          verificationMethod: 'webcrypto_rs256_jwks',
          revocationChecked: verified.revocationChecked,
          user: {
            uid: verified.claims.uid,
            email: verified.claims.email,
            emailVerified: verified.claims.emailVerified,
            signInProvider: verified.claims.signInProvider,
            expiresAt: new Date(verified.claims.expiresAt * 1000).toISOString(),
          },
        },
        request,
        env,
        { cacheControl: 'no-store, private' }
      );
    }

    // ── POST /api/v1/allocations/recommend (ALG-003 / ALG-004, Read-Only) ────
    if (pathname === '/api/v1/allocations/recommend') {
      if (method === 'OPTIONS') return handlePreflight(request, env, 'POST, OPTIONS');
      if (method !== 'POST') return methodNotAllowed(request, env, 'POST, OPTIONS');
      if (production) {
        return errorResponse(request, env, 503, 'OPERATIONS_DISABLED', 'Allocation workspaces are unavailable.');
      }

      const rl = await checkRateLimit({
        request,
        bucket: 'alloc',
        maxRequests: 40,
        windowMs: 60_000,
        binding: env.RATE_LIMITER,
      });
      if (!rl.allowed) {
        return errorResponse(request, env, 429, 'RATE_LIMIT_EXCEEDED', 'Too many solver requests.', {
          'Retry-After': String(rl.retryAfterSec),
        });
      }

      const body = await readJsonBodyBounded(request, maxBodyBytes);
      if (!body.ok) return errorResponse(request, env, body.status, body.code, body.message);

      const parsed = allocationRecommendRequestSchema.safeParse(body.data);
      if (!parsed.success) {
        return errorResponse(
          request,
          env,
          400,
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Invalid solver input.'
        );
      }

      const data = parsed.data;
      const maxItems = getMaxSolverItems(env);
      const totalItems = data.requirements.length + data.batches.length + (data.pledges?.length ?? 0);
      if (totalItems > maxItems) {
        return errorResponse(
          request,
          env,
          413,
          'SOLVER_WORKLOAD_LIMIT_EXCEEDED',
          `Solver workload (${totalItems} items) exceeds bounded Worker execution limit (${maxItems}). Use chunked district runs or upgrade Worker CPU limits.`
        );
      }

      const started = performance.now();
      const solverInput = {
        requirements: data.requirements,
        batches: data.batches,
        pledges: data.pledges,
        zones: data.zones,
        warehouses: data.warehouses,
        weights: data.weights,
        fairFloorRatio: data.fairFloorRatio,
        minShelfBufferDays: data.minShelfBufferDays,
        nowIso: data.nowIso,
      };
      const result =
        data.mode === 'min_cost_equity'
          ? runMinCostEquityAllocation(solverInput)
          : runBaselineAllocation(solverInput);
      const elapsedMs = Number((performance.now() - started).toFixed(2));

      return jsonResponse(
        {
          advisoryOnly: true,
          requiresCoordinatorApproval: true,
          runtimeMetrics: {
            elapsedMs,
            workloadItems: totalItems,
            maxSolverItems: maxItems,
            withinFreePlanCpuBudget: elapsedMs <= FREE_PLAN_CPU_MS_BUDGET,
          },
          result,
        },
        request,
        env,
        { cacheControl: 'no-store, private' }
      );
    }

    // ── POST /api/v1/allocations/simulate-concurrency ─────────────────────────
    if (typeof RELIEFGRID_EXERCISE_APIS === 'undefined' && !production && pathname === '/api/v1/allocations/simulate-concurrency') {
      if (method === 'OPTIONS') return handlePreflight(request, env, 'POST, OPTIONS');
      if (method !== 'POST') return methodNotAllowed(request, env, 'POST, OPTIONS');

      const rl = await checkRateLimit({
        request,
        bucket: 'conc',
        maxRequests: 30,
        windowMs: 60_000,
        binding: env.RATE_LIMITER,
      });
      if (!rl.allowed) {
        return errorResponse(request, env, 429, 'RATE_LIMIT_EXCEEDED', 'Too many concurrency simulations.', {
          'Retry-After': String(rl.retryAfterSec),
        });
      }

      const body = await readJsonBodyBounded(request, maxBodyBytes);
      if (!body.ok) return errorResponse(request, env, body.status, body.code, body.message);

      const parsed = concSchema.safeParse(body.data);
      if (!parsed.success) {
        return errorResponse(request, env, 400, 'VALIDATION_ERROR', 'Invalid concurrency simulation payload.');
      }

      const { requirementQty, offers } = parsed.data;
      const nowIso = new Date().toISOString();
      // Ephemeral per-request sandbox store (never treated as authoritative persistent inventory)
      const store = new AtomicReservationStore({
        requirements: [
          {
            requirementId: 'sim_conc_req',
            incidentId: 'SIM-CONCURRENCY',
            zoneId: 'sim_z02',
            resourceId: 'res_food_pkt',
            category: 'packaged_food',
            baseUnit: 'packet',
            periodKey: '2026-12-05',
            periodStart: nowIso,
            periodEnd: new Date(Date.now() + 86_400_000).toISOString(),
            requestedQty: requirementQty,
            verifiedQty: requirementQty,
            deliveredQty: 0,
            committedQty: 0,
            unallocatedQty: requirementQty,
            priorityLevel: 5,
            verificationStatus: 'verified',
            verificationSource: 'Concurrency Simulation Test',
            version: 1,
            lastUpdatedAt: nowIso,
          },
        ],
        batches: offers.map((o, idx) => ({
          batchId: `bat_${idx}`,
          warehouseId: `wh_${idx}`,
          orgId: `org_${idx}`,
          resourceId: 'res_food_pkt',
          baseUnit: 'packet',
          lotCode: `LOT-${o.orgLabel.replace(/[^A-Za-z0-9]/g, '').slice(0, 8)}-${idx + 1}`,
          onHandQty: o.batchAvail,
          reservedQty: 0,
          availableQty: o.batchAvail,
          incomingQty: 0,
          dispatchedQty: 0,
          damagedQty: 0,
          expiredQty: 0,
          condition: 'new',
          expiryDate: null,
          medicalAuthorized: false,
          version: 1,
          updatedAt: nowIso,
        })),
      });

      const results = await Promise.all(
        offers.map((o, idx) =>
          store.approveAndReserve({
            idempotencyKey: o.idempotencyKey,
            allocationId: `alc_${idx}`,
            incidentId: 'SIM-CONCURRENCY',
            requirementId: 'sim_conc_req',
            sourceType: 'inventory_batch',
            sourceId: `bat_${idx}`,
            requestedQty: o.requestedQty,
            actorUid: 'sim_coord_1',
            actorRole: 'incident_coordinator',
            nowIso,
          })
        )
      );

      const finalReq = store.requirements.get('sim_conc_req')!;
      const finalBatches = Array.from(store.batches.values());
      return jsonResponse(
        {
          isSimulation: true,
          authoritativePersistenceNote:
            'Simulation runs in a fresh per-request AtomicReservationStore. Live production reservations execute via Cloud Firestore runTransaction with idempotency keys.',
          initialRequirementR: requirementQty,
          finalCommittedC: finalReq.committedQty,
          finalUnmetU: finalReq.unallocatedQty,
          negativeInventoryDetected: finalBatches.some((b) => b.availableQty < 0),
          overAllocatedDetected: finalReq.committedQty > requirementQty,
          batchBalances: finalBatches.map((b, i) => ({
            orgLabel: offers[i].orgLabel,
            onHandQty: b.onHandQty,
            reservedQty: b.reservedQty,
            availableQty: b.availableQty,
          })),
          outcomes: results.map((r, i) => ({
            orgLabel: offers[i].orgLabel,
            ...r,
          })),
        },
        request,
        env,
        { cacheControl: 'no-store, private' }
      );
    }

    // ── POST /api/v1/duplicates/score (ALG-006) ───────────────────────────────
    if (pathname === '/api/v1/duplicates/score') {
      if (method === 'OPTIONS') return handlePreflight(request, env, 'POST, OPTIONS');
      if (method !== 'POST') return methodNotAllowed(request, env, 'POST, OPTIONS');
      if (production) {
        return errorResponse(request, env, 503, 'OPERATIONS_DISABLED', 'Duplicate review is unavailable.');
      }

      const rl = await checkRateLimit({
        request,
        bucket: 'dup',
        maxRequests: 60,
        windowMs: 60_000,
        binding: env.RATE_LIMITER,
      });
      if (!rl.allowed) {
        return errorResponse(request, env, 429, 'RATE_LIMIT_EXCEEDED', 'Too many duplicate score requests.', {
          'Retry-After': String(rl.retryAfterSec),
        });
      }

      const body = await readJsonBodyBounded(request, maxBodyBytes);
      if (!body.ok) return errorResponse(request, env, body.status, body.code, body.message);

      const parsed = duplicateScoreSchema.safeParse(body.data);
      if (!parsed.success || !parsed.data.a || !parsed.data.b) {
        return errorResponse(request, env, 400, 'VALIDATION_ERROR', 'Provide two request payloads a and b.');
      }

      const result = scoreDuplicatePair(parsed.data.a, parsed.data.b);
      return jsonResponse({ autoDeleteAllowed: false, ...result }, request, env);
    }

    // ── POST /api/v1/volunteers/match (ALG-005) ───────────────────────────────
    if (pathname === '/api/v1/volunteers/match') {
      if (method === 'OPTIONS') return handlePreflight(request, env, 'POST, OPTIONS');
      if (method !== 'POST') return methodNotAllowed(request, env, 'POST, OPTIONS');
      if (production) {
        return errorResponse(request, env, 503, 'OPERATIONS_DISABLED', 'Volunteer assignments are unavailable.');
      }

      const rl = await checkRateLimit({
        request,
        bucket: 'vol',
        maxRequests: 60,
        windowMs: 60_000,
        binding: env.RATE_LIMITER,
      });
      if (!rl.allowed) {
        return errorResponse(request, env, 429, 'RATE_LIMIT_EXCEEDED', 'Too many volunteer match requests.', {
          'Retry-After': String(rl.retryAfterSec),
        });
      }

      const body = await readJsonBodyBounded(request, maxBodyBytes);
      if (!body.ok) return errorResponse(request, env, body.status, body.code, body.message);

      const parsed = volunteerMatchSchema.safeParse(body.data);
      if (!parsed.success || !parsed.data.profile || !parsed.data.task) {
        return errorResponse(request, env, 400, 'VALIDATION_ERROR', 'Invalid volunteer match payload.');
      }

      const evaluation = evaluateVolunteerEligibility(
        parsed.data.profile,
        parsed.data.task,
        parsed.data.existingAssignments,
        parsed.data.actorMode
      );
      return jsonResponse(evaluation, request, env);
    }

    // ── GET /api/v1/benchmark (Reproducible 3-Scenario Benchmark) ─────────────
    if (typeof RELIEFGRID_EXERCISE_APIS === 'undefined' && !production && pathname === '/api/v1/benchmark') {
      if (method === 'OPTIONS') return handlePreflight(request, env, 'GET, OPTIONS');
      if (method !== 'GET') return methodNotAllowed(request, env, 'GET, OPTIONS');

      const rl = await checkRateLimit({
        request,
        bucket: 'bench',
        maxRequests: 20,
        windowMs: 60_000,
        binding: env.RATE_LIMITER,
      });
      if (!rl.allowed) {
        return errorResponse(request, env, 429, 'RATE_LIMIT_EXCEEDED', 'Too many benchmark requests.', {
          'Retry-After': String(rl.retryAfterSec),
        });
      }

      const started = performance.now();
      const scenarios = runAlgorithmicBenchmark();
      const totalElapsedMs = Number((performance.now() - started).toFixed(2));
      return jsonResponse(
        {
          isSimulation: true,
          disclaimer:
            'All benchmark metrics reflect synthetic deterministic simulations, never real disaster outcomes.',
          totalElapsedMs,
          generatedAt: new Date().toISOString(),
          scenarios,
        },
        request,
        env,
        { cacheControl: 'no-store, private' }
      );
    }

    // ── POST /api/v1/interop/export (CSV / JSON / GeoJSON / OCHA 3W-4W) ───────
    if (typeof RELIEFGRID_EXERCISE_APIS === 'undefined' && !production && pathname === '/api/v1/interop/export') {
      if (method === 'OPTIONS') return handlePreflight(request, env, 'POST, OPTIONS');
      if (method !== 'POST') return methodNotAllowed(request, env, 'POST, OPTIONS');

      const rl = await checkRateLimit({
        request,
        bucket: 'export',
        maxRequests: 20,
        windowMs: 60_000,
        binding: env.RATE_LIMITER,
      });
      if (!rl.allowed) {
        return errorResponse(request, env, 429, 'RATE_LIMIT_EXCEEDED', 'Too many export requests.', {
          'Retry-After': String(rl.retryAfterSec),
        });
      }

      const body = await readJsonBodyBounded(request, maxBodyBytes);
      if (!body.ok) return errorResponse(request, env, body.status, body.code, body.message);

      const parsed = exportSchema.safeParse(body.data);
      if (!parsed.success) {
        return errorResponse(request, env, 400, 'VALIDATION_ERROR', 'Invalid export format.');
      }

      const sim = buildSimulationDataset();
      const { format, includeRestricted } = parsed.data;

      if (format === 'requirements_csv') {
        const headers = new Headers({
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': 'attachment; filename="reliefgrid-requirements.csv"',
        });
        applySecurityHeaders(headers, request, env, { cacheControl: 'no-store, private' });
        return new Response(exportRequirementsCsv(sim.requirements, sim.zones, sim.incident!), {
          status: 200,
          headers,
        });
      }

      if (format === 'ocha_3w4w_csv') {
        const headers = new Headers({
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': 'attachment; filename="reliefgrid-ocha-3w4w.csv"',
        });
        applySecurityHeaders(headers, request, env, { cacheControl: 'no-store, private' });
        return new Response(
          exportOcha3w4wCsv({
            incident: sim.incident!,
            organizations: sim.organizations,
            zones: sim.zones,
            distributions: sim.distributions,
            consignments: sim.consignments,
          }),
          { status: 200, headers }
        );
      }

      if (format === 'geojson') {
        return jsonResponse(
          exportPublicGeoJson({
            incident: sim.incident!,
            zones: sim.zones,
            centers: sim.centers,
            requirements: sim.requirements,
            includeRestricted,
          }),
          request,
          env
        );
      }

      return jsonResponse(
        {
          isSimulation: true,
          incident: sim.incident,
          zones: sim.zones,
          requirements: sim.requirements,
          exportedAt: new Date().toISOString(),
        },
        request,
        env
      );
    }

    // ── POST /api/v1/ai/assist — Optional AI adapter (disabled by default) ────
    if (pathname === '/api/v1/ai/assist') {
      if (method === 'OPTIONS') return handlePreflight(request, env, 'POST, OPTIONS');
      if (method !== 'POST') return methodNotAllowed(request, env, 'POST, OPTIONS');

      const rl = await checkRateLimit({
        request,
        bucket: 'ai',
        maxRequests: 15,
        windowMs: 60_000,
        binding: env.RATE_LIMITER,
      });
      if (!rl.allowed) {
        return errorResponse(request, env, 429, 'RATE_LIMIT_EXCEEDED', 'Too many AI assist requests.', {
          'Retry-After': String(rl.retryAfterSec),
        });
      }

      const body = await readJsonBodyBounded(request, Math.min(maxBodyBytes, 32_768));
      if (!body.ok) return errorResponse(request, env, body.status, body.code, body.message);

      const aiProvider = (env.AI_PROVIDER ?? 'none').trim().toLowerCase();
      const hasKey = Boolean(
        aiProvider === 'gemini' &&
          env.GEMINI_API_KEY &&
          env.GEMINI_API_KEY.trim().length > 0 &&
          env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
      );
      const record = body.data && typeof body.data === 'object' ? (body.data as Record<string, unknown>) : {};
      const flagEnabled = record.optionalAiEnabled === true;

      if (!hasKey || !flagEnabled) {
        return errorResponse(
          request,
          env,
          503,
          'AI_DISABLED_BY_POLICY',
          'Optional AI assistance is disabled by default. Core ReliefGrid allocation, duplicate scoring, and translation workflows run deterministically without any AI API key.'
        );
      }

      const sanitizedText = redactPii(String(record.text ?? '').slice(0, 1000));
      return jsonResponse(
        {
          untrusted: true,
          requiresHumanConfirmation: true,
          provider: 'noop_advisory_guard',
          piiRedactedPreview: sanitizedText,
          note: 'AI output is strictly advisory and can never declare disasters, assign priorities, or authorize dispatches.',
        },
        request,
        env
      );
    }

    // ── POST /api/v1/maintenance/cron (Idempotent, CRON_SECRET-protected) ─────
    if (pathname === '/api/v1/maintenance/cron') {
      if (method === 'OPTIONS') return handlePreflight(request, env, 'POST, OPTIONS');
      if (method !== 'POST') return methodNotAllowed(request, env, 'POST, OPTIONS');

      const expected = env.CRON_SECRET?.trim() ?? '';
      if (!expected) {
        return errorResponse(
          request,
          env,
          503,
          'CRON_NOT_CONFIGURED',
          'Scheduled maintenance webhook is disabled until CRON_SECRET is set.'
        );
      }
      const presented = extractBearerToken(request) ?? '';
      const matched = presented.length > 0 && (await timingSafeEqual(presented, expected));
      if (!matched) {
        return errorResponse(request, env, 401, 'UNAUTHORIZED', 'Invalid maintenance bearer token.');
      }

      return jsonResponse(
        {
          ok: true,
          idempotent: true,
          mode: 'dormant_dry_run',
          message:
            'No live reservation TTL sweeps executed while live operational flags remain dormant. Enable triggers.crons in wrangler.jsonc once authorized.',
          executedAt: new Date().toISOString(),
        },
        request,
        env
      );
    }

    // ── Unknown API route (MUST return JSON 404, NEVER SPA index.html) ────────
    return errorResponse(
      request,
      env,
      404,
      'NOT_FOUND',
      'Requested ReliefGrid API endpoint does not exist.'
    );
  } catch {
    // Never leak stack traces, internal filenames, or env bindings in public responses
    return errorResponse(
      request,
      env,
      500,
      'INTERNAL_ERROR',
      'An unexpected server error occurred while processing the request.'
    );
  }
}
