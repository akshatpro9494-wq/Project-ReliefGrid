import { doc, getDocFromServer, runTransaction, serverTimestamp, type Firestore } from 'firebase/firestore';
import { computeUnmetDemand } from '../domain/inventory';
import type { Requirement } from '../domain/types';

/**
 * Genuine Cloud Firestore atomic reservation transaction with idempotency lock,
 * optimistic version bump, and capped partial reservation (min(requested, U, available)).
 */
export async function executeAtomicReservation(db: Firestore, uid: string, params: {
  idempotencyKey: string;
  allocationId: string;
  incidentId: string;
  requirementId: string;
  batchId: string;
  requestedQty: number;
  overrideJustification?: string;
}): Promise<{ reservedQty: number; remainingUnmet: number; replayed: boolean }> {
  const reqRef = doc(db, 'requirements', params.requirementId);
  const batRef = doc(db, 'inventoryBatches', params.batchId);
  let versions: [number, number] | undefined;
  const reserve = () => runTransaction(db, async (tx) => {
    const reservationRef = doc(db, 'reservations', params.allocationId);
    const [reqSnap, batSnap, reservation, proposalSnap] = await Promise.all([
      tx.get(reqRef), tx.get(batRef), tx.get(reservationRef), tx.get(doc(db, 'allocations', params.allocationId)),
    ]);
    const proposal = proposalSnap.data();
    const existing = reservation.data();
    if (existing) {
      if (existing.requirementId !== params.requirementId || existing.sourceId !== params.batchId
        || existing.idempotencyKey !== params.idempotencyKey) throw new Error('Approval does not match the stored reservation.');
      return {
        reservedQty: Number(existing.reservedQty),
        remainingUnmet: Number((reqSnap.data() as Partial<Requirement> | undefined)?.unallocatedQty ?? 0),
        replayed: true,
      };
    }
    if (!reqSnap.exists() || !batSnap.exists()) {
      throw new Error('Requirement or inventory batch not found.');
    }

    const r = reqSnap.data();
    const b = batSnap.data();
    versions = [Number(r.version), Number(b.version)];
    if (proposal && (proposal.status !== 'proposed' || proposal.incidentId !== params.incidentId
      || proposal.requirementId !== params.requirementId || proposal.sourceId !== params.batchId
      || proposal.sourceOrgId !== b.orgId)) throw new Error('The allocation proposal is unavailable.');
    if (r.incidentId !== params.incidentId || !['verified', 'revised'].includes(r.verificationStatus)
      || r.resourceId !== b.resourceId || r.baseUnit !== b.baseUnit || !['new', 'good', 'usable_minor_wear'].includes(b.condition)
      || (b.expiryIso && Date.parse(b.expiryIso) <= Date.now())) throw new Error('The lot cannot meet this requirement.');
    const currentU = computeUnmetDemand(
      Number(r.verifiedQty ?? 0),
      Number(r.deliveredQty ?? 0),
      Number(r.committedQty ?? 0)
    );
    const avail = Number(b.availableQty ?? 0);
    const reservable = Math.min(params.requestedQty, proposal?.proposedQty ?? params.requestedQty, currentU, avail);
    if (!Number.isFinite(reservable) || reservable <= 0) {
      throw new Error('409 CONFLICT: Requirement already met or batch out of stock.');
    }

    const nextC = Number(r.committedQty ?? 0) + reservable;
    const nextU = computeUnmetDemand(Number(r.verifiedQty ?? 0), Number(r.deliveredQty ?? 0), nextC);
    const nextReserved = Number(b.reservedQty ?? 0) + reservable;
    const nextAvail = Number(b.onHandQty ?? 0) - nextReserved;
    const resId = params.allocationId;

    tx.update(reqRef, {
      committedQty: nextC,
      unallocatedQty: nextU,
      lastReservationId: resId,
      version: Number(r.version ?? 1) + 1,
      updatedAt: serverTimestamp(),
    });
    tx.update(batRef, {
      reservedQty: nextReserved,
      availableQty: nextAvail,
      lastReservationId: resId,
      version: Number(b.version ?? 1) + 1,
      updatedAt: serverTimestamp(),
    });
    tx.set(reservationRef, {
      approvedByUid: uid, idempotencyKey: params.idempotencyKey, proposedQty: params.requestedQty,
      approvalReason: (params.overrideJustification ?? 'Coordinator approval').slice(0, 400),
      reservationId: resId,
      allocationId: params.allocationId,
      incidentId: params.incidentId,
      requirementId: params.requirementId,
      sourceType: 'inventory_batch',
      sourceId: params.batchId,
      sourceOrgId: String(b.orgId),
      reservedQty: reservable,
      dispatchedQty: 0,
      deliveredQty: 0,
      status: 'active',
      version: 1,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { reservedQty: reservable, remainingUnmet: nextU, replayed: false };
  });

  // Rules can reject stale cross-document totals before Firestore checks the
  // transaction preconditions. Retry only after a server read proves a race.
  for (let attempt = 0; ; attempt++) {
    try {
      return await reserve();
    } catch (error) {
      if (attempt >= 3 || !versions || !error || typeof error !== 'object'
        || !('code' in error) || error.code !== 'permission-denied') throw error;
      const [demand, stock] = await Promise.all([getDocFromServer(reqRef), getDocFromServer(batRef)]);
      if (!demand.exists() || !stock.exists()
        || (demand.data().version === versions[0] && stock.data().version === versions[1])) throw error;
    }
  }
}

