# ReliefGrid — P1.5 Cloudflare Migration & Runtime Compatibility Report

**Generated:** December 5, 2026  
**Target Platform:** Cloudflare Workers with Static Assets (`wrangler.jsonc`, Wrangler `4.171.0`)  
**Previous Target Removed:** Vercel (`/vercel.json` deleted; zero `@vercel/*` packages)  
**Backend Preserved:** Firebase Authentication, Cloud Firestore (`nimble-groove-w5v9p` / `ai-studio-ee8b156c-8810-4081-ab26-3116296b2532`), Firebase Storage rules  
**Live Production Deploy:** Intentionally **NOT executed** (per P1.5 boundary)

---

## 1. Executive Status Matrix

| Area | Verdict | Evidence / Notes |
|---|---|---|
| Git Repository / Starting & Final Commit SHA / PR | **EXTERNALLY BLOCKED** | Workspace container has no `.git` directory (`git status`: `fatal: not a git repository`), no remote origin, and no GitHub credentials. No SHAs or PR URLs invented. |
| Vercel Configuration Removal | **PASS** | `/vercel.json` deleted. Audit confirms zero `@vercel/*` packages or Vercel runtime handlers in `package.json` or `src/`. |
| Cloudflare Workers Static Assets Config (`wrangler.jsonc`) | **PASS** | `compatibility_date: "2026-12-01"`, pure Web Standard runtime (zero `nodejs_compat`), `run_worker_first: ["/api/*"]`, `not_found_handling: "single-page-application"`, `env.staging` declared. |
| Shared Pure Web Fetch API (`src/worker/*`) | **PASS** | Single source of truth used by both Cloudflare Workers (`src/worker/index.ts`) and thin local Express 4 dev adapter (`server.ts`, port 3000). |
| Firebase Auth Verification (Web Crypto RS256 JWKS) | **PASS** | Genuine RS256 signature verification against Google JWKS with `Cache-Control` TTL caching, unknown-`kid` refresh, `aud`/`iss`/`sub`/`exp`/`iat`/`auth_time` checks. Verified with 2048-bit RSA test keypair (`tests/worker/worker.test.ts`). |
| Cloud Firestore REST v1 Adapter | **PASS** | Pure Web Fetch + PKCS#8 service-account OAuth2 token minter targeting exact named DB `ai-studio-ee8b156c-8810-4081-ab26-3116296b2532`. Live probe `GET /api/health?verify=1` confirmed `reachable: true, rulesResponding: true`. |
| Server-Side Authenticated Firestore Writes (`FIREBASE_SERVICE_ACCOUNT_JSON`) | **NOT TESTED** | Intentionally unconfigured in workspace (no private service account key provided). Adapter code and path builders unit-tested; live authenticated write check pending owner secret provisioning. |
| Firebase Storage Live Bucket Upload | **PARTIAL / EXTERNALLY BLOCKED** | Client `<canvas>` EXIF GPS stripping implemented; `storage.rules` written. Live Storage bucket provisioning/upload requires owner Firebase console verification (note Blaze plan requirements where applicable). |
| Optimization Engines (`ALG-001..006`) on `workerd` | **PARTIAL (CPU CAVEAT)** | Deterministic outputs verified in `workerd`. `ALG-003` runs in `0–2 ms` (fits Free Plan `10 ms` CPU). `ALG-004` cold `SIM-BENCH-01` measured `15 ms` and full 3-scenario `/api/v1/benchmark` measured `33 ms` (exceeds Free `10 ms` limit; see Section 5). |
| Security Headers, CORS, Body Caps, Rate Limiting | **PASS** | `public/_headers` + Worker security headers (`no-store, private`, non-wildcard CORS, `1 MiB` pre-parse `413`, constant-time `CRON_SECRET`). Global edge rate limiting requires optional `RATE_LIMITER` binding in Cloudflare account. |
| PWA / Offline IndexedDB / Service Worker | **PASS** | `public/sw.js` (`v2`) excludes `/api/v1/auth/` and `/api/v1/maintenance/`; served with `Cache-Control: no-cache, no-store, must-revalidate` and `Service-Worker-Allowed: /`. |
| Wrangler Dry-Run & Bundle Size | **PASS** | `948.90 KiB` uncompressed / `160.93 KiB` gzipped (`16` static assets in `./dist`). Zero warnings with `--env=""`. |
| Local `workerd` Runtime Verification (`wrangler dev --local`) | **PASS** | All 11 runtime checks passed on port 8787 (health, catalog, 401 auth, 404 JSON, 405 method, 503 AI, 300+500 concurrency, benchmark, deep links `/citizen` & `/admin/allocations`, `/sw.js` headers). |
| Headless Chromium UI Verification (`playwright-cli`) | **PASS** | Desktop (`1440×900`) & mobile (`390×844`) verified with zero console errors/warnings, bilingual EN/HI switch, SPA deep-link reload, hazardous volunteer block, live solver run, zero horizontal overflow. |
| Dependency Audit (`bun audit --audit-level=high`) | **PARTIAL (ADVISORY)** | `1 high` transitive finding in `@grpc/grpc-js@1.9.16` via `firebase > @firebase/firestore-compat > @firebase/firestore` (`GHSA-m9gg-hp2v-232j`). Node-only transport — **not** bundled into the browser app or Cloudflare Worker (pure Web Fetch REST). |
| Cloudflare Production Deployment | **EXTERNALLY BLOCKED** | Intentionally withheld per P1.5 rules; requires owner `wrangler login` / GitHub connection and authorization. |

