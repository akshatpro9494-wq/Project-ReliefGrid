import test from 'node:test';
import assert from 'node:assert/strict';
import workerEntry from '../../src/worker/index';
import { handleApiRequest } from '../../src/worker/api';
import {
  bytesToBase64Url,
  clearJwksCache,
  verifyFirebaseIdToken,
  type JsonWebKeyWithKid,
} from '../../src/worker/firebaseAuth';
import {
  buildDatabaseRoot,
  FirestoreRestClient,
  fromFirestoreValue,
  toFirestoreValue,
} from '../../src/worker/firestoreRest';
import { clearIsolateRateLimits } from '../../src/worker/security';
import { buildSimulationDataset } from '../../src/domain/simulation';
import type { ReliefGridWorkerEnv } from '../../src/worker/types';

const BASE_ENV: ReliefGridWorkerEnv = {
  RUNTIME_NAME: 'cloudflare-workers',
  APP_ENV: 'test',
  AI_PROVIDER: 'none',
  FIREBASE_PROJECT_ID: 'nimble-groove-w5v9p',
  FIRESTORE_DATABASE_ID: 'ai-studio-ee8b156c-8810-4081-ab26-3116296b2532',
  FIREBASE_AUTH_DOMAIN: 'nimble-groove-w5v9p.firebaseapp.com',
  FIREBASE_STORAGE_BUCKET: 'nimble-groove-w5v9p.firebasestorage.app',
  FIREBASE_APP_ID: '1:125857110323:web:07ca518ea921a147f34646',
  MAX_SOLVER_ITEMS: '120',
  MAX_REQUEST_BODY_BYTES: '1048576',
  ALLOWED_ORIGINS: '',
  CRON_SECRET: 'test-cron-secret-value-1234',
  ASSETS: {
    async fetch(input) {
      const req = input instanceof Request ? input : new Request(input);
      return new Response('<!doctype html><html><body>SPA SHELL</body></html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      });
    },
  },
};

const DUMMY_CTX = { waitUntil: () => undefined };

async function generateTestRsaKey(kid: string) {
  const pair = await crypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['sign', 'verify']
  );
  const pubJwk = (await crypto.subtle.exportKey('jwk', pair.publicKey)) as JsonWebKeyWithKid;
  pubJwk.kid = kid;
  pubJwk.alg = 'RS256';
  pubJwk.use = 'sig';
  return { privateKey: pair.privateKey, pubJwk };
}

async function signJwt(
  header: Record<string, unknown>,
  payload: Record<string, unknown>,
  privateKey: CryptoKey
): Promise<string> {
  const enc = new TextEncoder();
  const h = bytesToBase64Url(enc.encode(JSON.stringify(header)));
  const p = bytesToBase64Url(enc.encode(JSON.stringify(payload)));
  const sig = await crypto.subtle.sign(
    { name: 'RSASSA-PKCS1-v1_5' },
    privateKey,
    enc.encode(`${h}.${p}`)
  );
  return `${h}.${p}.${bytesToBase64Url(new Uint8Array(sig))}`;
}

test('GET /api/health reports honest readiness without leaking secrets and disables public caching', async () => {
  clearIsolateRateLimits();
  const req = new Request('https://reliefgrid.example/api/health');
  const res = await workerEntry.fetch(req, { ...BASE_ENV, GEMINI_API_KEY: 'secret-never-leak' }, DUMMY_CTX);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store, private');
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');

  const rawText = await res.text();
  assert.equal(rawText.includes('secret-never-leak'), false);
  assert.equal(rawText.includes('test-cron-secret-value-1234'), false);
  const data = JSON.parse(rawText);
  assert.equal(data.worker.available, true);
  assert.equal(data.worker.runtime, 'cloudflare-workers');
  assert.equal(data.config.firebaseClientConfigured, true);
  assert.equal(data.config.tokenVerifierMode, 'webcrypto_rs256_jwks');
  assert.equal(data.liveVerification.firestorePersistenceVerified, false);
  assert.equal(data.operationalFlags.citizenRequests, false);
});

