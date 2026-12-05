# ReliefGrid Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Default-Deny Baseline:** Every unmapped path under `/databases/{database}/documents` is denied for both read and write.
2. **No Self-Escalation:** Users creating their own `/users/{uid}` profile may only set `platformRole: 'citizen'` (or `'volunteer'` / `'supplier'` non-privileged self-registration) and `status: 'active'`, never `'platform_admin'`. Updates cannot change `platformRole` or `status` unless executed by a verified platform admin.
3. **Platform Admin PII Shield:** Even a verified platform admin CANNOT read `/assistanceRequests/{requestId}` or `/duplicateReviews/{reviewId}` or `sensitive` `/reliefCenters` without an active `/incidentMemberships/{incidentId}_{uid}` record (`role in ['incident_coordinator', 'verifier']`).
4. **Organization Verification Gate:** Prospective organizations submitted via `/organizationApplications` MUST start with `status: 'submitted'`. Only a verified platform admin may transition an organization's `verificationStatus` to `'verified'`, `'suspended'`, or `'revoked'`.
5. **Cross-Org & Cross-Incident Isolation:** Inventory batches, warehouses, and movements are strictly scoped to active `/organizationMembers/{orgId}_{uid}` or enrolled incident coordinators. Requirements, allocations, and consignments are strictly scoped to `incidentId`.
6. **Non-Negative Conservation & Strict Math:** `inventoryBatches.availableQty == onHandQty - reservedQty >= 0`; `requirements.unallocatedQty == max(0, verifiedQty - deliveredQty - committedQty)`.
7. **Immutable Audit & Movement Ledgers:** `/inventoryMovements`, `/deliveryEvents`, `/distributionEvents`, `/auditLogs`, and `/idempotencyKeys` forbid `update` and `delete` for all users (including admins).
8. **Simulation Isolation:** Production Firestore rules reject any `/incidents/{id}` creation with `isSimulation == true` so fictional simulation data can never pollute live emergency collections.
9. **Terminal State Locking:** `archived` incidents and `closed` consignments cannot be updated by non-admin callers.
10. **Strict Timestamps & Path Hardening:** Single-document rules validate `isValidId()` (`<= 128` chars, `^[a-zA-Z0-9_\-]+$`), enforce `.size()` bounds on every string/list, and require `request.time` on `createdAt`/`updatedAt`.

## 2. The "Dirty Dozen" Adversarial Payloads (Must ALL return PERMISSION_DENIED)
1. **Role Self-Escalation on Create:** `POST /users/u_evil` with `{ platformRole: "platform_admin", status: "active" }`.
2. **Shadow Field Injection on Profile Update:** `PATCH /users/u_citizen` with `{ displayName: "Bob", isVerified: true }`.
3. **Email Spoofing Without `email_verified`:** Request bearing `email: "akshatsingore@gmail.com"` with `email_verified: false` modifying `/operationalSettings/global`.
4. **Platform Admin PII Snooping:** Verified `platform_admin` without `/incidentMemberships/inc1_admin` calling `get /assistanceRequests/req_01`.
5. **Cross-Citizen PII Read:** Citizen A calling `get /assistanceRequests/req_of_citizen_B`.
6. **Cross-Org Warehouse Theft:** Verified NGO A member calling `list /inventoryBatches` filtering `orgId == 'org_B'`.
7. **Self-Verification of NGO:** Applicant updating `/organizations/org_new` setting `verificationStatus: "verified"`.
8. **Negative Inventory / Math Bypass:** Warehouse manager updating `/inventoryBatches/bat_1` to `{ onHandQty: 100, reservedQty: 150, availableQty: -50 }`.
9. **Audit Log Tampering:** Any user (including `platform_admin`) updating or deleting `/auditLogs/aud_1`.
10. **Hazardous Volunteer Self-Assignment:** Volunteer creating `/taskAssignments/tsk_haz_u1` for a task with `isHazardousOrSpecialized: true` without coordinator approval.
11. **Simulation Data Polluting Production:** Creating `/incidents/sim_flood` with `{ isSimulation: true }`.
12. **Path ID Poisoning / Backdated Timestamp:** Creating `/pledges/../../../evil` or setting `createdAt` to a client-supplied past timestamp instead of `request.time`.
