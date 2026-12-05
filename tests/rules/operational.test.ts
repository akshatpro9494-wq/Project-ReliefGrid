import { after, before, test } from 'node:test';
import { readFileSync } from 'node:fs';
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, getDoc, serverTimestamp, setDoc, Timestamp, updateDoc, writeBatch } from 'firebase/firestore';
import { executeAtomicReservation } from '../../src/services/allocationTransaction';

const projectId = 'demo-reliefgrid';
const requestId = 'request_release_test';
const incidentId = 'incident_release_test';
let environment: RulesTestEnvironment;

before(async () => {
  environment = await initializeTestEnvironment({ projectId, firestore: { rules: readFileSync('firestore.rules', 'utf8') } });
  await environment.clearFirestore();
  await environment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'incidents', incidentId), { incidentId, status: 'active' });
  });
});

after(async () => { await environment?.cleanup(); });

test('missing settings keep operations closed, and the enabled flag still requires the request owner', async () => {
  const ownerDb = environment.authenticatedContext('owner', { email_verified: true }).firestore();
  const otherDb = environment.authenticatedContext('other', { email_verified: true }).firestore();
  const request = {
    requestId, incidentId, trackingTokenHash: 'a'.repeat(64), reporterUid: 'owner',
    localityText: 'Test locality', locationSource: 'manual', category: 'drinking_water',
    requestedQty: 2, description: 'A locally isolated rules test', contactChannel: '',
    consentGiven: true, status: 'submitted', clientOperationId: 'operation_rules_test',
    createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  };
  const ownerRef = doc(ownerDb, 'assistanceRequests', requestId);
  const submit = (db: typeof ownerDb, id = requestId, operation = 'operation_rules_test') => {
    const requestRef = doc(db, 'assistanceRequests', id);
    const batch = writeBatch(requestRef.firestore);
    batch.set(doc(db, 'idempotencyKeys', operation), {
      keyHash: operation, actorUid: 'owner', endpoint: 'assistanceRequests.create', requestId: id, createdAt: serverTimestamp(),
    });
    batch.set(requestRef, { ...request, requestId: id, clientOperationId: operation });
    return batch.commit();
  };
  await assertFails(submit(ownerDb));

  await environment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'operationalSettings', 'global'), { citizenRequests: true, emergencySuspension: false });
  });
  await assertFails(submit(ownerDb));
  await assertFails(setDoc(doc(ownerDb, 'releaseControls', 'operations'), { institutionalApproval: true }));
  await environment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'releaseControls', 'operations'), { institutionalApproval: true });
  });
  await assertFails(submit(otherDb));
  await assertFails(setDoc(ownerRef, request));
  await assertSucceeds(submit(ownerDb));
  await assertSucceeds(getDoc(ownerRef));
  await assertFails(getDoc(doc(otherDb, 'assistanceRequests', requestId)));
  await environment.withSecurityRulesDisabled(async (context) => {
    await updateDoc(doc(context.firestore(), 'operationalSettings', 'global'), { emergencySuspension: true });
  });
  await assertFails(submit(ownerDb, 'during_suspension', 'operation_suspended'));
  await assertSucceeds(updateDoc(ownerRef, { status: 'withdrawn', updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(otherDb, 'assistanceRequests', requestId), { status: 'withdrawn', updatedAt: serverTimestamp() }));
});

test('a verified account may create and edit its profile while operational controls are independent', async () => {
  const own = environment.authenticatedContext('profile-owner', {
    email: 'profile-owner@example.com', email_verified: true,
  }).firestore();
  const other = environment.authenticatedContext('profile-other', {
    email: 'profile-other@example.com', email_verified: true,
  }).firestore();
  const ref = doc(own, 'users', 'profile-owner');
  await assertSucceeds(getDoc(ref));
  await assertSucceeds(setDoc(ref, {
    uid: 'profile-owner', displayName: 'Verification profile', preferredLang: 'en',
    platformRole: 'citizen', status: 'active', createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  }));
  await assertSucceeds(updateDoc(ref, { displayName: 'Updated profile', updatedAt: serverTimestamp() }));
  await assertFails(getDoc(doc(other, 'users', 'profile-owner')));
  await assertFails(updateDoc(ref, { platformRole: 'platform_admin', updatedAt: serverTimestamp() }));
});