test('Unknown /api/* route returns 404 JSON and NEVER SPA HTML; deep link returns SPA HTML', async () => {
  clearIsolateRateLimits();
  const apiRes = await workerEntry.fetch(
    new Request('https://reliefgrid.example/api/v1/does-not-exist'),
    BASE_ENV,
    DUMMY_CTX
  );
  assert.equal(apiRes.status, 404);
  assert.match(apiRes.headers.get('content-type') ?? '', /application\/json/);
  const errJson = await apiRes.json();
  assert.equal(errJson.error.code, 'NOT_FOUND');

  const spaRes = await workerEntry.fetch(
    new Request('https://reliefgrid.example/citizen/track'),
    BASE_ENV,
    DUMMY_CTX
  );
  assert.equal(spaRes.status, 200);
  assert.match(spaRes.headers.get('content-type') ?? '', /text\/html/);
});

test('Unsupported HTTP method returns 405 JSON with Allow header', async () => {
  clearIsolateRateLimits();
  const res = await workerEntry.fetch(
    new Request('https://reliefgrid.example/api/health', { method: 'DELETE' }),
    BASE_ENV,
    DUMMY_CTX
  );
  assert.equal(res.status, 405);
  assert.equal(res.headers.get('allow'), 'GET, OPTIONS');
  const body = await res.json();
  assert.equal(body.error.code, 'METHOD_NOT_ALLOWED');
});

test('Oversized request body is rejected with 413 PAYLOAD_TOO_LARGE', async () => {
  clearIsolateRateLimits();
  const tinyEnv = { ...BASE_ENV, MAX_REQUEST_BODY_BYTES: '1024' };
  const bigBody = JSON.stringify({ pad: 'x'.repeat(2500) });
  const res = await workerEntry.fetch(
    new Request('https://reliefgrid.example/api/v1/duplicates/score', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: bigBody,
    }),
    tinyEnv,
    DUMMY_CTX
  );
  assert.equal(res.status, 413);
  const body = await res.json();
  assert.equal(body.error.code, 'PAYLOAD_TOO_LARGE');
});

test('CORS does not emit wildcard * on untrusted origins and allows explicit same-origin', async () => {
  clearIsolateRateLimits();
  const untrusted = await workerEntry.fetch(
    new Request('https://reliefgrid.example/api/v1/auth/verify', {
      headers: { Origin: 'https://evil.example' },
    }),
    BASE_ENV,
    DUMMY_CTX
  );
  assert.equal(untrusted.headers.get('access-control-allow-origin'), null);

  const sameOrigin = await workerEntry.fetch(
    new Request('https://reliefgrid.example/api/v1/public/catalog', {
      headers: { Origin: 'https://reliefgrid.example' },
    }),
    BASE_ENV,
    DUMMY_CTX
  );
  assert.equal(sameOrigin.headers.get('access-control-allow-origin'), 'https://reliefgrid.example');
});

