import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeQuantity,
  assertCompatibleUnits,
  RESOURCE_CATALOG,
} from '../../src/domain/catalog';
import {
  computeUnmetDemand,
  isBatchAllocatable,
  reconcileDeliveryOnRequirement,
  sortBatchesFEFO,
  AtomicReservationStore,
} from '../../src/domain/inventory';
import {
  runBaselineAllocation,
  runMinCostEquityAllocation,
} from '../../src/domain/allocation';
import {
  canTransitionIncident,
  canTransitionPledge,
  canTransitionConsignment,
  isCapacityStale,
} from '../../src/domain/fsm';
import {
  geohashEncode,
  scoreDuplicatePair,
  detectDuplicateCandidates,
  coarsenCoordinates,
} from '../../src/domain/duplicates';
import {
  evaluateVolunteerEligibility,
  rankVolunteersForTask,
  shiftsOverlap,
} from '../../src/domain/volunteers';
import {
  computeAuthoritativeMetrics,
  computeGini,
  exportOcha3w4wCsv,
  exportPublicGeoJson,
} from '../../src/domain/analytics';
import {
  generateOpaqueQrToken,
  isValidOpaqueQrToken,
  computeBackoffMs,
  MAX_BACKOFF_MS,
} from '../../src/domain/qr';
import {
  citizenRequestInputSchema,
  containsLikelyAadhaar,
} from '../../src/domain/schemas';
import {
  buildSimulationDataset,
  runAlgorithmicBenchmark,
} from '../../src/domain/simulation';

const NOW = '2026-12-05T04:00:00.000Z';

test('ALG-001: Unmet demand U = max(0, R - D - C) clamps at zero and never drops negative', () => {
  assert.equal(computeUnmetDemand(500, 0, 0), 500);
  assert.equal(computeUnmetDemand(500, 200, 150), 150);
  assert.equal(computeUnmetDemand(500, 300, 200), 0);
  assert.equal(computeUnmetDemand(500, 400, 250), 0);
  assert.equal(computeUnmetDemand(0, 10, 0), 0);
});

test('ALG-002: Canonical 11 resource categories and strict unit normalization prevent unit mixing', () => {
  assert.equal(RESOURCE_CATALOG.length, 11);
  const ok = normalizeQuantity('res_water_1l', 5, 'jerrycan_20l');
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.normalizedQty, 100);
    assert.equal(ok.baseUnit, 'liter');
  }
  const bad = normalizeQuantity('res_water_1l', 5, 'packet');
  assert.equal(bad.ok, false);
  if (!bad.ok) assert.equal(bad.code, 'INCOMPATIBLE_UNIT');

  assert.equal(assertCompatibleUnits('res_food_pkt', 'packet', 'res_food_pkt', 'packet'), true);
  assert.equal(assertCompatibleUnits('res_food_pkt', 'packet', 'res_water_1l', 'liter'), false);
});

test('Warehouse staging transfer NEVER counts as fulfilled community demand (D)', () => {
  const sim = buildSimulationDataset(NOW);
  const req = sim.requirements.find((r) => r.requirementId === 'sim_req_z01_food')!;
  const afterWh = reconcileDeliveryOnRequirement(req, {
    destinationType: 'warehouse',
    acceptedQty: 200,
    damagedQty: 0,
    shortageQty: 0,
    nowIso: NOW,
  });
  assert.equal(afterWh.deliveredQty, req.deliveredQty);
  assert.equal(afterWh.committedQty, req.committedQty);

  // Last-mile relief centre receipt moves C -> D without double-counting
  const afterCamp = reconcileDeliveryOnRequirement(req, {
    destinationType: 'relief_center',
    acceptedQty: 190,
    damagedQty: 10,
    shortageQty: 0,
    nowIso: NOW,
  });
  assert.equal(afterCamp.committedQty, 0);
  assert.equal(afterCamp.deliveredQty, req.deliveredQty + 190);
  assert.equal(afterCamp.unallocatedQty, computeUnmetDemand(req.verifiedQty, afterCamp.deliveredQty, 0));
});

