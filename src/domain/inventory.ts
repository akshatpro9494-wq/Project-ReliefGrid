import { CATALOG_BY_ID } from './catalog';
import type {
  AuditLogEntry,
  InventoryBatch,
  InventoryMovement,
  Pledge,
  Requirement,
  Reservation,
} from './types';

/**
 * ALG-001 Core Unmet-Demand Accounting Invariant:
 * U = max(0, R - D - C)
 * - R: verifiedQty (coordinator-verified requirement in canonical baseUnit)
 * - D: deliveredQty (accepted last-mile deliveries / distributions; excludes warehouse staging transfers & pledges)
 * - C: committedQty (active reservations not yet delivered)
 */
export function computeUnmetDemand(
  verifiedQty: number,
  deliveredQty: number,
  committedQty: number
): number {
  const r = Math.max(0, Number.isFinite(verifiedQty) ? verifiedQty : 0);
  const d = Math.max(0, Number.isFinite(deliveredQty) ? deliveredQty : 0);
  const c = Math.max(0, Number.isFinite(committedQty) ? committedQty : 0);
  return Math.max(0, Math.round((r - d - c) * 1000) / 1000);
}

export function isBatchExpired(
  expiryDate: string | null,
  referenceIso: string,
  minShelfBufferDays = 0
): boolean {
  if (!expiryDate) return false;
  const expMs = Date.parse(expiryDate);
  const refMs = Date.parse(referenceIso);
  if (Number.isNaN(expMs) || Number.isNaN(refMs)) return false;
  const bufferMs = Math.max(0, minShelfBufferDays) * 86400000;
  return expMs < refMs + bufferMs;
}

export function isBatchAllocatable(
  batch: InventoryBatch,
  referenceIso: string,
  minShelfBufferDays = 0
): { ok: boolean; reason?: string } {
  if (batch.availableQty <= 0) {
    return { ok: false, reason: 'NO_AVAILABLE_STOCK' };
  }
  if (batch.availableQty !== batch.onHandQty - batch.reservedQty) {
    return { ok: false, reason: 'INVENTORY_BALANCE_INVARIANT_VIOLATION' };
  }
  if (batch.condition === 'damaged' || batch.condition === 'expired') {
    return { ok: false, reason: `UNSUITABLE_CONDITION_${batch.condition.toUpperCase()}` };
  }
  if (isBatchExpired(batch.expiryDate, referenceIso, minShelfBufferDays)) {
    return { ok: false, reason: 'BATCH_EXPIRED_OR_BELOW_SHELF_BUFFER' };
  }
  const cat = CATALOG_BY_ID[batch.resourceId];
  if (cat?.requiresMedicalAuth && !batch.medicalAuthorized) {
    return { ok: false, reason: 'MEDICAL_AUTHORIZATION_REQUIRED' };
  }
  return { ok: true };
}

/**
 * FEFO (First-Expiry-First-Out) deterministic comparator.
 */
export function sortBatchesFEFO(batches: InventoryBatch[]): InventoryBatch[] {
  return [...batches].sort((a, b) => {
    const aExp = a.expiryDate ? Date.parse(a.expiryDate) : Number.POSITIVE_INFINITY;
    const bExp = b.expiryDate ? Date.parse(b.expiryDate) : Number.POSITIVE_INFINITY;
    if (aExp !== bExp) return aExp - bExp;
    return a.batchId.localeCompare(b.batchId);
  });
}

/**
 * Strictly separates warehouse receipt from last-mile community distribution
 * and guarantees zero double-counting between C and D.
 */
export function reconcileDeliveryOnRequirement(
  req: Requirement,
  params: {
    destinationType: 'warehouse' | 'relief_center' | 'distribution_point';
    acceptedQty: number;
    damagedQty: number;
    shortageQty: number;
    nowIso: string;
  }
): Requirement {
  const { destinationType, acceptedQty, damagedQty, shortageQty, nowIso } = params;
  // Warehouse-to-warehouse transfer NEVER counts as fulfilled community demand (D)
  if (destinationType === 'warehouse') {
    return { ...req, lastUpdatedAt: nowIso };
  }
  const releasedFromCommitment = Math.min(req.committedQty, acceptedQty + damagedQty + shortageQty);
  const nextC = Math.max(0, Math.round((req.committedQty - releasedFromCommitment) * 1000) / 1000);
  const nextD = Math.round((req.deliveredQty + acceptedQty) * 1000) / 1000;
  const nextU = computeUnmetDemand(req.verifiedQty, nextD, nextC);
  return {
    ...req,
    committedQty: nextC,
    deliveredQty: nextD,
    unallocatedQty: nextU,
    version: req.version + 1,
    lastUpdatedAt: nowIso,
  };
}