---

## 2. Architecture Diff: Before vs. After

- **Before (Vercel plan):** Root `vercel.json` assuming Node/Vercel serverless functions alongside Express `server.ts`.
- **After (Cloudflare Workers with Static Assets):**
  - `src/worker/index.ts` — Worker `fetch` + dormant idempotent `scheduled` handler.
  - `src/worker/api.ts` — Pure Web Standard `Request -> Response` API router (11 routes).
  - `src/worker/firebaseAuth.ts` — Web Crypto `RS256` Firebase ID Token JWKS verifier + optional Identity Toolkit revocation lookup.
  - `src/worker/firestoreRest.ts` — Pure Web Fetch Firestore REST v1 client targeting `projects/nimble-groove-w5v9p/databases/ai-studio-ee8b156c-8810-4081-ab26-3116296b2532` (transactions with `currentDocument` preconditions and `REQUEST_TIME` server timestamps).
  - `src/worker/security.ts` — Request IDs, `cf-connecting-ip`, non-wildcard allowlisted CORS, security headers, SHA-256 constant-time secret comparison, PII log redaction, bounded `1 MiB` JSON body reader, hybrid rate limiter.
  - `server.ts` — Thin local Express 4 adapter (port 3000) forwarding all `/api` and `/api/*` requests directly into `handleApiRequest` so AI Studio preview and Cloudflare Workers execute identical route logic.
  - `firebase-admin` / Node gRPC SDKs are **never** imported in Worker code.

---

## 3. Automated Test, Build & Dry-Run Results

| Check | Command | Outcome | Key Metrics |
|---|---|---|---|
| TypeScript | `npm run lint` (`tsc --noEmit`) | **PASS** | 0 errors |
| Firestore Rules ESLint | `npm run lint:rules` | **PASS** | 0 errors, 0 warnings |
| Pure Domain Unit Tests | `npm run test:unit` | **PASS** | **14 / 14** passed (`623 ms`) |
| Worker Fetch API & JWT Tests | `npm run test:worker` | **PASS** | **12 / 12** passed (`797 ms`) |
| Production Vite Build | `npm run build` | **PASS** | `16` files in `dist/` (`index-*.js` ~2.8M, `maplibre-gl-*.js` ~1.3M lazy chunk, `index-*.css` ~113K) |
| Frontend Secret Scan | CI regex over `dist/` (excl. `aistudio/`) | **PASS** | `SECRET_SCAN_CLEAN` (zero server secrets) |
| Wrangler Dry Run | `npx wrangler deploy --dry-run --env="" --outdir .wrangler/dry-run` | **PASS** | **`948.90 KiB`** uncompressed / **`160.93 KiB`** gzipped; 0 warnings |

---

## 4. Local `workerd` (`wrangler dev --local`) Verification