test('concurrent authenticated Firestore reservations commit only unmet demand and replay safely', async () => {
  const scope = 'reservation_incident';
  const org = 'reservation_org';
  const requirementId = 'reservation_requirement';
  const uids = ['coordinator-a', 'coordinator-b'];
  const sources = ['stock-a', 'stock-b'];
  const now = Timestamp.now();
  await environment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await Promise.all([
      setDoc(doc(db, 'operationalSettings', 'global'), { allocationApprovals: true, emergencySuspension: false }),
      setDoc(doc(db, 'releaseControls', 'operations'), { institutionalApproval: true }),
      setDoc(doc(db, 'organizations', org), { verificationStatus: 'verified' }),
      setDoc(doc(db, 'requirements', requirementId), {
        requirementId, incidentId: scope, zoneId: 'zone', resourceId: 'res_water_l', baseUnit: 'litre',
        periodKey: '2026-12-05', requestedQty: 500, verifiedQty: 500, deliveredQty: 0, committedQty: 0,
        unallocatedQty: 500, priorityLevel: 3, verificationStatus: 'verified', version: 1, createdAt: now, updatedAt: now,
      }),
      ...uids.map((uid) => setDoc(doc(db, 'incidentMemberships', scope + '_' + uid), {
        uid, status: 'active', role: 'incident_coordinator',
      })),
      ...uids.map((uid) => setDoc(doc(db, 'organizationMembers', org + '_' + uid), {
        uid, status: 'active', role: 'org_staff',
      })),
      ...sources.map((batchId) => setDoc(doc(db, 'inventoryBatches', batchId), {
        batchId, orgId: org, warehouseId: 'warehouse', resourceId: 'res_water_l', baseUnit: 'litre', lotCode: batchId,
        onHandQty: 600, reservedQty: 0, availableQty: 600, dispatchedQty: 0, damagedQty: 0, expiredQty: 0,
        condition: 'good', version: 1, createdAt: now, updatedAt: now,
      })),
    ]);
  });
  const actors = uids.map((uid) => environment.authenticatedContext(uid, {
    email: `${uid}@example.com`, email_verified: true,
  }).firestore());
  const reserve = (index: number) => executeAtomicReservation(doc(actors[index], 'requirements', requirementId).firestore, uids[index], {
    idempotencyKey: `reserve-${index}`, allocationId: `allocation-${index}`,
    incidentId: scope, requirementId, batchId: sources[index], requestedQty: index === 0 ? 300 : 400,
  });
  const results = await Promise.all([reserve(0), reserve(1)]);
  if (results[0].reservedQty + results[1].reservedQty !== 500) throw new Error('Reservation totals differ from verified demand.');
  const replay = await reserve(0);
  if (!replay.replayed || replay.reservedQty !== results[0].reservedQty) throw new Error('Replayed approval did not return the existing reservation.');
  const demand = (await assertSucceeds(getDoc(doc(actors[0], 'requirements', requirementId)))).data();
  if (demand?.committedQty !== 500 || demand.unallocatedQty !== 0) throw new Error('Stored demand differs from the atomic result.');
  const stock = await Promise.all(sources.map((batchId) => getDoc(doc(actors[0], 'inventoryBatches', batchId))));
  if (stock.some((snapshot) => Number(snapshot.data()?.availableQty) < 0)) throw new Error('Available stock became negative.');
});

