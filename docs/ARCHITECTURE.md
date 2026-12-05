# ReliefGrid Architecture

## Runtime Topology

The public Worker serves the Crisis Field SPA and the public API. The committed production configuration disables Firebase access. When Firebase access is explicitly enabled, the browser uses Google Auth and ReliefGrid's named Firestore database. Firestore operational rules require a separately provisioned institutional approval marker, a clear emergency-suspension flag and the operation-specific conditions. Account access and operational activation are independent.

```text
Browser / Offline PWA (React 19 + Vite 8 + Tailwind v4 + IndexedDB + sw.js v2)
  ├── Static SPA Assets (dist/)  ──► Served free by Cloudflare Workers Static Assets
  ├── Direct Firebase Web SDK    ──► Firebase Auth (Google) + Firestore (ai-studio-ee8b156c-8810-4081-ab26-3116296b2532)
  └── /api/* Fetch Requests      ──► Cloudflare Worker (src/worker/index.ts -> src/worker/api.ts)
                                        ├── Web Crypto RS256 JWKS Firebase ID Token Verifier
                                        ├── Pure Web Fetch Cloud Firestore REST v1 Client
                                        ├── Pure Domain Engines (ALG-001..006)
                                        └── Thin local Express 4 adapter (server.ts, port 3000)
```

## Module Map

| Directory / File | Responsibility |
|---|---|
| `wrangler.jsonc` | Cloudflare Workers with Static Assets configuration (`production` & `staging`) |
| `public/_headers` | Edge security headers (CSP, HSTS, COOP, Permissions-Policy) and PWA cache rules |
| `public/sw.js` | Offline shell and public catalog. Health, authentication helpers and private APIs use the network. |
| `src/worker/index.ts` | Cloudflare Worker entrypoint (`fetch` + dormant idempotent `scheduled` handler) |
| `src/worker/api.ts` | Pure Web Standard Fetch API router shared by Worker and local `server.ts` |
| `src/worker/firebaseAuth.ts` | Web Crypto `RS256` Firebase JWT verifier against Google JWKS |
| `src/worker/firebaseAuthHelper.ts` | Optional same-origin proxy for the Firebase sign-in helper routes |
| `src/worker/firestoreRest.ts` | Pure Fetch Firestore REST v1 client + PKCS#8 service-account OAuth2 minter |
| `src/worker/security.ts` | Request IDs, `cf-connecting-ip`, non-wildcard CORS, bounded JSON parser, rate limiter |
| `src/domain/*` | Pure TypeScript domain engines (`ALG-001..006`), FSMs, Zod schemas, analytics, exports |
| `src/simulation/*` | Deterministic isolated drill dataset (`SIM-2026-KAVERI-FLOOD`, zero Firestore writes) |
| `src/state/ReliefGridContext.tsx` | Unified Live/Simulation state, History API SPA router, EN/HI i18n, IndexedDB outbox |
| `src/gis/CrisisMap.tsx` | Offline Schematic SVG GeoJSON renderer + lazy MapLibre GL JS vector tiles toggle |
| `src/portals/*` | 6 workspace views (Overview, Citizen, Volunteer, NGO Ops, Supplier, Admin/Coordinator) |
| `src/components/*` | AppShell, ErrorBoundary, StatusText, SyncQueueDrawer, QrConsignmentTools, PWAInstallButton |
| `firestore.rules` & `storage.rules` | Deployed Firestore least-privilege rules and Storage security rules |
| `tests/unit/domain.test.ts` | 14 unit tests covering `ALG-001..006`, FSMs, concurrency, privacy masks |
| `tests/worker/worker.test.ts` | 12 Worker tests covering RS256 JWT crypto, 404/405/413/429/503 contracts, CORS, REST paths |
