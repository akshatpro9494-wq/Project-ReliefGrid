# ReliefGrid P3 release

The Crisis Field baseline is `600e58439b06270ba7b180f0567b597397c8dfb8` on [PR #1](https://github.com/akshatpro9494-wq/Project-ReliefGrid/pull/1). The successful [baseline CI run](https://github.com/akshatpro9494-wq/Project-ReliefGrid/actions/runs/47486244575) predates the P3 changes.

## Release controls

The public release starts with Firebase access disabled. The Worker reports the access setting separately from project configuration, network reachability and persistence verification. Its version metadata exposes the deployed version ID and the Git revision when tagged at deployment. The browser checks the Worker setting before initializing Firebase. Cloud Firestore rules independently require institutional approval and emergency-suspension controls for operational writes.

Cloudflare accepted the account's first Workers subdomain, `rgops`, and registered the existing GitHub repository connection. The repository connection and a successful Worker build are separate checks. Firebase Console listed the Google provider as enabled in the shared Starter-tier project. An end-to-end sign-in on the production hostname still requires separate verification.

## Acceptance matrix

| Area | Verdict at release-candidate review | Scope |
| --- | --- | --- |
| UI and UX | PARTIAL | Crisis Field shell, both themes, responsive navigation and English/Hindi switching. Hindi coverage for operational workspaces remains incomplete. |
| Operational workflows | PARTIAL | Source workflows and local exercises. Institutional activation remains closed. |
| Firebase Authentication | PARTIAL | Provider enabled. Popup and optional same-origin redirect implemented. Production sign-in and session restoration require live verification. |
| Firestore persistence | PARTIAL | Named database pinned in deployment configuration. Firebase Console and emulator evidence must be recorded independently. |
| Private storage | EXTERNALLY BLOCKED | Firebase is on Starter tier and Cloudflare R2 is disabled for the account. No billing changes were authorized. |
| Allocation correctness | PARTIAL | Deterministic and simulated concurrency tests exercise domain invariants. Authenticated Firestore concurrency and fulfilment require independent verification. |
| Security | PARTIAL | Informational release posture and emulator rules support separate verification. Operational access requires full live review. |
| Automated tests | PARTIAL | See the release revision's GitHub Actions checks for exact counts and results. |
| Cloudflare runtime | PARTIAL | Local workerd, packaging and cloud deployment are independent checks. |
| GitHub synchronization | PARTIAL | Check PR #1 and the resulting `main` revision against the Worker revision. |
| Public production deployment | NOT TESTED | Requires the exact reviewed `main` revision, an assigned route and public smoke tests. |
| Real-world operational readiness | EXTERNALLY BLOCKED | Institutional approval and complete live security and persistence verification are required. |

## Limits and rollback

Cloudflare Workers Free provides 10 ms of CPU per request. The earlier local workerd benchmark measured 15–33 ms on advanced and combined workloads. The production Worker excludes the exercise benchmark and export routes. Do not treat request wall time or a healthy HTTP response as proof of adequate CPU headroom.

Use the deployment procedure and rollback in [Cloudflare deployment](./CLOUDFLARE_DEPLOYMENT.md). Firebase rules are versioned independently. For an operational incident, suspend processing in Firebase and keep the Worker account-access flag disabled while verifying the previous ruleset and Worker version.
