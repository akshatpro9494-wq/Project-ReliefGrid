# ReliefGrid — Cloudflare Workers Deployment Guide

ReliefGrid runs on **Cloudflare Workers with Static Assets** (`wrangler.jsonc`), serving the React 19 + Vite 8 + Tailwind CSS v4 Progressive Web App from `./dist` and the pure Web Standard Fetch API router from `./src/worker/index.ts`.

Firebase Authentication, Cloud Firestore (`nimble-groove-w5v9p` / database `ai-studio-ee8b156c-8810-4081-ab26-3116296b2532`), and Firebase Storage rules remain the backend persistence and identity layer. **Do not** deploy to production or activate live humanitarian operations until the project owner reviews security rules, configures secrets, and authorizes release.

---

## 1. Architecture & Target Mode

- **Target product:** Cloudflare Workers with Static Assets (replaces deprecated Vercel hosting; `vercel.json` removed).
- **Wrangler config:** `/wrangler.jsonc` (`compatibility_date: "2026-12-01"`, zero `nodejs_compat` required).
- **Routing contract:**
  - `run_worker_first: ["/api", "/api/*"]` routes all `/api/*` requests directly to `src/worker/index.ts`. Unknown `/api/*` paths always return `404` JSON (`application/json`), never SPA HTML.
  - `not_found_handling: "single-page-application"` serves `dist/index.html` with HTTP `200` for deep-linked React SPA routes (`/`, `/map`, `/citizen`, `/volunteer`, `/ngo`, `/supplier`, `/admin`).
  - `public/_headers` attaches security headers (`CSP`, `HSTS`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, `COOP: same-origin-allow-popups`) and cache headers (`/sw.js` `no-cache, no-store, must-revalidate`, `/index.html` `no-cache, must-revalidate`, `/assets/*` `immutable`).
  - Standalone delivery uses CSP `frame-ancestors 'none'`.

---

## 2. Local Development & Verification

```bash
# Install dependencies (Node.js 22 recommended)
npm ci

# Run AI Studio / Express thin dev adapter (port 3000) — calls exact same src/worker/api.ts
npm run dev

# Build frontend & run inside genuine Cloudflare workerd local runtime (port 8787)
npm run preview:worker

# Full verification suite (typecheck, security rules lint, unit tests, Worker JWT/API tests, dry run)
npm run lint
npm run lint:rules
npm run test:all
npm run cf:check
npx playwright install chromium
npm run test:browser
npx --yes --package firebase-tools@15.38.1 firebase emulators:exec --only firestore --project demo-reliefgrid 'npm run test:rules'
```

Optional local secrets belong strictly in `.dev.vars` (gitignored; copy from `.dev.vars.example`).

---

## 3. Non-Secret Variables vs. Confidential Secrets

### Public Non-Secret `vars` (already declared in `wrangler.jsonc`)
| Variable | Purpose |
|---|---|
| `APP_ENV` | `"production"` (top-level) or `"staging"` (`env.staging`) |
| `AI_PROVIDER` | `"none"` (safe default; `/api/v1/ai/assist` returns `503 AI_DISABLED_BY_POLICY`) |
| `FIREBASE_PROJECT_ID` | `nimble-groove-w5v9p` |
| `FIRESTORE_DATABASE_ID` | `ai-studio-ee8b156c-8810-4081-ab26-3116296b2532` |
| `FIREBASE_AUTH_DOMAIN` | `nimble-groove-w5v9p.firebaseapp.com` |
| `FIREBASE_STORAGE_BUCKET` | `nimble-groove-w5v9p.firebasestorage.app` |
| `FIREBASE_APP_ID` | `1:125857110323:web:07ca518ea921a147f34646` |
| `MAX_SOLVER_ITEMS` | `"120"` (hard workload guard for Worker CPU safety) |
| `MAX_REQUEST_BODY_BYTES` | `"1048576"` (`1 MiB` strict pre-parse body cap) |
| `ALLOWED_ORIGINS` | Comma-separated exact origins allowed for CORS (empty = same-origin only; never `*`) |

### Confidential Worker Secrets (never commit; never prefix with `VITE_`)
Configure after running `npx wrangler login`:

```bash
# Required ONLY if enabling authenticated server-side Firestore REST writes / token revocation checks
npx wrangler secret put FIREBASE_SERVICE_ACCOUNT_JSON --env=""

# Required ONLY if enabling scheduled/manual maintenance endpoint POST /api/v1/maintenance/cron
npx wrangler secret put CRON_SECRET --env=""

# Required ONLY if owner explicitly activates optional advisory AI (also set AI_PROVIDER=gemini + admin flag)
npx wrangler secret put GEMINI_API_KEY --env=""
```

