import { after, before, test } from 'node:test';
import { readFileSync } from 'node:fs';
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';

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
  await assertFails(setDoc(ownerRef, request));

  await environment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'operationalSettings', 'global'), { citizenRequests: true, emergencySuspension: false });
  });
  await assertFails(setDoc(ownerRef, request));
  await assertFails(setDoc(doc(ownerDb, 'releaseControls', 'operations'), { institutionalApproval: true }));
  await environment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'releaseControls', 'operations'), { institutionalApproval: true });
  });
  await assertFails(setDoc(doc(otherDb, 'assistanceRequests', requestId), request));
  await assertSucceeds(setDoc(ownerRef, request));
  await assertSucceeds(getDoc(ownerRef));
  await assertFails(getDoc(doc(otherDb, 'assistanceRequests', requestId)));
  await environment.withSecurityRulesDisabled(async (context) => {
    await updateDoc(doc(context.firestore(), 'operationalSettings', 'global'), { emergencySuspension: true });
  });
  await assertFails(setDoc(doc(ownerDb, 'assistanceRequests', 'during_suspension'), { ...request, requestId: 'during_suspension' }));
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