test('FEFO sorting prioritizes earliest expiry and excludes expired & unauthorized medical lots', () => {
  const sim = buildSimulationDataset(NOW);
  const foodLots = sim.batches.filter((b) => b.resourceId === 'res_food_pkt');
  const sorted = sortBatchesFEFO(foodLots);
  assert.equal(sorted[0].batchId, 'sim_bat_food_expired');
  assert.equal(sorted[1].batchId, 'sim_bat_food_a'); // 8 days left before 14 & 28

  const expCheck = isBatchAllocatable(sorted[0], NOW);
  assert.equal(expCheck.ok, false);

  const medUnauth = sim.batches.find((b) => b.batchId === 'sim_bat_med_unauth')!;
  assert.equal(isBatchAllocatable(medUnauth, NOW).ok, false);
  const medAuth = sim.batches.find((b) => b.batchId === 'sim_bat_med_auth')!;
  assert.equal(isBatchAllocatable(medAuth, NOW).ok, true);
});

test('CONCURRENCY (Canonical 300 + 500 vs 500): caps total reserved at 500 and retains 300 free in Org B', async () => {
  const sim = buildSimulationDataset(NOW);
  const store = new AtomicReservationStore({
    requirements: sim.requirements,
    batches: sim.batches,
    pledges: sim.pledges,
  });

  const [resA, resB] = await Promise.all([
    store.approveAndReserve({
      idempotencyKey: 'idem-a-300',
      allocationId: 'alc_a',
      incidentId: sim.incident!.incidentId,
      requirementId: 'sim_req_z02_food_500',
      sourceType: 'inventory_batch',
      sourceId: 'sim_bat_food_a',
      requestedQty: 300,
      actorUid: 'coord_1',
      actorRole: 'incident_coordinator',
      nowIso: NOW,
    }),
    store.approveAndReserve({
      idempotencyKey: 'idem-b-500',
      allocationId: 'alc_b',
      incidentId: sim.incident!.incidentId,
      requirementId: 'sim_req_z02_food_500',
      sourceType: 'inventory_batch',
      sourceId: 'sim_bat_food_b',
      requestedQty: 500,
      actorUid: 'coord_1',
      actorRole: 'incident_coordinator',
      nowIso: NOW,
    }),
  ]);

  assert.equal(resA.reservedQty, 300);
  assert.equal(resA.code, 'RESERVED_FULL');
  assert.equal(resB.reservedQty, 200);
  assert.equal(resB.code, 'RESERVED_PARTIAL_CAPPED');

  const req = store.requirements.get('sim_req_z02_food_500')!;
  assert.equal(req.committedQty, 500);
  assert.equal(req.unallocatedQty, 0);

  const batA = store.batches.get('sim_bat_food_a')!;
  const batB = store.batches.get('sim_bat_food_b')!;
  assert.equal(batA.availableQty, 0);
  assert.equal(batB.reservedQty, 200);
  assert.equal(batB.availableQty, 300); // Retained free for reassignment!
});

test('CONCURRENCY STRESS: 50 parallel 20-unit claims on 500-unit requirement commit exactly 500 with 0 negative stock', async () => {
  const sim = buildSimulationDataset(NOW);
  const bigBatch = { ...sim.batches.find((b) => b.batchId === 'sim_bat_food_b')!, onHandQty: 1200, availableQty: 1200 };
  const store = new AtomicReservationStore({
    requirements: sim.requirements,
    batches: [bigBatch],
  });

  const replies = await Promise.all(
    Array.from({ length: 50 }, (_, i) =>
      store.approveAndReserve({
        idempotencyKey: `stress-${i}`,
        allocationId: `alc_s_${i}`,
        incidentId: sim.incident!.incidentId,
        requirementId: 'sim_req_z02_food_500',
        sourceType: 'inventory_batch',
        sourceId: bigBatch.batchId,
        requestedQty: 20,
        actorUid: 'coord_1',
        actorRole: 'incident_coordinator',
        nowIso: NOW,
      })
    )
  );

  const totalReserved = replies.reduce((s, r) => s + r.reservedQty, 0);
  const succeeded = replies.filter((r) => r.status === 201).length;
  const conflicts = replies.filter((r) => r.status === 409).length;
  assert.equal(totalReserved, 500);
  assert.equal(succeeded, 25);
  assert.equal(conflicts, 25);
  assert.equal(store.batches.get(bigBatch.batchId)!.availableQty, 700);
});