test('role and contact information are private across organizations and incidents', async () => {
  await environment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await Promise.all([
      setDoc(doc(db, 'organizations', 'org_test'), { orgId: 'org_test', verificationStatus: 'verified', applicantUid: 'owner' }),
      setDoc(doc(db, 'warehouses', 'warehouse_test'), { warehouseId: 'warehouse_test', orgId: 'org_test' }),
      setDoc(doc(db, 'organizationMembers', 'org_test_owner'), { uid: 'owner', orgId: 'org_test', role: 'warehouse_manager', status: 'active' }),
      setDoc(doc(db, 'requirements', 'requirement_test'), { requirementId: 'requirement_test', incidentId, verificationStatus: 'verified' }),
      setDoc(doc(db, 'incidentMemberships', incidentId + '_owner'), { uid: 'owner', incidentId, role: 'incident_coordinator', status: 'active' }),
    ]);
  });
  const owner = environment.authenticatedContext('owner', { email_verified: true }).firestore();
  const outsider = environment.authenticatedContext('other', { email_verified: true }).firestore();
  const anonymous = environment.unauthenticatedContext().firestore();
  for (const [collection, id] of [
    ['organizations', 'org_test'],
    ['warehouses', 'warehouse_test'],
    ['requirements', 'requirement_test'],
  ]) {
    await assertSucceeds(getDoc(doc(owner, collection, id)));
    await assertFails(getDoc(doc(outsider, collection, id)));
    await assertFails(getDoc(doc(anonymous, collection, id)));
  }
  await assertFails(setDoc(doc(outsider, 'admins', 'other'), {
    uid: 'other', grantedByUid: 'other', reason: 'self-assignment', createdAt: serverTimestamp(),
  }));
});

test('warehouse intake commits the lot and matching ledger entry as one authorized write', async () => {
  const uid = 'intake-manager';
  const orgId = 'intake-org';
  const warehouseId = 'intake-warehouse';
  await environment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await Promise.all([
      setDoc(doc(db, 'operationalSettings', 'global'), { liveCommitments: true, emergencySuspension: false }),
      setDoc(doc(db, 'releaseControls', 'operations'), { institutionalApproval: true }),
      setDoc(doc(db, 'organizations', orgId), { verificationStatus: 'verified' }),
      setDoc(doc(db, 'organizationMembers', orgId + '_' + uid), { uid, orgId, status: 'active', role: 'warehouse_manager' }),
      setDoc(doc(db, 'warehouses', warehouseId), { orgId, status: 'active' }),
      setDoc(doc(db, 'warehouses', 'another-org-warehouse'), { orgId: 'another-org', status: 'active' }),
    ]);
  });
  const db = environment.authenticatedContext(uid, { email_verified: true }).firestore();
  const intake = (batchId: string, warehouse: string, delta: number, includeMovement = true) => {
    const movementId = 'intake-' + batchId;
    const write = writeBatch(doc(db, 'inventoryBatches', batchId).firestore);
    write.set(doc(db, 'inventoryBatches', batchId), {
      batchId, orgId, warehouseId: warehouse, resourceId: 'res_water_l', baseUnit: 'litre', lotCode: 'LOT-001',
      onHandQty: 40, reservedQty: 0, availableQty: 40, dispatchedQty: 0, damagedQty: 0, expiredQty: 0,
      condition: 'good', intakeMovementId: movementId, version: 1, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    });
    if (includeMovement) {
      write.set(doc(db, 'inventoryMovements', movementId), {
        movementId, batchId, orgId, warehouseId: warehouse, movementType: 'intake',
        deltaOnHand: delta, deltaReserved: 0, deltaDispatched: 0, reason: 'Stock count',
        actorUid: uid, createdAt: serverTimestamp(),
      });
    }
    return write.commit();
  };
  await assertFails(intake('lot-no-ledger', warehouseId, 40, false));
  await assertFails(intake('lot-wrong-count', warehouseId, 400));
  await assertFails(intake('lot-other-org', 'another-org-warehouse', 40));
  await assertSucceeds(intake('lot-audited', warehouseId, 40));
  const stock = (await assertSucceeds(getDoc(doc(db, 'inventoryBatches', 'lot-audited')))).data();
  if (stock?.availableQty !== 40) throw new Error('Inventory quantity was not persisted.');
  await assertSucceeds(getDoc(doc(db, 'inventoryMovements', 'intake-lot-audited')));
});
