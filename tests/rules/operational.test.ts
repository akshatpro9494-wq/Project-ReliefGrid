import { after, before, test } from 'node:test';
import { readFileSync } from 'node:fs';
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';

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
  await assertFails(setDoc(doc(otherDb, 'assistanceRequests', requestId), request));
  await assertSucceeds(setDoc(ownerRef, request));
  await assertSucceeds(getDoc(ownerRef));
  await assertFails(getDoc(doc(otherDb, 'assistanceRequests', requestId)));
});