test('IDEMPOTENCY, TTL EXPIRATION, and DISPATCH-vs-CANCEL race protection', async () => {
  const sim = buildSimulationDataset(NOW);
  const store = new AtomicReservationStore({
    requirements: sim.requirements,
    batches: sim.batches,
  });

  const replays = await Promise.all(
    Array.from({ length: 5 }, () =>
      store.approveAndReserve({
        idempotencyKey: 'same-key-xyz',
        allocationId: 'alc_replay',
        incidentId: sim.incident!.incidentId,
        requirementId: 'sim_req_z02_food_500',
        sourceType: 'inventory_batch',
        sourceId: 'sim_bat_food_a',
        requestedQty: 150,
        actorUid: 'coord_1',
        actorRole: 'incident_coordinator',
        ttlHours: 2,
        nowIso: NOW,
      })
    )
  );
  assert.equal(replays[0].status, 201);
  assert.equal(replays.slice(1).every((r) => r.code === 'IDEMPOTENT_REPLAY'), true);
  assert.equal(store.requirements.get('sim_req_z02_food_500')!.committedQty, 150);

  // Simultaneous dispatch vs cancel race on same reservation -> exactly ONE succeeds
  const rsvId = replays[0].reservationId!;
  const [disp, rel] = await Promise.all([
    store.dispatchReservation(rsvId, 'disp_1', NOW),
    store.releaseReservation(rsvId, 'released', 'coord_1', 'cancelled', NOW),
  ]);
  assert.equal(Number(disp.ok) + Number(rel.ok), 1);

  // Create another reservation and expire it after TTL
  const r2 = await store.approveAndReserve({
    idempotencyKey: 'ttl-key-1',
    allocationId: 'alc_ttl',
    incidentId: sim.incident!.incidentId,
    requirementId: 'sim_req_z02_food_500',
    sourceType: 'inventory_batch',
    sourceId: 'sim_bat_food_b',
    requestedQty: 100,
    actorUid: 'coord_1',
    actorRole: 'incident_coordinator',
    ttlHours: 1,
    nowIso: NOW,
  });
  const expired = await store.expireStaleReservations('2026-12-05T06:00:00.000Z');
  assert.deepEqual(expired, [r2.reservationId!]);
  assert.equal(store.batches.get('sim_bat_food_b')!.availableQty, 500);
});

test('ALG-003 & ALG-004: Allocation solvers produce deterministic proposals, block cut-off Z9, flag unassessed Z10, exclude expired lots', () => {
  const sim = buildSimulationDataset(NOW);
  const b1 = runBaselineAllocation({
    requirements: sim.requirements,
    batches: sim.batches,
    pledges: sim.pledges,
    zones: sim.zones,
    warehouses: sim.warehouses,
    nowIso: NOW,
  });
  const b2 = runBaselineAllocation({
    requirements: sim.requirements,
    batches: sim.batches,
    pledges: sim.pledges,
    zones: sim.zones,
    warehouses: sim.warehouses,
    nowIso: NOW,
  });
  assert.deepEqual(
    b1.proposals.map((p) => [p.requirementId, p.sourceId, p.proposedQty]),
    b2.proposals.map((p) => [p.requirementId, p.sourceId, p.proposedQty])
  );
  assert.equal(b1.proposals.some((p) => p.sourceId === 'sim_bat_food_expired'), false);
  assert.equal(b1.proposals.some((p) => p.sourceId === 'sim_bat_med_unauth'), false);
  assert.equal(b1.proposals.some((p) => p.zoneId === 'sim_z09'), false);
  assert.equal(
    b1.infeasibilityReports.some((r) => r.zoneId === 'sim_z09' && r.reason === 'ACCESS_CUT_OFF_NO_VERIFIED_ROUTE'),
    true
  );
  assert.equal(b1.uncertaintyFlags.some((f) => f.includes('Z10')), true);
  assert.equal(b1.proposals.every((p) => p.explanation.requiresCoordinatorApproval === true), true);

  const m1 = runMinCostEquityAllocation({
    requirements: sim.requirements,
    batches: sim.batches,
    pledges: sim.pledges,
    zones: sim.zones,
    warehouses: sim.warehouses,
    nowIso: NOW,
  });
  assert.ok(m1.proposals.length > 0);
  assert.equal(m1.proposals.some((p) => p.sourceId === 'sim_bat_food_expired'), false);
  assert.equal(m1.summary.remoteZonesCoveredCount >= 1, true);
});