test('Web Crypto RS256 Firebase ID Token verifier accepts valid token and rejects forged/expired/wrong-aud/alg-none', async () => {
  clearJwksCache();
  const nowSec = 1_800_000_000;
  const { privateKey, pubJwk } = await generateTestRsaKey('kid-primary-2026');
  const jwksOverride = { keys: [pubJwk] };
  const projectId = 'nimble-groove-w5v9p';

  const validToken = await signJwt(
    { alg: 'RS256', kid: 'kid-primary-2026', typ: 'JWT' },
    {
      aud: projectId,
      iss: `https://securetoken.google.com/${projectId}`,
      sub: 'uid_coord_verified_1',
      email: 'akshatsingore@gmail.com',
      email_verified: true,
      iat: nowSec - 30,
      auth_time: nowSec - 30,
      exp: nowSec + 3600,
      firebase: { sign_in_provider: 'google.com' },
    },
    privateKey
  );

  const okRes = await verifyFirebaseIdToken(validToken, { projectId, nowSec, jwksOverride });
  assert.equal(okRes.ok, true);
  if (okRes.ok) {
    assert.equal(okRes.claims.uid, 'uid_coord_verified_1');
    assert.equal(okRes.claims.emailVerified, true);
    assert.equal(okRes.claims.signInProvider, 'google.com');
  }

  // Verify via /api/v1/auth/verify route
  const routeOk = await handleApiRequest(
    new Request('https://reliefgrid.example/api/v1/auth/verify', {
      headers: { Authorization: `Bearer ${validToken}` },
    }),
    BASE_ENV,
    DUMMY_CTX,
    { jwksOverride, nowSec }
  );
  assert.equal(routeOk.status, 200);
  const routeJson = await routeOk.json();
  assert.equal(routeJson.authenticated, true);
  assert.equal(routeJson.user.uid, 'uid_coord_verified_1');

  // Tampered payload
  const [h, p, s] = validToken.split('.');
  const tamperedPayload = bytesToBase64Url(
    new TextEncoder().encode(
      JSON.stringify({
        aud: projectId,
        iss: `https://securetoken.google.com/${projectId}`,
        sub: 'uid_attacker',
        iat: nowSec - 30,
        auth_time: nowSec - 30,
        exp: nowSec + 3600,
      })
    )
  );
  const tamperedRes = await verifyFirebaseIdToken(`${h}.${tamperedPayload}.${s}`, {
    projectId,
    nowSec,
    jwksOverride,
  });
  assert.equal(tamperedRes.ok, false);
  if (!tamperedRes.ok) assert.equal(tamperedRes.code, 'AUTH_INVALID_SIGNATURE');
  void p;

  // Expired token
  const expiredToken = await signJwt(
    { alg: 'RS256', kid: 'kid-primary-2026' },
    {
      aud: projectId,
      iss: `https://securetoken.google.com/${projectId}`,
      sub: 'uid_1',
      iat: nowSec - 7200,
      exp: nowSec - 300,
    },
    privateKey
  );
  const expRes = await verifyFirebaseIdToken(expiredToken, { projectId, nowSec, jwksOverride });
  assert.equal(expRes.ok, false);
  if (!expRes.ok) assert.equal(expRes.code, 'AUTH_TOKEN_EXPIRED');

  // Wrong audience
  const wrongAud = await signJwt(
    { alg: 'RS256', kid: 'kid-primary-2026' },
    {
      aud: 'other-firebase-project',
      iss: `https://securetoken.google.com/${projectId}`,
      sub: 'uid_1',
      iat: nowSec - 10,
      exp: nowSec + 3600,
    },
    privateKey
  );
  const audRes = await verifyFirebaseIdToken(wrongAud, { projectId, nowSec, jwksOverride });
  assert.equal(audRes.ok, false);
  if (!audRes.ok) assert.equal(audRes.code, 'AUTH_INVALID_AUDIENCE');

  // alg: none rejection
  const algNone = `${bytesToBase64Url(new TextEncoder().encode(JSON.stringify({ alg: 'none', kid: 'kid-primary-2026' })))}.${tamperedPayload}.sig`;
  const noneRes = await verifyFirebaseIdToken(algNone, { projectId, nowSec, jwksOverride });
  assert.equal(noneRes.ok, false);
  if (!noneRes.ok) assert.equal(noneRes.code, 'AUTH_UNSUPPORTED_ALG');

  // Missing bearer header -> 401
  const missingRes = await workerEntry.fetch(
    new Request('https://reliefgrid.example/api/v1/auth/verify'),
    BASE_ENV,
    DUMMY_CTX
  );
  assert.equal(missingRes.status, 401);
});