1. `GET /api/health` → `200 OK`, `runtime: "cloudflare-workers"`, `staticAssetsBound: true`, `Cache-Control: no-store, private`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(self), geolocation=(self), microphone=()`.
2. `GET /api/health?verify=1` → `200 OK`, `firestoreRestProbe: { checked: true, reachable: true, rulesResponding: true, detail: "Firestore REST API reachable (document uninitialized; safe defaults apply)." }`.
3. `GET /api/v1/public/catalog` → `200 OK` (`5,984` bytes).
4. `GET /api/v1/auth/verify` (no token) → `401 AUTH_REQUIRED` JSON.
5. `GET /api/v1/nonexistent` → `404 NOT_FOUND` (`application/json; charset=utf-8`, never SPA HTML).
6. `DELETE /api/health` → `405 METHOD_NOT_ALLOWED` JSON.
7. `POST /api/v1/ai/assist` → `503 AI_DISABLED_BY_POLICY` JSON.
8. `POST /api/v1/allocations/simulate-concurrency` (`300 + 500` vs `500` need) → `finalCommittedC: 500`, `finalUnmetU: 0`, `overAllocatedDetected: false`, `negativeInventoryDetected: false` (OrgA `300`, OrgB capped at `200`).
9. `GET /api/v1/benchmark` → `200 OK`, `totalElapsedMs: 33 ms` (detailed table below).
10. `GET /citizen` and `GET /admin/allocations` → `200 OK`, `text/html; charset=utf-8`.
11. `GET /sw.js` → `200 OK`, `Cache-Control: no-cache, no-store, must-revalidate`, `Service-Worker-Allowed: /`.

---

## 5. Optimization CPU Budget Inside `workerd`

| Scenario | Uncoordinated | `ALG-003` Baseline | `ALG-004` Min-Cost Equity |
|---|---|---|---|
| `SIM-BENCH-01` (Baseline Flood) | 3,570 met / 1,700 waste / Gini 0.243 / **1 ms** | 5,270 met / 0 waste / Gini 0.078 / **2 ms** | 5,270 met / 0 waste / Gini 0.109 / **15 ms** |
| `SIM-BENCH-02` (45% Scarcity) | 2,474 met / 135 waste / Gini 0.359 / **0 ms** | 2,609 met / 0 waste / Gini 0.276 / **0 ms** | 2,609 met / 0 waste / Gini 0.311 / **2 ms** |
| `SIM-BENCH-03` (Abundant Parity) | 5,780 met / 0 waste / Gini 0.000 | 5,780 met / 0 waste / Gini 0.000 / **0 ms** | 5,780 met / 0 waste / Gini 0.000 / **5 ms** |

- Safeguards added: `MAX_SOLVER_ITEMS="120"` returns `413` above cap; responses include `runtimeMetrics.elapsedMs` and `runtimeMetrics.withinFreePlanCpuBudget` (`elapsedMs <= 10`).
- **Recommendation:** Free Plan covers static UI + normal API + `ALG-003` + moderate `ALG-004`. Upgrade to **Workers Paid (`$5/mo`)** before running large multi-district `ALG-004` optimizations or server-side benchmarks in production.

---

## 6. Known Limitations & Required Owner Actions

1. **Git / GitHub:** Initialize or push workspace to the owner's Git repository so `.github/workflows/ci.yml` and Cloudflare Git Integration can run.
2. **Cloudflare Secrets & Deployment:** Authenticate via `wrangler login` (or Cloudflare Dashboard), set `ALLOWED_ORIGINS`, and optionally upload `FIREBASE_SERVICE_ACCOUNT_JSON`, `CRON_SECRET`, and `GEMINI_API_KEY`.
3. **Firebase Auth Authorized Domains:** Add the real Cloudflare `*.workers.dev` and custom domain after first deploy.
4. **Global Rate Limiting:** Attach a Cloudflare WAF Rate Limiting rule or `RATE_LIMITER` Worker binding before public traffic (isolate-local fallback is not cross-PoP).
5. **Iframe Header:** `X-Frame-Options: DENY` is intentionally omitted in `public/_headers` so the embedded AI Studio preview remains functional. Add `frame-ancestors 'none'` for standalone production.
6. **Firebase Storage Rules Note:** `storage.rules` defaults to the standard bucket rule reference; verify live bucket provisioning and test an authenticated photo upload before enabling citizen photo attachments in Live mode.
7. **Transitive `@grpc/grpc-js` Advisory:** Upgrade `firebase` SDK when an upstream release bumps `@grpc/grpc-js >= 1.13.6` (no Worker or browser impact today).

---

## 7. P2 (`Crisis Glass`) Handoff Instructions

- P2 may restyle React presentation components (`src/components/*`, `src/portals/*`, `src/index.css`) without modifying:
  - `/wrangler.jsonc`, `/public/_headers`, `/public/sw.js`, `/server.ts`, or `/src/worker/*`
  - `/firestore.rules`, `/storage.rules`, `/firebase-applet-config.json`
  - `/src/domain/*` pure engine exports or `/src/state/ReliefGridContext.tsx` contracts
- Current baseline retains the **Crisis Command** palette (`#101C28`, `#25394A`, `#F4B942`, `#E56860`, `#32B88A`, `#F2F5F7`), non-color-only status indicators (`StatusText`), and persistent amber Simulation banner (`SIM-2026-KAVERI-FLOOD`).
- Re-run `npm run test:all && npm run cf:check` after P2 UI edits to verify Worker bundle size, secret scan, and SPA routing stay green.
