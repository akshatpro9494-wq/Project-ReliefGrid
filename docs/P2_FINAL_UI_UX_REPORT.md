# ReliefGrid Crisis Field release handoff

Starting revision `fe4f71cb44a7edad7ffd6aa50310c2b45f12f5d1` on `main`, the canonical Cloudflare-compatible baseline. The refinement is prepared on `refinement/reliefgrid-crisis-field` in [Project-ReliefGrid](https://github.com/akshatpro9494-wq/Project-ReliefGrid). Use the verified PR head for review and the merged main commit for production deployment.

## Implemented

- Editorial homepage, matte light and dark themes, mobile navigation, persistent preferences, section search and native preference and notification dialogs.
- Availability-aware citizen and supplier entry points, volunteer registration and assignments, organization registration, map-first organization operations, searchable and paged inventory, and chronological consignment statuses.
- Role-gated administration, restricted map layers and local exercise controls. Public production assets exclude the fictional exercise dataset and internal attachments. Local exercises remain available through the development server.
- Existing Firebase Google authentication, Firestore database selection, allocation engines, QR tools and offline stores remain in use. Drafts are scoped to the local account and operational write rules now require explicit flags.

## Verification

| Check | Status | Evidence |
| --- | --- | --- |
| TypeScript and Firestore rules lint | PASS | Local commands completed |
| Domain and Worker tests | PASS | 14 domain and 13 Worker cases, including concurrent allocation, JWT verification and exercise endpoint isolation |
| Vite build and Wrangler dry run | PASS | 24 static assets. Worker bundle 160.92 KiB gzip |
| Local workerd and public asset scan | PASS | Homepage, nested route, manifest and service worker responded. JSON API routing, anonymous auth rejection and production exercise exclusion were verified. The frontend scan found no secret markers or fixture identifiers |
| Browser regression and visual inspection | PARTIAL | Headless browser coverage is configured in CI. The local Windows browser exited at launch |
| Firestore emulator verification | PASS | Missing settings denied writes. With an explicit flag, only the request owner could create and read the record |
| Live Google Sign-In, Firestore writes and Storage | EXTERNALLY BLOCKED | Existing Firebase project and access are required for authenticated verification |
| Mobile performance and accessibility scores | NOT MEASURED | The refactor reduced the initial JS entry from 281.62 to approximately 106 kB gzip in local production builds. This is a bundle measurement |
| Public deployment | PENDING | Confirm deployed Firebase rules and complete authenticated Cloudflare delivery |

## Remaining release work

- Verify or deploy the committed Firestore rules to the existing named Firebase database before making the app public. Keep every operation disabled until an authorized organization enables it.
- Use Cloudflare Workers Builds to connect the repository and deploy the verified production commit as the Worker named `reliefgrid`. The account initially had no Workers subdomain. Prefer `rg` if available when provisioning the first subdomain.
- Enter the actual Workers hostname in Firebase Console → Authentication → Settings → Authorized domains. Verify Google sign-in, session restoration, authenticated persistence, storage permissions, deployed revision, runtime logs and public routes.
- Baseline live coverage remains limited for private inventory, consignment and governance workflows. The complete local exercise data is intentionally absent in production. Citizen photos remain local in the exercise flow pending an authorized and verified live Storage integration. Section search is implemented. Authorized record search, complete Hindi coverage, physical camera checks, public Lighthouse results and comprehensive visual validation are still pending.
