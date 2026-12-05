# Firebase setup

ReliefGrid uses the shared Firebase project `nimble-groove-w5v9p` and its dedicated Firestore database `ai-studio-ee8b156c-8810-4081-ab26-3116296b2532`. The web application ID is `1:125857110323:web:07ca518ea921a147f34646` and the default authentication domain is `nimble-groove-w5v9p.firebaseapp.com`. Production settings must target this database and preserve the other applications in the project.

## Rules and indexes

Run the emulator tests with `npx -y firebase-tools@latest emulators:exec --only firestore --project demo-reliefgrid "npm run test:rules"`. Inspect the current rules in the Firebase Console and preserve a local copy of the existing ruleset before replacing it. `firebase.json` pins deployment to the dedicated database. To deploy from an authorized CLI, use `npx -y firebase-tools@latest deploy --project nimble-groove-w5v9p --only firestore:ai-studio-ee8b156c-8810-4081-ab26-3116296b2532`. Confirm the database in the deploy output and verify the published rules in the Console. Use a separately reviewed deployment for any shared project settings.

The `releaseControls/operations` document is writable by an authorized Google Cloud project administrator through IAM. Institutional approval must precede enabling `institutionalApproval`. Client rules also require emergency suspension to be clear and relevant feature flags enabled. The release process leaves the approval absent or false. The existing verified bootstrap account remains usable for a staged migration to `admins/{uid}` provisioning. Verify the marker and sign-in before retiring legacy access.

## Google sign-in

Confirm that Google is enabled and add the exact deployed hostname in Authentication Settings under Authorized domains, without a scheme or port. Keep Worker account access disabled until its security and live backend checks have passed.

The default client uses a Google popup. To use same-origin redirect fallback, configure the OAuth web client's redirect URI as `https://<deployed-host>/__/auth/handler`, set `VITE_FIREBASE_USE_SAME_ORIGIN_AUTH=true` for the build, and set `FIREBASE_AUTH_PROXY_ENABLED=true` together with the Worker access flag in the reviewed release. The Worker forwards the Firebase helper routes to the configured project's hosting domain. Verify popup, redirect, session restoration, sign-out and Firebase ID token validation independently. [Firebase's redirect guidance](https://firebase.google.com/docs/auth/web/redirect-best-practices)

## Private photographs

The existing Firebase configuration lists `nimble-groove-w5v9p.firebasestorage.app`. Bucket identifiers do not establish availability. Firebase Storage requires Blaze billing and Cloud Storage Rules cannot use ReliefGrid's named database for document lookups. Do not deploy the legacy Storage rules to the shared bucket as part of a Firestore release. The public release does not accept photographs.

Cloudflare R2 can be evaluated as private object storage when provisioning is authorized. Access must be enforced by the Worker against a verified Firebase identity and the owner of the named-database request. The R2 API currently reports that R2 must first be enabled in the Cloudflare Dashboard. The release leaves both billing and bucket settings alone. [Firebase Storage billing](https://firebase.google.com/docs/storage/faqs-storage-changes-announced-sept-2024)