test('POST /api/v1/allocations/simulate-concurrency enforces 300 + 500 vs 500 cap inside Worker handler', async () => {
  clearIsolateRateLimits();
  const res = await workerEntry.fetch(
    new Request('https://reliefgrid.example/api/v1/allocations/simulate-concurrency', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requirementQty: 500,
        offers: [
          { orgLabel: 'Org A', batchAvail: 600, requestedQty: 300, idempotencyKey: 'w_a_1' },
          { orgLabel: 'Org B', batchAvail: 500, requestedQty: 500, idempotencyKey: 'w_b_1' },
        ],
      }),
    }),
    BASE_ENV,
    DUMMY_CTX
  );
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.finalCommittedC, 500);
  assert.equal(data.finalUnmetU, 0);
  assert.equal(data.overAllocatedDetected, false);
  assert.equal(data.negativeInventoryDetected, false);
  const orgB = data.batchBalances.find((b: { orgLabel: string }) => b.orgLabel === 'Org B');
  assert.equal(orgB.availableQty, 300);
});

test('POST /api/v1/allocations/recommend runs ALG-003 & ALG-004 and enforces bounded workload limit', async () => {
  clearIsolateRateLimits();
  const sim = buildSimulationDataset();
  const res = await workerEntry.fetch(
    new Request('https://reliefgrid.example/api/v1/allocations/recommend', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'baseline_heuristic',
        requirements: sim.requirements,
        batches: sim.batches,
        pledges: sim.pledges,
        zones: sim.zones,
        warehouses: sim.warehouses,
      }),
    }),
    BASE_ENV,
    DUMMY_CTX
  );
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.advisoryOnly, true);
  assert.equal(data.requiresCoordinatorApproval, true);
  assert.ok(data.result.proposals.length > 0);
  assert.equal(typeof data.runtimeMetrics.elapsedMs, 'number');

  // Workload ceiling protection
  const capped = await workerEntry.fetch(
    new Request('https://reliefgrid.example/api/v1/allocations/recommend', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'min_cost_equity',
        requirements: sim.requirements,
        batches: sim.batches,
        pledges: sim.pledges,
        zones: sim.zones,
        warehouses: sim.warehouses,
      }),
    }),
    { ...BASE_ENV, MAX_SOLVER_ITEMS: '10' },
    DUMMY_CTX
  );
  assert.equal(capped.status, 413);
});

test('POST /api/v1/ai/assist returns 503 AI_DISABLED_BY_POLICY by default', async () => {
  clearIsolateRateLimits();
  const res = await workerEntry.fetch(
    new Request('https://reliefgrid.example/api/v1/ai/assist', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'Need water', optionalAiEnabled: true }),
    }),
    BASE_ENV,
    DUMMY_CTX
  );
  assert.equal(res.status, 503);
  const body = await res.json();
  assert.equal(body.error.code, 'AI_DISABLED_BY_POLICY');
});

test('POST /api/v1/maintenance/cron requires constant-time verified CRON_SECRET', async () => {
  clearIsolateRateLimits();
  const bad = await workerEntry.fetch(
    new Request('https://reliefgrid.example/api/v1/maintenance/cron', {
      method: 'POST',
      headers: { Authorization: 'Bearer wrong-token' },
    }),
    BASE_ENV,
    DUMMY_CTX
  );
  assert.equal(bad.status, 401);

  const ok = await workerEntry.fetch(
    new Request('https://reliefgrid.example/api/v1/maintenance/cron', {
      method: 'POST',
      headers: { Authorization: 'Bearer test-cron-secret-value-1234' },
    }),
    BASE_ENV,
    DUMMY_CTX
  );
  assert.equal(ok.status, 200);
  const json = await ok.json();
  assert.equal(json.idempotent, true);
});