For staging (`reliefgrid-staging`), replace `--env=""` with `--env staging`.

---

## 4. Cloudflare Dashboard & Git Integration Setup

1. Open **Cloudflare Dashboard → Workers & Pages → Create → Workers → Connect to Git**.
2. Select the repository once pushed to GitHub.
3. Configure:
   - **Worker name:** `reliefgrid` (matches `wrangler.jsonc`)
   - **Production branch:** `main`
   - **Root directory:** `.`
   - **Node.js version:** `22`
   - **Build command:** `npm run build`
   - **Deploy command:** `npx wrangler deploy --env=""` (or `npx wrangler deploy --env staging` for non-production branches)
4. Add confidential secrets under **Worker → Settings → Variables and Secrets** (mark as **Secret**).
5. **Firebase Auth Authorized Domains (mandatory before live sign-in):**
   - Open **Firebase Console → Authentication → Settings → Authorized domains**.
   - Add the exact `*.workers.dev` hostname assigned by Cloudflare after first deploy (do not guess in advance) plus any custom domain (`reliefgrid.<your-domain>`).
6. **Optional Edge Rate Limiting & Scheduled Cron:**
   - Attach a Cloudflare WAF Rate Limiting rule or `RATE_LIMITER` binding (`unsafe.bindings` / `ratelimits`) in `wrangler.jsonc`. Without it, `src/worker/security.ts` uses a bounded per-isolate sliding window (burst protection per PoP isolate, not globally shared).
   - Keep `triggers.crons` commented out until live reservation TTL cleanup is authorized.

---

## 5. Plan Limits & Optimization Budget (Measured in `workerd`)

| Resource | Workers Free Plan | ReliefGrid Measured (`wrangler 4.171.0`) | Status |
|---|---|---|---|
| Static asset requests | Unlimited free | `16` files in `./dist` (largest: `~2.8 MiB` `< 25 MiB`) | Fits Free |
| Worker bundle size | `3 MiB` gzipped (Free) | `160.93 KiB` gzipped / `948.90 KiB` uncompressed | Fits Free |
| Daily Worker API requests | `100,000 req/day` | API-only (`run_worker_first: ["/api", "/api/*"]`) | Fits Free (pilot) |
| External subrequests/req | `50` | `1–3` (JWKS cached by `Cache-Control`, single REST call) | Fits Free |
| CPU time / invocation | `10 ms` (Free) / up to `30s+` (Paid `$5/mo`) | `ALG-003`: **0–2 ms**; `ALG-004` cold `SIM-BENCH-01`: **15 ms**; combined `/api/v1/benchmark`: **33 ms** | **Caveat** — see below |

> **Important CPU caveat:** Normal API routes, health checks, JWT verification, concurrency simulation, and `ALG-003` baseline allocations run well within the **10 ms** Free Plan CPU limit (`0–2 ms` in local `workerd`). Large `ALG-004` convex-equity runs (`> ~60` items) or the 3-scenario `/api/v1/benchmark` (`33 ms`) can exceed `10 ms` on Free Plan. Use **Workers Paid (`$5/mo`)** for heavy server-side `ALG-004` district runs, or keep interactive `ALG-004` runs bounded via `MAX_SOLVER_ITEMS` / client-side execution.

---

## 6. Post-Deploy Verification, Logs & Rollback

Replace `<DEPLOYED_URL>` with the actual hostname issued by Cloudflare:

```bash
# 1. Worker health + live Cloud Firestore REST probe
curl -sS "<DEPLOYED_URL>/api/health?verify=1"

# 2. Unknown /api/* must return 404 JSON (never index.html)
curl -i -sS "<DEPLOYED_URL>/api/v1/nonexistent"

# 3. Unauthenticated auth check must return 401 JSON
curl -i -sS "<DEPLOYED_URL>/api/v1/auth/verify"

# 4. Optional AI must stay 503 disabled by default
curl -i -sS -X POST "<DEPLOYED_URL>/api/v1/ai/assist" -H "content-type: application/json" -d '{}'

# 5. Service worker must send no-store headers
curl -I -sS "<DEPLOYED_URL>/sw.js"

# 6. SPA deep link must return 200 text/html
curl -I -sS "<DEPLOYED_URL>/citizen"

# Tail live Worker logs
npx wrangler tail --env=""

# Roll back immediately to previous version if an issue occurs
npx wrangler rollback --env=""
```