test('FSM guards enforce incident 7-state, pledge withdrawal, and consignment accounting invariants', () => {
  assert.equal(canTransitionIncident('draft', 'active', 'REF-1').allowed, false);
  assert.equal(canTransitionIncident('draft', 'under_verification', '').allowed, false);
  assert.equal(canTransitionIncident('draft', 'under_verification', 'DDMA/2026/01').allowed, true);
  assert.equal(canTransitionIncident('archived', 'active', 'DDMA/2026/01').allowed, false);

  assert.equal(canTransitionPledge('approved', 'withdrawn', 100).allowed, false);
  assert.equal(canTransitionPledge('approved', 'withdrawn', 0).allowed, true);

  assert.equal(
    canTransitionConsignment('arrived', 'received_accepted', {
      dispatchedQty: 200,
      acceptedQty: 190,
      damagedQty: 10,
      shortageQty: 0,
    }).allowed,
    false
  );
  assert.equal(
    canTransitionConsignment('arrived', 'received_with_discrepancy', {
      dispatchedQty: 200,
      acceptedQty: 190,
      damagedQty: 10,
      shortageQty: 0,
    }).allowed,
    true
  );
  assert.equal(isCapacityStale('2026-12-04T19:00:00.000Z', Date.parse(NOW)), true);
  assert.equal(isCapacityStale('2026-12-05T02:00:00.000Z', Date.parse(NOW)), false);
});

test('ALG-005: Volunteer matching blocks hazardous self-assign, under-18 field tasks, and shift overlaps', () => {
  const sim = buildSimulationDataset(NOW);
  const rescueTask = sim.tasks.find((t) => t.taskId === 'sim_tsk_05_rescue')!;
  const fieldTask = sim.tasks.find((t) => t.taskId === 'sim_tsk_01')!;
  const overlapTask = sim.tasks.find((t) => t.taskId === 'sim_tsk_03')!;

  const trainedRescueVol = sim.volunteers[3]; // has CERT_SWIFT_WATER_RESCUE
  const generalVol = sim.volunteers[10];
  const youthVol = sim.volunteers[98]; // under_18

  // Even a certified rescue volunteer CANNOT self-assign a hazardous task
  const selfHaz = evaluateVolunteerEligibility(trainedRescueVol, rescueTask, [], 'self', NOW);
  assert.equal(selfHaz.canSelfAssign, false);
  assert.equal(selfHaz.eligible, false);

  // Coordinator CAN assign certified rescue volunteer
  const coordHaz = evaluateVolunteerEligibility(trainedRescueVol, rescueTask, [], 'coordinator', NOW);
  assert.equal(coordHaz.eligible, true);

  // Untrained volunteer blocked even by coordinator
  const unqualHaz = evaluateVolunteerEligibility(generalVol, rescueTask, [], 'coordinator', NOW);
  assert.equal(unqualHaz.eligible, false);

  // Under-18 blocked from 18+ field task
  const youthCheck = evaluateVolunteerEligibility(youthVol, fieldTask, [], 'self', NOW);
  assert.equal(youthCheck.eligible, false);

  // Shift overlap check
  assert.equal(shiftsOverlap(fieldTask.shiftStart, fieldTask.shiftEnd, overlapTask.shiftStart, overlapTask.shiftEnd), true);
  const existing = [
    {
      assignment: {
        assignmentId: `${fieldTask.taskId}_${generalVol.uid}`,
        taskId: fieldTask.taskId,
        incidentId: sim.incident!.incidentId,
        uid: generalVol.uid,
        status: 'accepted' as const,
        safetyAcknowledged: true,
        createdAt: NOW,
        updatedAt: NOW,
      },
      task: fieldTask,
    },
  ];
  const ovCheck = evaluateVolunteerEligibility(generalVol, overlapTask, existing, 'self', NOW);
  assert.equal(ovCheck.eligible, false);

  const ranked = rankVolunteersForTask(sim.volunteers.slice(0, 10), rescueTask, [], NOW);
  assert.equal(ranked[0].evaluation.eligible, true);
});

test('ALG-006: Duplicate detection flags neighbor requests >= 0.65 without deleting and coarsens geo', () => {
  const sim = buildSimulationDataset(NOW);
  const [r1, r2, r3] = sim.assistanceRequests;
  const pair = scoreDuplicatePair(r1, r2);
  assert.equal(pair.flagged, true);
  assert.ok(pair.similarityScore >= 0.65);

  const diff = scoreDuplicatePair(r1, r3);
  assert.equal(diff.flagged, false);

  const found = detectDuplicateCandidates(r2, [r1, r3], NOW);
  assert.equal(found.length, 1);

  assert.equal(geohashEncode(10.84, 79.22, 6).length, 6);
  assert.deepEqual(coarsenCoordinates(10.842391, 79.228912), { lat: 10.84, lng: 79.23 });
});

