# ReliefGrid

**Every resource. Where it's needed. When it's needed.**

ReliefGrid is a humanitarian disaster-relief coordination platform and offline-first Progressive Web App built for **Cloudflare Workers with Static Assets** (`wrangler.jsonc`), backed by **Firebase Authentication**, **Cloud Firestore**, and **Firebase Storage rules**.

> **Not an Emergency Dispatch Service:** For immediate life-threatening emergencies in India, call **112**, NDRF **011-24363260**, Ambulance **108**, or Fire **101**.

## Highlights

- **Public information and isolated local exercises.** The production configuration serves public guidance and keeps Firebase account access off until the live safeguards are verified. The local development server supports isolated exercises via `?sim=1`.
- **Six Role-Isolated Portals:** Overview, GIS Map (Schematic SVG + lazy MapLibre GL JS), Citizen, Volunteer, NGO Ops (FEFO lots, QR consignments, OCHA 3W/4W exports), Supplier (physical pledges only — zero payments/UPI), and Command & Governance (separate Incident Coordinator & PII-shielded Platform Admin tabs).
- **Deterministic Algorithms (`ALG-001`..`ALG-006`):** Verified unmet demand accounting `U = max(0, R − D − C)`, unit normalization, equitable FEFO allocation (`ALG-003`/`ALG-004`), atomic concurrency capping (`300+500 → 500`), volunteer matching with hazardous task self-assignment blocks, and duplicate similarity scoring.
- **Cloudflare Workers Native:** Zero `nodejs_compat`, zero `firebase-admin` / gRPC in the Worker bundle (`160.93 KiB` gzipped), Web Crypto `RS256` JWKS JWT verification, and pure Web Fetch Cloud Firestore REST v1 adapter.
- **Offline PWA and bilingual public UI.** English and Hindi preferences persist locally. The PWA caches the public application shell and resource catalog. Operational translation and private storage verification are tracked in the release report.

## Quick Start

```bash
npm ci
npm run dev              # Local preview with thin Express adapter (http://localhost:3000)
npm run preview:worker   # Local Cloudflare workerd runtime (http://localhost:8787)
npm run lint             # TypeScript check (tsc --noEmit)
npm run lint:rules       # Firebase security rules ESLint check
npm run test:all         # Domain and Worker API tests
npm run cf:check         # Vite build + Wrangler dry-run (no production deploy)
```

## Documentation

- [P3 release status and acceptance matrix](./docs/P3_FINAL_PRODUCTION_RELEASE_REPORT.md)
- [`docs/CLOUDFLARE_DEPLOYMENT.md`](./docs/CLOUDFLARE_DEPLOYMENT.md) — Deployment steps, secrets, plan limits, rollback & smoke checks
- [`docs/P1_5_CLOUDFLARE_MIGRATION_REPORT.md`](./docs/P1_5_CLOUDFLARE_MIGRATION_REPORT.md) — Migration matrix, measured `workerd` CPU metrics & P2 handoff
- [`docs/P1_FINAL_IMPLEMENTATION_REPORT.md`](./docs/P1_FINAL_IMPLEMENTATION_REPORT.md) — P1 feature & guardrail summary
- [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) — Runtime topology & module map
- [`docs/FIREBASE_SETUP.md`](./docs/FIREBASE_SETUP.md) — Firebase project, named Firestore DB & rules notes
- [`docs/API_REFERENCE.md`](./docs/API_REFERENCE.md) — Worker Fetch API contract
