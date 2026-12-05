# ReliefGrid Worker Fetch API Reference

All API endpoints are implemented once in `src/worker/api.ts` using pure Web Standard `Request` / `Response` APIs. Responses always include `Cache-Control: no-store, private`, `X-Request-Id`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, and `Permissions-Policy`. Request bodies are strictly bounded to `MAX_REQUEST_BODY_BYTES` (`1 MiB`, returning `413 PAYLOAD_TOO_LARGE` before JSON parsing).

| Method | Path | Auth | Purpose |
|---|---|---|---|
| `GET` | `/api/health` | Public | Runtime identity (`cloudflare-workers` or `node-dev-adapter`), config booleans, safe default flags. Pass `?verify=1` to run a live unauthenticated Cloud Firestore REST reachability probe against `ai-studio-ee8b156c-8810-4081-ab26-3116296b2532`. |
| `GET` | `/api/v1/public/catalog` | Public | Standard 11-category resource taxonomy, canonical units, and `ALG-002` conversion factors. |
| `GET` | `/api/v1/auth/verify` | Bearer JWT | Verifies Firebase ID token using Web Crypto `RS256` against Google JWKS (`401 AUTH_REQUIRED` / `401 INVALID_TOKEN` on failure). |
| `POST` | `/api/v1/allocations/recommend` | Public/Auth* | Advisory-only `ALG-003` (`baseline_heuristic`) or `ALG-004` (`min_cost_equity`) solver. Capped by `MAX_SOLVER_ITEMS` (`120` → `413`). Returns `runtimeMetrics.elapsedMs` and `withinFreePlanCpuBudget`. |
| `POST` | `/api/v1/allocations/simulate-concurrency` | Local verification only | Deterministic atomic reservation stress test (supports canonical `300+500` vs `500` and `50×20` batches). |
| `POST` | `/api/v1/duplicates/score` | Public/Auth* | `ALG-006` deterministic duplicate request similarity scorer (human review required; never auto-deletes). |
| `POST` | `/api/v1/volunteers/match` | Public/Auth* | `ALG-005` deterministic volunteer-to-task scorer enforcing hard blocks on hazardous/medical/rescue self-assignment. |
| `GET` | `/api/v1/benchmark` | Local verification only | Executes 3 deterministic benchmark scenarios (`SIM-BENCH-01..03`). Note: combined run measured `33 ms` in local `workerd` (exceeds `10 ms` Free Plan CPU ceiling). |
| `POST` | `/api/v1/interop/export` | Public/Auth* | Generates CSV, UN OCHA 3W/4W CSV, GeoJSON (sensitive shelters stripped), or JSON exports. |
| `POST` | `/api/v1/ai/assist` | Policy-gated | Disabled by default (`AI_PROVIDER="none"` → `503 AI_DISABLED_BY_POLICY`). |
| `POST` | `/api/v1/maintenance/cron` | `CRON_SECRET` | Constant-time SHA-256 `x-cron-secret` / Bearer header check (`503` if unconfigured, `401` on mismatch). |

\* Pure stateless computational endpoints operate only on caller-supplied simulation/input payloads and never mutate Firestore directly.

## Error & Routing Contracts

- Unknown `/api/*` path → `404 {"error":{"code":"NOT_FOUND","message":"...","requestId":"req_..."}}` (never returns SPA `index.html`).
- Unsupported HTTP method → `405 {"error":{"code":"METHOD_NOT_ALLOWED",...}}` with `Allow` header.
- Oversized payload → `413 {"error":{"code":"PAYLOAD_TOO_LARGE",...}}`.
- Rate limit exceeded → `429 {"error":{"code":"RATE_LIMIT_EXCEEDED",...}}` with `Retry-After`.
- CORS → Same-origin by default; allowlisted via exact comma-separated `ALLOWED_ORIGINS` (never wildcard `*`).