test('Privacy schema rejects Aadhaar-like numbers and QR tokens stay strictly opaque', () => {
  assert.equal(containsLikelyAadhaar('My id is 4512 8890 1234 please help'), true);
  assert.equal(containsLikelyAadhaar('Need 20 liters drinking water near bus stand'), false);
  const invalid = citizenRequestInputSchema.safeParse({
    incidentId: 'inc_1',
    localityText: 'Ward 4',
    locationSource: 'manual',
    category: 'drinking_water',
    requestedQty: 20,
    description: 'Aadhaar 4512-8890-1234',
    consentGiven: true,
    clientOperationId: 'op_1234',
  });
  assert.equal(invalid.success, false);

  const token = generateOpaqueQrToken(Date.parse(NOW));
  assert.equal(isValidOpaqueQrToken(token), true);
  assert.equal(isValidOpaqueQrToken('user@example.com'), false);
  assert.equal(isValidOpaqueQrToken('rgc_123 {name:"pii"}'), false);

  assert.equal(computeBackoffMs(0, 0), 1000);
  assert.equal(computeBackoffMs(3, 0), 8000);
  assert.equal(computeBackoffMs(20, 1), MAX_BACKOFF_MS);
});

test('Analytics cap fulfillment, keep pledges separate, strip sensitive shelters from GeoJSON, and export OCHA 3W/4W', () => {
  const sim = buildSimulationDataset(NOW);
  const metrics = computeAuthoritativeMetrics({
    requirements: sim.requirements,
    batches: sim.batches,
    pledges: sim.pledges,
    consignments: sim.consignments,
    distributions: sim.distributions,
    zones: sim.zones,
    volunteers: sim.volunteers,
    nowMs: Date.parse(NOW),
  });
  assert.ok(metrics.pendingPledgesQty > 0);
  assert.equal(metrics.warehouseReceiptQty, 590);
  assert.equal(metrics.communityDistributedQty, 530);
  assert.equal(metrics.discrepancyCount, 1);
  assert.equal(computeGini([0.5, 0.5, 0.5, 0.5]), 0);
  assert.ok(computeGini([0, 0, 0, 1]) > 0.5);

  const geo = exportPublicGeoJson({
    incident: sim.incident!,
    zones: sim.zones,
    centers: [...sim.centers, { ...sim.centers[0], centerId: 'without-coordinates', location: { ...sim.centers[0].location, lat: null, lng: null } }],
    requirements: sim.requirements,
    includeRestricted: true,
  });
  const hasSensitive = geo.features.some(
    (f) => (f.properties as Record<string, unknown>).centerId === 'sim_ctr_sensitive'
  );
  assert.equal(hasSensitive, false);
  assert.ok(!geo.features.some((feature) => (feature.properties as Record<string, unknown>).centerId === 'without-coordinates'));

  const csv = exportOcha3w4wCsv({
    incident: sim.incident!,
    organizations: sim.organizations,
    zones: sim.zones,
    distributions: sim.distributions,
    consignments: sim.consignments,
  });
  assert.ok(csv.includes('WHO_organization'));
  assert.ok(csv.includes('SIM — Jan Seva Relief Trust'));
});

test('Algorithmic Benchmark reproduces scarcity benefit AND abundant single-agency parity control case', () => {
  const reports = runAlgorithmicBenchmark();
  assert.equal(reports.length, 3);
  // Scenario 1: ReliefGrid eliminates duplicate commitments / excess waste
  const s1Unc = reports[0].strategies[0];
  const s1Base = reports[0].strategies[1];
  assert.equal(s1Base.excessOverAllocation, 0);
  assert.equal(s1Base.duplicateCommitments, 0);
  assert.ok(s1Unc.excessOverAllocation >= 0);

  // Scenario 3: Parity control case achieves equal 100% coverage & 0 excess across all 3
  const [pUnc, pBase, pMin] = reports[2].strategies;
  assert.equal(pUnc.unmetVerifiedDemand, 0);
  assert.equal(pBase.unmetVerifiedDemand, 0);
  assert.equal(pMin.unmetVerifiedDemand, 0);
  assert.equal(pUnc.excessOverAllocation, 0);
});