export interface ReserveRequest {
  idempotencyKey: string;
  allocationId: string;
  incidentId: string;
  requirementId: string;
  sourceType: 'inventory_batch' | 'pledge';
  sourceId: string;
  requestedQty: number;
  actorUid: string;
  actorRole: string;
  overrideJustification?: string;
  ttlHours?: number;
  nowIso?: string;
}

export interface ReserveResponse {
  status: 201 | 200 | 409 | 400;
  code:
    | 'RESERVED_FULL'
    | 'RESERVED_PARTIAL_CAPPED'
    | 'IDEMPOTENT_REPLAY'
    | 'REQUIREMENT_ALREADY_MET_OR_OUT_OF_STOCK'
    | 'INVALID_SOURCE_OR_UNIT';
  reservedQty: number;
  requestedQty: number;
  remainingUnmet: number;
  remainingSourceAvailable: number;
  reservationId?: string;
  message: string;
}

/**
 * Concurrency-safe deterministic atomic reservation engine implementing:
 * - Idempotency-Key deduplication
 * - Optimistic version incrementing
 * - Capped partial reservation: min(requested, U_current, sourceAvailable_current)
 * - Zero negative inventory & zero over-allocation
 * - Reservation TTL expiration release
 * - Simultaneous dispatch vs cancel race protection
 */
export class AtomicReservationStore {
  requirements = new Map<string, Requirement>();
  batches = new Map<string, InventoryBatch>();
  pledges = new Map<string, Pledge>();
  reservations = new Map<string, Reservation>();
  movements: InventoryMovement[] = [];
  auditLogs: AuditLogEntry[] = [];
  private idempotency = new Map<string, ReserveResponse>();
  private lockChain: Promise<unknown> = Promise.resolve();
  private seq = 0;

  constructor(seed: {
    requirements: Requirement[];
    batches: InventoryBatch[];
    pledges?: Pledge[];
    reservations?: Reservation[];
  }) {
    for (const r of seed.requirements) this.requirements.set(r.requirementId, { ...r });
    for (const b of seed.batches) this.batches.set(b.batchId, { ...b });
    for (const p of seed.pledges ?? []) this.pledges.set(p.pledgeId, { ...p });
    for (const rv of seed.reservations ?? []) this.reservations.set(rv.reservationId, { ...rv });
  }

  private runSerialized<T>(fn: () => T): Promise<T> {
    const next = this.lockChain.then(() => fn());
    this.lockChain = next.catch(() => undefined);
    return next;
  }

  approveAndReserve(input: ReserveRequest): Promise<ReserveResponse> {
    return this.runSerialized(() => this.approveAndReserveSync(input));
  }

