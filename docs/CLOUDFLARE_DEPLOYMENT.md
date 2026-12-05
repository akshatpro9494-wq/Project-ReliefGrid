# Cloudflare deployment

ReliefGrid runs as the `reliefgrid` Worker with Static Assets. The canonical repository is `akshatpro9494-wq/Project-ReliefGrid` and the release branch is `main`. Use Node.js 22, the repository root and its lockfile. The Worker entry point is `src/worker/index.ts` and the build output is `dist`.

## Workers Builds

Use the Cloudflare GitHub connection for the canonical repository. Set the root to `.`, the build command to `npm run build` and the deploy command to:

```sh
npx wrangler deploy --env="" --tag "$(git rev-parse HEAD)"
```

Wait for the reviewed `main` commit and successful GitHub checks before deploying. If Workers Builds is unavailable, check out that exact clean commit and run `npm ci`, `npm run build` and the same tagged Wrangler command using authorized account credentials. Use the hostname from the actual deployment.

`RELIEFGRID_FIREBASE_ENABLED=false` is the committed public release setting. After verifying the named Firestore rules and account prerequisites, follow the [Firebase setup](./FIREBASE_SETUP.md) for a separately reviewed account-access release. The public build excludes exercise data and the Worker excludes exercise API routes. The Worker rate limiting binding is approximate and location-scoped.

## Verification

On the deployed hostname, check the homepage, protected and nested routes, map, manifest and service worker in a fresh browser context. Verify that `GET /api/health` reports the expected Git revision, Worker version and Firebase access setting. Health responses use private, no-store caching. Check that an unknown API path returns JSON 404 and an unauthenticated `GET /api/v1/auth/verify` returns JSON 401.

Cloudflare Workers Free allows 10 ms CPU per invocation. The local exercise harness can measure solver workloads independently of the public Worker. Earlier local workerd measurements reached 15–33 ms for heavy or combined solver scenarios. Avoid treating advisory solver output as a reservation.

## Rollback

Inspect deployment history with `npx wrangler deployments list --env=""`. Roll back only to a recorded, reviewed version using `npx wrangler rollback <version-id> --env=""`. For a first release with no safe prior version, disable the Worker route during remediation. Verify the public URL and the version ID after recovery. Cloudflare rollback changes the Worker version. Firestore rules, indexes and existing data have separate lifecycles.
