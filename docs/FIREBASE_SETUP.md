# Firebase & Firestore Setup Reference

ReliefGrid intentionally keeps **Firebase Authentication**, **Cloud Firestore**, and **Firebase Storage rules** as its sole persistent backend. Data is **not** migrated to Cloudflare D1/KV/R2.

## Provisioned Project Metadata (Public Client Identifiers)

- **Project ID:** `nimble-groove-w5v9p`
- **Dedicated Firestore Database ID:** `ai-studio-ee8b156c-8810-4081-ab26-3116296b2532`
- **Auth Domain:** `nimble-groove-w5v9p.firebaseapp.com`
- **Storage Bucket:** `nimble-groove-w5v9p.firebasestorage.app`
- **Web App ID:** `1:125857110323:web:07ca518ea921a147f34646`
- **Bootstrapped Admin Email:** `akshatsingore@gmail.com`

All public client identifiers live in `firebase-applet-config.json` and non-secret `vars` in `wrangler.jsonc`. **Never** commit service-account private keys to the repository.

## Firestore Rules & Indexes

- Security rules (`firestore.rules`) are validated with `npm run lint:rules` (`@firebase/eslint-plugin-security-rules`, 0 errors, 0 warnings) and target the named database `ai-studio-ee8b156c-8810-4081-ab26-3116296b2532`.
- **Important production check:** Review and tighten role-assignment rules, admin email allowlists, and organization verification criteria in `firestore.rules` before onboarding external agencies or opening public write flags.

## Firebase Storage Note

- `storage.rules` restricts attachment reads/writes and relies on the standard `(default)` bucket match for external Firebase deployments.
- Client citizen uploads strip EXIF GPS metadata via `<canvas>` before upload.
- Confirm Firebase Storage is provisioned on the project (note Firebase Blaze requirements if enabling Storage buckets) and run an authenticated upload smoke test before enabling live citizen attachments.

## Authorized Domains (Required for Google Sign-In)

After deploying to Cloudflare Workers, add both hostnames under **Firebase Console → Authentication → Settings → Authorized domains**:
1. The exact assigned `*.workers.dev` hostname from Cloudflare.
2. Any custom domain configured for staging or production.

## Optional Server-Side Service Account (Worker Secret)

For authenticated server-side Firestore REST commits or token revocation lookups via Identity Toolkit, export a minimal-privilege IAM service account JSON and upload it **only** as a Worker secret:

```bash
npx wrangler secret put FIREBASE_SERVICE_ACCOUNT_JSON --env=""
```