  approveAndReserveSync(input: ReserveRequest): ReserveResponse {
    const existingReply = this.idempotency.get(input.idempotencyKey);
    if (existingReply) {
      return { ...existingReply, status: 200, code: 'IDEMPOTENT_REPLAY' };
    }

    const nowIso = input.nowIso ?? new Date().toISOString();
    const req = this.requirements.get(input.requirementId);
    if (!req || req.incidentId !== input.incidentId || req.verificationStatus !== 'verified') {
      return {
        status: 400,
        code: 'INVALID_SOURCE_OR_UNIT',
        reservedQty: 0,
        requestedQty: input.requestedQty,
        remainingUnmet: req?.unallocatedQty ?? 0,
        remainingSourceAvailable: 0,
        message: 'Target requirement is missing, wrong incident, or not verified.',
      };
    }

    if (!Number.isFinite(input.requestedQty) || input.requestedQty <= 0) {
      return {
        status: 400,
        code: 'INVALID_SOURCE_OR_UNIT',
        reservedQty: 0,
        requestedQty: input.requestedQty,
        remainingUnmet: req.unallocatedQty,
        remainingSourceAvailable: 0,
        message: 'Requested quantity must be positive.',
      };
    }

    const currentU = computeUnmetDemand(req.verifiedQty, req.deliveredQty, req.committedQty);

    if (input.sourceType === 'inventory_batch') {
      const batch = this.batches.get(input.sourceId);
      if (!batch || batch.resourceId !== req.resourceId || batch.baseUnit !== req.baseUnit) {
        return {
          status: 400,
          code: 'INVALID_SOURCE_OR_UNIT',
          reservedQty: 0,
          requestedQty: input.requestedQty,
          remainingUnmet: currentU,
          remainingSourceAvailable: batch?.availableQty ?? 0,
          message: 'Inventory batch missing or incompatible resource/unit.',
        };
      }
      const check = isBatchAllocatable(batch, nowIso, 0);
      const sourceAvail = check.ok ? batch.availableQty : 0;
      const reservable = Math.min(input.requestedQty, currentU, sourceAvail);

      if (reservable <= 0) {
        const res: ReserveResponse = {
          status: 409,
          code: 'REQUIREMENT_ALREADY_MET_OR_OUT_OF_STOCK',
          reservedQty: 0,
          requestedQty: input.requestedQty,
          remainingUnmet: currentU,
          remainingSourceAvailable: batch.availableQty,
          message:
            currentU <= 0
              ? 'Requirement is already fully committed or fulfilled (U = 0).'
              : `Batch unavailable (${check.reason ?? 'OUT_OF_STOCK'}).`,
        };
        this.idempotency.set(input.idempotencyKey, res);
        return res;
      }

      const nextReserved = Math.round((batch.reservedQty + reservable) * 1000) / 1000;
      const nextAvail = Math.round((batch.onHandQty - nextReserved) * 1000) / 1000;
      const nextC = Math.round((req.committedQty + reservable) * 1000) / 1000;
      const nextU = computeUnmetDemand(req.verifiedQty, req.deliveredQty, nextC);

      const reservationId = `rsv_${++this.seq}_${input.allocationId}`;
      const expiresAt = new Date(
        Date.parse(nowIso) + (input.ttlHours ?? 24) * 3600000
      ).toISOString();

      this.batches.set(batch.batchId, {
        ...batch,
        reservedQty: nextReserved,
        availableQty: nextAvail,
        version: batch.version + 1,
        updatedAt: nowIso,
      });

      this.requirements.set(req.requirementId, {
        ...req,
        committedQty: nextC,
        unallocatedQty: nextU,
        version: req.version + 1,
        lastUpdatedAt: nowIso,
      });

      this.reservations.set(reservationId, {
        reservationId,
        allocationId: input.allocationId,
        incidentId: input.incidentId,
        requirementId: req.requirementId,
        sourceType: 'inventory_batch',
        sourceId: batch.batchId,
        sourceOrgId: batch.orgId,
        reservedQty: reservable,
        dispatchedQty: 0,
        deliveredQty: 0,
        status: 'active',
        expiresAt,
        version: 1,
        createdAt: nowIso,
      });

      this.movements.push({
        movementId: `mov_${++this.seq}`,
        batchId: batch.batchId,
        warehouseId: batch.warehouseId,
        orgId: batch.orgId,
        movementType: 'reserve',
        deltaOnHand: 0,
        deltaReserved: reservable,
        deltaDispatched: 0,
        referenceType: 'reservation',
        referenceId: reservationId,
        reason: `Atomic reservation for ${req.requirementId}`,
        actorUid: input.actorUid,
        createdAt: nowIso,
      });

      this.auditLogs.push({
        auditId: `aud_${++this.seq}`,
        actorUid: input.actorUid,
        actorRole: input.actorRole,
        action: 'allocation.approved_reserved',
        targetCollection: 'reservations',
        targetId: reservationId,
        incidentId: input.incidentId,
        orgId: batch.orgId,
        reason: input.overrideJustification,
        summary: `Reserved ${reservable}/${input.requestedQty} ${req.baseUnit} from ${batch.lotCode} (remaining U=${nextU}, batch avail=${nextAvail}).`,
        createdAt: nowIso,
      });

      const response: ReserveResponse = {
        status: 201,
        code: reservable < input.requestedQty ? 'RESERVED_PARTIAL_CAPPED' : 'RESERVED_FULL',
        reservedQty: reservable,
        requestedQty: input.requestedQty,
        remainingUnmet: nextU,
        remainingSourceAvailable: nextAvail,
        reservationId,
        message:
          reservable < input.requestedQty
            ? `Capped at ${reservable} ${req.baseUnit} (remaining unmet demand). ${nextAvail} ${req.baseUnit} retained free in ${batch.lotCode}.`
            : `Reserved full ${reservable} ${req.baseUnit} from ${batch.lotCode}.`,
      };
      this.idempotency.set(input.idempotencyKey, response);
      return response;
    }

    // Pledge reservation path (must be approved AND physically verified)
    const pledge = this.pledges.get(input.sourceId);
    if (
      !pledge ||
      pledge.resourceId !== req.resourceId ||
      pledge.baseUnit !== req.baseUnit ||
      !pledge.verifiedPhysically ||
      (pledge.status !== 'approved' && pledge.status !== 'partially_committed')
    ) {
      return {
        status: 400,
        code: 'INVALID_SOURCE_OR_UNIT',
        reservedQty: 0,
        requestedQty: input.requestedQty,
        remainingUnmet: currentU,
        remainingSourceAvailable: 0,
        message: 'Pledge must be approved, physically verified, and unit-compatible before reserving.',
      };
    }

    const uncommitted = Math.max(0, pledge.normalizedQty - pledge.committedQty);
    const reservable = Math.min(input.requestedQty, currentU, uncommitted);
    if (reservable <= 0) {
      const res: ReserveResponse = {
        status: 409,
        code: 'REQUIREMENT_ALREADY_MET_OR_OUT_OF_STOCK',
        reservedQty: 0,
        requestedQty: input.requestedQty,
        remainingUnmet: currentU,
        remainingSourceAvailable: uncommitted,
        message: 'Requirement already met or pledge fully committed.',
      };
      this.idempotency.set(input.idempotencyKey, res);
      return res;
    }

    const nextPledgeCommitted = pledge.committedQty + reservable;
    const nextUncommitted = pledge.normalizedQty - nextPledgeCommitted;
    const nextC = req.committedQty + reservable;
    const nextU = computeUnmetDemand(req.verifiedQty, req.deliveredQty, nextC);
    const reservationId = `rsv_${++this.seq}_${input.allocationId}`;

    this.pledges.set(pledge.pledgeId, {
      ...pledge,
      committedQty: nextPledgeCommitted,
      status: nextUncommitted === 0 ? 'fully_committed' : 'partially_committed',
      version: pledge.version + 1,
    });
    this.requirements.set(req.requirementId, {
      ...req,
      committedQty: nextC,
      unallocatedQty: nextU,
      version: req.version + 1,
      lastUpdatedAt: nowIso,
    });
    this.reservations.set(reservationId, {
      reservationId,
      allocationId: input.allocationId,
      incidentId: input.incidentId,
      requirementId: req.requirementId,
      sourceType: 'pledge',
      sourceId: pledge.pledgeId,
      sourceOrgId: pledge.supplierOrgId ?? pledge.supplierUid,
      reservedQty: reservable,
      dispatchedQty: 0,
      deliveredQty: 0,
      status: 'active',
      expiresAt: new Date(Date.parse(nowIso) + (input.ttlHours ?? 24) * 3600000).toISOString(),
      version: 1,
      createdAt: nowIso,
    });

    const response: ReserveResponse = {
      status: 201,
      code: reservable < input.requestedQty ? 'RESERVED_PARTIAL_CAPPED' : 'RESERVED_FULL',
      reservedQty: reservable,
      requestedQty: input.requestedQty,
      remainingUnmet: nextU,
      remainingSourceAvailable: nextUncommitted,
      reservationId,
      message: `Committed ${reservable} ${req.baseUnit} from pledge ${pledge.pledgeId}.`,
    };
    this.idempotency.set(input.idempotencyKey, response);
    return response;
  }