test('FirestoreRestClient targets exact dedicated named database and round-trips typed values', async () => {
  const root = buildDatabaseRoot(
    'nimble-groove-w5v9p',
    'ai-studio-ee8b156c-8810-4081-ab26-3116296b2532'
  );
  assert.equal(
    root,
    'projects/nimble-groove-w5v9p/databases/ai-studio-ee8b156c-8810-4081-ab26-3116296b2532'
  );

  let capturedUrl = '';
  const mockFetch: typeof fetch = async (input) => {
    capturedUrl = String(input);
    return new Response('{}', { status: 403 });
  };
  const client = new FirestoreRestClient({
    projectId: 'nimble-groove-w5v9p',
    databaseId: 'ai-studio-ee8b156c-8810-4081-ab26-3116296b2532',
    fetchFn: mockFetch,
  });
  const probe = await client.checkReachability();
  assert.equal(probe.reachable, true);
  assert.equal(probe.rulesResponding, true);
  assert.ok(capturedUrl.includes('ai-studio-ee8b156c-8810-4081-ab26-3116296b2532'));

  const encoded = toFirestoreValue({ qty: 500, ratio: 0.75, active: true, tags: ['water'] });
  assert.deepEqual(fromFirestoreValue(encoded), { qty: 500, ratio: 0.75, active: true, tags: ['water'] });
});

test('the production Firestore probe invokes the runtime fetch without a client receiver', async (t) => {
  t.mock.method(globalThis, 'fetch', async function (this: unknown, input: RequestInfo | URL) {
    assert.ok(this === undefined || this === globalThis);
    assert.match(String(input), /firestore\.googleapis\.com/);
    return new Response('{}', { status: 404 });
  });
  const env = { ...BASE_ENV, APP_ENV: 'production', RELIEFGRID_FIREBASE_ENABLED: 'true' };
  const response = await handleApiRequest(new Request('https://reliefgrid.example/api/health?verify=1'), env);
  const body = await response.json();
  assert.equal(body.liveVerification.firestoreRestProbe.reachable, true);
  assert.equal(body.liveVerification.firestoreRestProbe.rulesResponding, true);
});

test('Rate limiter triggers 429 with Retry-After header when burst exceeded', async () => {
  clearIsolateRateLimits();
  let got429 = false;
  for (let i = 0; i < 18; i++) {
    const res = await workerEntry.fetch(
      new Request('https://reliefgrid.example/api/v1/ai/assist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '203.0.113.9' },
        body: JSON.stringify({}),
      }),
      BASE_ENV,
      DUMMY_CTX
    );
    if (res.status === 429) {
      got429 = true;
      assert.ok(Number(res.headers.get('retry-after')) >= 1);
      break;
    }
  }
  assert.equal(got429, true);
});

test('production excludes simulation routes while preserving the JSON API boundary', async () => {
  const productionEnv = { ...BASE_ENV, APP_ENV: 'production' };
  for (const [path, method] of [['/api/v1/benchmark', 'GET'], ['/api/v1/allocations/simulate-concurrency', 'POST'], ['/api/v1/interop/export', 'POST']]) {
    const response = await handleApiRequest(new Request('https://reliefgrid.example' + path, { method }), productionEnv);
    assert.equal(response.status, 404);
    assert.match(response.headers.get('content-type') ?? '', /application\/json/);
    assert.equal((await response.json() as { error: { code: string } }).error.code, 'NOT_FOUND');
  }
});

test('informational production disables Firebase and allocation endpoints even when Firebase identifiers exist', async () => {
  const env = { ...BASE_ENV, APP_ENV: 'production' };
  const fetchFn: typeof fetch = async () => { assert.fail('Informational release used an upstream service'); };
  const health = await handleApiRequest(new Request('https://reliefgrid.example/api/health?verify=1'), env, undefined, { fetchFn });
  const body = await health.json();
  assert.equal(body.config.firebaseClientConfigured, true);
  assert.equal(body.config.firebaseAccessEnabled, false);
  assert.equal(body.liveVerification.firestoreRestProbe.checked, false);
  const verify = await handleApiRequest(new Request('https://reliefgrid.example/api/v1/auth/verify', {
    headers: { Authorization: 'Bearer token' },
  }), env, undefined, { fetchFn });
  assert.equal(verify.status, 503);
  const allocation = await handleApiRequest(new Request('https://reliefgrid.example/api/v1/allocations/recommend', {
    method: 'POST',
  }), env);
  assert.equal(allocation.status, 503);
});