  dispatchReservation(reservationId: string, actorUid: string, nowIso = new Date().toISOString()): Promise<{ ok: boolean; reason?: string }> {
    return this.runSerialized(() => {
      const rv = this.reservations.get(reservationId);
      if (!rv || rv.status !== 'active') {
        return { ok: false, reason: `Reservation not active (status=${rv?.status ?? 'missing'}).` };
      }
      if (rv.sourceType === 'inventory_batch') {
        const batch = this.batches.get(rv.sourceId);
        if (!batch || batch.reservedQty < rv.reservedQty || batch.onHandQty < rv.reservedQty) {
          return { ok: false, reason: 'Batch stock mismatch during dispatch.' };
        }
        const nextOnHand = batch.onHandQty - rv.reservedQty;
        const nextReserved = batch.reservedQty - rv.reservedQty;
        this.batches.set(batch.batchId, {
          ...batch,
          onHandQty: nextOnHand,
          reservedQty: nextReserved,
          availableQty: nextOnHand - nextReserved,
          dispatchedQty: batch.dispatchedQty + rv.reservedQty,
          version: batch.version + 1,
          updatedAt: nowIso,
        });
      }
      this.reservations.set(reservationId, {
        ...rv,
        dispatchedQty: rv.reservedQty,
        status: 'completed',
        version: rv.version + 1,
      });
      this.auditLogs.push({
        auditId: `aud_${++this.seq}`,
        actorUid,
        actorRole: 'dispatcher',
        action: 'reservation.dispatched',
        targetCollection: 'reservations',
        targetId: reservationId,
        incidentId: rv.incidentId,
        summary: `Dispatched ${rv.reservedQty} units.`,
        createdAt: nowIso,
      });
      return { ok: true };
    });
  }

  releaseReservation(
    reservationId: string,
    mode: 'released' | 'expired',
    actorUid: string,
    reason: string,
    nowIso = new Date().toISOString()
  ): Promise<{ ok: boolean; reason?: string }> {
    return this.runSerialized(() => {
      const rv = this.reservations.get(reservationId);
      if (!rv || rv.status !== 'active') {
        return { ok: false, reason: `Cannot release reservation in status '${rv?.status ?? 'missing'}'.` };
      }
      const req = this.requirements.get(rv.requirementId);
      if (req) {
        const nextC = Math.max(0, req.committedQty - rv.reservedQty);
        this.requirements.set(req.requirementId, {
          ...req,
          committedQty: nextC,
          unallocatedQty: computeUnmetDemand(req.verifiedQty, req.deliveredQty, nextC),
          version: req.version + 1,
          lastUpdatedAt: nowIso,
        });
      }
      if (rv.sourceType === 'inventory_batch') {
        const batch = this.batches.get(rv.sourceId);
        if (batch) {
          const nextReserved = Math.max(0, batch.reservedQty - rv.reservedQty);
          this.batches.set(batch.batchId, {
            ...batch,
            reservedQty: nextReserved,
            availableQty: batch.onHandQty - nextReserved,
            version: batch.version + 1,
            updatedAt: nowIso,
          });
          this.movements.push({
            movementId: `mov_${++this.seq}`,
            batchId: batch.batchId,
            warehouseId: batch.warehouseId,
            orgId: batch.orgId,
            movementType: 'release_reservation',
            deltaOnHand: 0,
            deltaReserved: -rv.reservedQty,
            deltaDispatched: 0,
            referenceType: 'reservation',
            referenceId: reservationId,
            reason,
            actorUid,
            createdAt: nowIso,
          });
        }
      }
      this.reservations.set(reservationId, {
        ...rv,
        status: mode,
        version: rv.version + 1,
      });
      return { ok: true };
    });
  }

  async expireStaleReservations(nowIso: string): Promise<string[]> {
    const nowMs = Date.parse(nowIso);
    const expiredIds: string[] = [];
    for (const rv of this.reservations.values()) {
      if (rv.status === 'active' && Date.parse(rv.expiresAt) <= nowMs) {
        const res = await this.releaseReservation(
          rv.reservationId,
          'expired',
          'system_ttl_guard',
          'Reservation TTL expired before dispatch',
          nowIso
        );
        if (res.ok) expiredIds.push(rv.reservationId);
      }
    }
    return expiredIds;
  }
}
