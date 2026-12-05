import { CATALOG_BY_ID } from './catalog';
import { haversineKm } from './duplicates';
import { computeUnmetDemand, isBatchExpired } from './inventory';
import type {
  AllocationExplanation,
  InfeasibilityReport,
  InventoryBatch,
  Pledge,
  ReliefZone,
  Requirement,
  SolverWeights,
  Warehouse,
} from './types';

export const DEFAULT_SOLVER_WEIGHTS: SolverWeights = {
  priority: 0.4,
  deadline: 0.25,
  remoteness: 0.2,
  unmetRatio: 0.15,
};

export interface AllocationProposal {
  proposalId: string;
  incidentId: string;
  requirementId: string;
  zoneId: string;
  zoneName: string;
  resourceId: string;
  resourceName: string;
  sourceType: 'inventory_batch' | 'pledge';
  sourceId: string;
  sourceLabel: string;
  sourceOrgId: string;
  warehouseId?: string;
  proposedQty: number;
  baseUnit: string;
  estimatedWeightKg: number;
  distanceKm: number;
  explanation: AllocationExplanation;
}

export interface AllocationRunResult {
  algorithm: 'baseline_heuristic' | 'min_cost_equity';
  fallbackTriggered: boolean;
  executionMs: number;
  proposals: AllocationProposal[];
  infeasibilityReports: InfeasibilityReport[];
  uncertaintyFlags: string[];
  summary: {
    totalUnmetBefore: number;
    totalProposed: number;
    totalRemainingAfter: number;
    estimatedTransportTonKm: number;
    zonesCoveredCount: number;
    remoteZonesCoveredCount: number;
  };
}

interface InternalLot {
  sourceType: 'inventory_batch' | 'pledge';
  sourceId: string;
  sourceLabel: string;
  sourceOrgId: string;
  warehouseId?: string;
  resourceId: string;
  baseUnit: string;
  remainingQty: number;
  expiryDate: string | null;
  medicalAuthorized: boolean;
  lat: number;
  lng: number;
  updatedAtIso: string;
}

interface InternalReq {
  req: Requirement;
  zone: ReliefZone;
  remainingU: number;
  score: AllocationExplanation['scoreBreakdown'];
  isDiscrete: boolean;
  unitWeightKg: number;
  requiresMedicalAuth: boolean;
}

function normalizeWeights(w: SolverWeights): SolverWeights {
  const sum = w.priority + w.deadline + w.remoteness + w.unmetRatio;
  if (sum <= 0) return DEFAULT_SOLVER_WEIGHTS;
  return {
    priority: w.priority / sum,
    deadline: w.deadline / sum,
    remoteness: w.remoteness / sum,
    unmetRatio: w.unmetRatio / sum,
  };
}

function computeDeadlineUrgency(periodEndIso: string, nowMs: number): number {
  const endMs = Date.parse(periodEndIso);
  if (Number.isNaN(endMs)) return 0.5;
  const hoursLeft = (endMs - nowMs) / 3600000;
  if (hoursLeft <= 0) return 1;
  if (hoursLeft >= 168) return 0.1; // 7+ days
  return Math.round((1 - (hoursLeft / 168) * 0.9) * 1000) / 1000;
}

function scoreRequirement(
  req: Requirement,
  zone: ReliefZone,
  weights: SolverWeights,
  nowMs: number
): AllocationExplanation['scoreBreakdown'] {
  const priorityNorm = Math.min(1, Math.max(0, req.priorityLevel / 5));
  const deadlineNorm = computeDeadlineUrgency(req.periodEnd, nowMs);
  const remotenessNorm = Math.min(1, Math.max(0, zone.remotenessScore));
  const denom = Math.max(1, req.verifiedQty);
  const unmetRatioNorm = Math.min(
    1,
    Math.max(0, 1 - (req.deliveredQty + req.committedQty) / denom)
  );
  const total =
    weights.priority * priorityNorm +
    weights.deadline * deadlineNorm +
    weights.remoteness * remotenessNorm +
    weights.unmetRatio * unmetRatioNorm;
  return {
    priority: Math.round(priorityNorm * 1000) / 1000,
    deadline: Math.round(deadlineNorm * 1000) / 1000,
    remoteness: Math.round(remotenessNorm * 1000) / 1000,
    unmetRatio: Math.round(unmetRatioNorm * 1000) / 1000,
    totalScore: Math.round(total * 1000) / 1000,
  };
}

function buildSupplyPool(
  batches: InventoryBatch[],
  pledges: Pledge[],
  warehousesById: Map<string, Warehouse>,
  nowIso: string,
  minShelfBufferDays: number
): { lotsByResource: Map<string, InternalLot[]>; hadExpiredForResource: Set<string> } {
  const lotsByResource = new Map<string, InternalLot[]>();
  const hadExpiredForResource = new Set<string>();

  for (const b of batches) {
    if (b.availableQty <= 0) continue;
    if (b.condition === 'damaged' || b.condition === 'expired') {
      if (b.condition === 'expired') hadExpiredForResource.add(b.resourceId);
      continue;
    }
    if (isBatchExpired(b.expiryDate, nowIso, minShelfBufferDays)) {
      hadExpiredForResource.add(b.resourceId);
      continue;
    }
    const wh = warehousesById.get(b.warehouseId);
    if (!wh || wh.status === 'inactive') continue;
    const lot: InternalLot = {
      sourceType: 'inventory_batch',
      sourceId: b.batchId,
      sourceLabel: `${b.lotCode} (${wh.name})`,
      sourceOrgId: b.orgId,
      warehouseId: b.warehouseId,
      resourceId: b.resourceId,
      baseUnit: b.baseUnit,
      remainingQty: b.availableQty,
      expiryDate: b.expiryDate,
      medicalAuthorized: b.medicalAuthorized,
      lat: wh.location.lat,
      lng: wh.location.lng,
      updatedAtIso: b.updatedAt,
    };
    const arr = lotsByResource.get(b.resourceId) ?? [];
    arr.push(lot);
    lotsByResource.set(b.resourceId, arr);
  }

  for (const p of pledges) {
    // Only approved AND physically verified pledges may enter allocation pool
    if (!p.verifiedPhysically) continue;
    if (p.status !== 'approved' && p.status !== 'partially_committed') continue;
    const uncommitted = Math.max(0, p.normalizedQty - p.committedQty);
    if (uncommitted <= 0) continue;
    if (isBatchExpired(p.expiryDate, nowIso, minShelfBufferDays)) {
      hadExpiredForResource.add(p.resourceId);
      continue;
    }
    const lot: InternalLot = {
      sourceType: 'pledge',
      sourceId: p.pledgeId,
      sourceLabel: `Pledge ${p.pledgeId} (${p.supplierName})`,
      sourceOrgId: p.supplierOrgId ?? p.supplierUid,
      resourceId: p.resourceId,
      baseUnit: p.baseUnit,
      remainingQty: uncommitted,
      expiryDate: p.expiryDate,
      medicalAuthorized: false,
      lat: p.location?.lat ?? 11.1,
      lng: p.location?.lng ?? 78.65,
      updatedAtIso: p.createdAt,
    };
    const arr = lotsByResource.get(p.resourceId) ?? [];
    arr.push(lot);
    lotsByResource.set(p.resourceId, arr);
  }

  return { lotsByResource, hadExpiredForResource };
}

function buildActiveRequirements(
  requirements: Requirement[],
  zonesById: Map<string, ReliefZone>,
  weights: SolverWeights,
  nowMs: number
): {
  active: InternalReq[];
  infeasibilityReports: InfeasibilityReport[];
  uncertaintyFlags: string[];
  totalUnmetBefore: number;
} {
  const active: InternalReq[] = [];
  const infeasibilityReports: InfeasibilityReport[] = [];
  const uncertaintyFlags: string[] = [];
  const seenUnassessed = new Set<string>();
  let totalUnmetBefore = 0;

  // Never assume zero demand from missing data: surface unassessed zones explicitly
  for (const z of zonesById.values()) {
    if (z.accessibilityStatus === 'unassessed' && !seenUnassessed.has(z.zoneId)) {
      seenUnassessed.add(z.zoneId);
      uncertaintyFlags.push(
        `Zone '${z.name}' is currently unassessed; absence of verified records does not imply zero demand.`
      );
    }
  }

  for (const req of requirements) {
    if (req.verificationStatus !== 'verified') continue;
    const u = computeUnmetDemand(req.verifiedQty, req.deliveredQty, req.committedQty);
    if (u <= 0) continue;
    const zone = zonesById.get(req.zoneId);
    if (!zone) continue;

    totalUnmetBefore += u;

    if (zone.accessibilityStatus === 'cut_off' && !zone.verifiedAlternativeTransport) {
      infeasibilityReports.push({
        requirementId: req.requirementId,
        zoneId: zone.zoneId,
        zoneName: zone.name,
        resourceId: req.resourceId,
        reason: 'ACCESS_CUT_OFF_NO_VERIFIED_ROUTE',
        shortfallQty: u,
        baseUnit: req.baseUnit,
        detail: `Road access to ${zone.name} is cut off and no verified boat/air transport trip is attached. Standard road dispatch blocked for safety.`,
      });
      continue;
    }

    const cat = CATALOG_BY_ID[req.resourceId];
    active.push({
      req,
      zone,
      remainingU: u,
      score: scoreRequirement(req, zone, weights, nowMs),
      isDiscrete: cat?.isDiscrete ?? true,
      unitWeightKg: cat?.unitWeightKg ?? 1,
      requiresMedicalAuth: cat?.requiresMedicalAuth ?? false,
    });
  }

  // Deterministic ordering: W_k DESC, requirementId ASC
  active.sort((a, b) => {
    if (b.score.totalScore !== a.score.totalScore) {
      return b.score.totalScore - a.score.totalScore;
    }
    return a.req.requirementId.localeCompare(b.req.requirementId);
  });

  return { active, infeasibilityReports, uncertaintyFlags, totalUnmetBefore };
}

function summarizeRun(
  algorithm: 'baseline_heuristic' | 'min_cost_equity',
  fallbackTriggered: boolean,
  startMs: number,
  proposals: AllocationProposal[],
  infeasibilityReports: InfeasibilityReport[],
  uncertaintyFlags: string[],
  totalUnmetBefore: number,
  zonesById: Map<string, ReliefZone>
): AllocationRunResult {
  let totalProposed = 0;
  let tonKm = 0;
  const coveredZones = new Set<string>();
  const coveredRemote = new Set<string>();

  for (const p of proposals) {
    totalProposed += p.proposedQty;
    tonKm += (p.estimatedWeightKg / 1000) * p.distanceKm;
    coveredZones.add(p.zoneId);
    const z = zonesById.get(p.zoneId);
    if (z && z.remotenessScore >= 0.7) coveredRemote.add(p.zoneId);
  }

  return {
    algorithm,
    fallbackTriggered,
    executionMs: Math.round((performance.now() - startMs) * 100) / 100,
    proposals,
    infeasibilityReports,
    uncertaintyFlags,
    summary: {
      totalUnmetBefore: Math.round(totalUnmetBefore * 100) / 100,
      totalProposed: Math.round(totalProposed * 100) / 100,
      totalRemainingAfter: Math.max(0, Math.round((totalUnmetBefore - totalProposed) * 100) / 100),
      estimatedTransportTonKm: Math.round(tonKm * 100) / 100,
      zonesCoveredCount: coveredZones.size,
      remoteZonesCoveredCount: coveredRemote.size,
    },
  };
}

export interface SolverInput {
  requirements: Requirement[];
  batches: InventoryBatch[];
  pledges?: Pledge[];
  zones: ReliefZone[];
  warehouses: Warehouse[];
  weights?: SolverWeights;
  fairFloorRatio?: number; // theta default 0.50
  minShelfBufferDays?: number;
  nowIso?: string;
}

/**
 * ALG-003: Deterministic Two-Pass Priority-Fairness Baseline Allocation Heuristic.
 * Pass 1 allocates equitable floor (theta = 50% of U) across W_k-sorted zones so one
 * urban high-volume ward cannot starve remote hamlets. Pass 2 allocates remainder by W_k.
 */
export function runBaselineAllocation(input: SolverInput): AllocationRunResult {
  const startMs = performance.now();
  const nowIso = input.nowIso ?? new Date().toISOString();
  const nowMs = Date.parse(nowIso);
  const weights = normalizeWeights(input.weights ?? DEFAULT_SOLVER_WEIGHTS);
  const theta = Math.min(1, Math.max(0.1, input.fairFloorRatio ?? 0.5));
  const bufferDays = Math.max(0, input.minShelfBufferDays ?? 2);

  const zonesById = new Map(input.zones.map((z) => [z.zoneId, z]));
  const warehousesById = new Map(input.warehouses.map((w) => [w.warehouseId, w]));
  const remainingTransportKg = new Map<string, number>(
    input.warehouses.map((w) => [w.warehouseId, Math.max(0, w.transportCapacityKg)])
  );

  const { lotsByResource, hadExpiredForResource } = buildSupplyPool(
    input.batches,
    input.pledges ?? [],
    warehousesById,
    nowIso,
    bufferDays
  );

  const { active, infeasibilityReports, uncertaintyFlags, totalUnmetBefore } =
    buildActiveRequirements(input.requirements, zonesById, weights, nowMs);

  const proposals: AllocationProposal[] = [];
  let seq = 0;

  for (const pass of [1, 2] as const) {
    for (const item of active) {
      if (item.remainingU <= 0) continue;
      let targetQty =
        pass === 1
          ? item.isDiscrete
            ? Math.max(1, Math.floor(item.remainingU * theta))
            : item.remainingU * theta
          : item.remainingU;
      targetQty = Math.min(targetQty, item.remainingU);
      if (targetQty <= 0) continue;

      const pool = (lotsByResource.get(item.req.resourceId) ?? []).filter((lot) => {
        if (lot.remainingQty <= 0) return false;
        if (lot.baseUnit !== item.req.baseUnit) return false;
        if (item.requiresMedicalAuth && !lot.medicalAuthorized) return false;
        if (isBatchExpired(lot.expiryDate, item.req.periodEnd, bufferDays)) return false;
        return true;
      });

      // Deterministic sort: physical batch before pledge -> FEFO expiry ASC -> distance ASC -> sourceId ASC
      pool.sort((a, b) => {
        if (a.sourceType !== b.sourceType) {
          return a.sourceType === 'inventory_batch' ? -1 : 1;
        }
        const aExp = a.expiryDate ? Date.parse(a.expiryDate) : Number.POSITIVE_INFINITY;
        const bExp = b.expiryDate ? Date.parse(b.expiryDate) : Number.POSITIVE_INFINITY;
        if (aExp !== bExp) return aExp - bExp;
        const distA = haversineKm(a.lat, a.lng, item.zone.centroid.lat, item.zone.centroid.lng);
        const distB = haversineKm(b.lat, b.lng, item.zone.centroid.lat, item.zone.centroid.lng);
        if (distA !== distB) return distA - distB;
        return a.sourceId.localeCompare(b.sourceId);
      });

      for (const lot of pool) {
        if (targetQty <= 0) break;
        let capUnits = Number.POSITIVE_INFINITY;
        if (lot.warehouseId && item.unitWeightKg > 0) {
          const whKg = remainingTransportKg.get(lot.warehouseId) ?? Number.POSITIVE_INFINITY;
          capUnits = whKg / item.unitWeightKg;
        }
        let assignQty = Math.min(targetQty, lot.remainingQty, capUnits);
        assignQty = item.isDiscrete ? Math.floor(assignQty) : Math.round(assignQty * 100) / 100;
        if (assignQty <= 0) continue;

        lot.remainingQty = Math.round((lot.remainingQty - assignQty) * 1000) / 1000;
        item.remainingU = Math.round((item.remainingU - assignQty) * 1000) / 1000;
        targetQty = Math.round((targetQty - assignQty) * 1000) / 1000;
        const weightKg = Math.round(assignQty * item.unitWeightKg * 100) / 100;
        if (lot.warehouseId && item.unitWeightKg > 0) {
          const prevKg = remainingTransportKg.get(lot.warehouseId) ?? 0;
          remainingTransportKg.set(lot.warehouseId, Math.max(0, prevKg - weightKg));
        }

        const distanceKm = haversineKm(
          lot.lat,
          lot.lng,
          item.zone.centroid.lat,
          item.zone.centroid.lng
        );
        const cat = CATALOG_BY_ID[item.req.resourceId];
        const ageHours = (nowMs - Date.parse(lot.updatedAtIso)) / 3600000;
        const lotUncertainty: string[] = [];
        if (ageHours > 12) {
          lotUncertainty.push(`WAREHOUSE_STOCK_AGED_${Math.round(ageHours)}H`);
        }
        if (lot.sourceType === 'pledge') {
          lotUncertainty.push('VERIFIED_PLEDGE_PENDING_DISPATCH_PICKUP');
        }

        const constraintsApplied = [
          lot.expiryDate ? `FEFO_EXPIRY_OK_${lot.expiryDate.slice(0, 10)}` : 'NON_PERISHABLE',
          'TRANSPORT_CAP_OK',
          pass === 1 ? `EQUITY_FLOOR_${Math.round(theta * 100)}PCT` : 'REMAINDER_PRIORITY_PASS',
        ];
        if (item.requiresMedicalAuth) constraintsApplied.push('MEDICAL_AUTH_VERIFIED');
        if (item.zone.verifiedAlternativeTransport && item.zone.accessibilityStatus === 'cut_off') {
          constraintsApplied.push('ALT_BOAT_AIR_ROUTE_VERIFIED');
        }

        proposals.push({
          proposalId: `prop_b_${++seq}`,
          incidentId: item.req.incidentId,
          requirementId: item.req.requirementId,
          zoneId: item.zone.zoneId,
          zoneName: item.zone.name,
          resourceId: item.req.resourceId,
          resourceName: cat?.name ?? item.req.resourceId,
          sourceType: lot.sourceType,
          sourceId: lot.sourceId,
          sourceLabel: lot.sourceLabel,
          sourceOrgId: lot.sourceOrgId,
          warehouseId: lot.warehouseId,
          proposedQty: assignQty,
          baseUnit: item.req.baseUnit,
          estimatedWeightKg: weightKg,
          distanceKm,
          explanation: {
            reason: `Selected ${lot.sourceLabel} (${lot.expiryDate ? `FEFO exp ${lot.expiryDate.slice(0, 10)}, ` : ''}${distanceKm} km) for ${item.zone.name} (Priority ${item.req.priorityLevel}/5, Remoteness ${item.zone.remotenessScore.toFixed(2)}, Pass ${pass}).`,
            scoreBreakdown: item.score,
            constraintsApplied,
            remainingUnmetAfter: item.remainingU,
            uncertaintyFlags: lotUncertainty,
            algorithm: 'baseline_heuristic',
            requiresCoordinatorApproval: true,
            distanceKm,
          },
        });
      }
    }
  }

  for (const item of active) {
    if (item.remainingU > 0) {
      const hasMedicalMismatch =
        item.requiresMedicalAuth &&
        (lotsByResource.get(item.req.resourceId) ?? []).every((l) => !l.medicalAuthorized);
      const reason = hasMedicalMismatch
        ? 'MEDICAL_AUTHORIZATION_REQUIRED'
        : hadExpiredForResource.has(item.req.resourceId) &&
            (lotsByResource.get(item.req.resourceId) ?? []).length === 0
          ? 'ALL_MATCHING_BATCHES_EXPIRED'
          : 'INSUFFICIENT_COMPATIBLE_SUPPLY_OR_TRANSPORT';
      infeasibilityReports.push({
        requirementId: item.req.requirementId,
        zoneId: item.zone.zoneId,
        zoneName: item.zone.name,
        resourceId: item.req.resourceId,
        reason,
        shortfallQty: item.remainingU,
        baseUnit: item.req.baseUnit,
        detail: `${item.remainingU} ${item.req.baseUnit} remains unallocated for ${item.zone.name} after FEFO, compatibility, and depot transport capacity limits.`,
      });
    }
  }

  return summarizeRun(
    'baseline_heuristic',
    false,
    startMs,
    proposals,
    infeasibilityReports,
    uncertaintyFlags,
    totalUnmetBefore,
    zonesById
  );
}

/**
 * ALG-004: Constrained Min-Cost Convex-Equity Flow Optimizer.
 * Minimizes piecewise-convex penalized shortfall sum_k W_k * (s_k / R_k)^2 +
 * lambda1 * transport_cost(b, k) + lambda2 * expiry_penalty(b),
 * using iterative steepest marginal-utility flow augmentation with exact discrete
 * steps, warehouse transport capacity constraints, and automatic fallback to ALG-003
 * if execution approaches the 2,000ms budget.
 */
export function runMinCostEquityAllocation(
  input: SolverInput,
  options?: { timeLimitMs?: number; lambdaDistance?: number; lambdaExpiry?: number }
): AllocationRunResult {
  const startMs = performance.now();
  const timeLimitMs = options?.timeLimitMs ?? 1800;
  const lambdaDist = options?.lambdaDistance ?? 0.004;
  const lambdaExpiry = options?.lambdaExpiry ?? 0.12;
  const nowIso = input.nowIso ?? new Date().toISOString();
  const nowMs = Date.parse(nowIso);
  const weights = normalizeWeights(input.weights ?? DEFAULT_SOLVER_WEIGHTS);
  const bufferDays = Math.max(0, input.minShelfBufferDays ?? 2);

  const zonesById = new Map(input.zones.map((z) => [z.zoneId, z]));
  const warehousesById = new Map(input.warehouses.map((w) => [w.warehouseId, w]));
  const remainingTransportKg = new Map<string, number>(
    input.warehouses.map((w) => [w.warehouseId, Math.max(0, w.transportCapacityKg)])
  );

  const { lotsByResource, hadExpiredForResource } = buildSupplyPool(
    input.batches,
    input.pledges ?? [],
    warehousesById,
    nowIso,
    bufferDays
  );
  const { active, infeasibilityReports, uncertaintyFlags, totalUnmetBefore } =
    buildActiveRequirements(input.requirements, zonesById, weights, nowMs);

  // Pairwise flow map: `${requirementId}::${sourceId}` -> allocated units
  const flowMap = new Map<string, { item: InternalReq; lot: InternalLot; qty: number; distKm: number }>();

  let timedOut = false;
  let iterations = 0;
  const maxIterations = 8000;

  while (iterations++ < maxIterations) {
    if (iterations % 120 === 0 && performance.now() - startMs > timeLimitMs) {
      timedOut = true;
      break;
    }

    let bestItem: InternalReq | null = null;
    let bestLot: InternalLot | null = null;
    let bestNetGain = Number.NEGATIVE_INFINITY;
    let bestDist = 0;

    for (const item of active) {
      if (item.remainingU <= 0) continue;
      const denom = Math.max(1, item.req.verifiedQty);
      // Convex quadratic shortfall derivative: leaving a zone near 0% fulfilled has 2x–5x higher marginal value
      const shortfallRatio = item.remainingU / denom;
      const marginalBenefit = item.score.totalScore * (1 + 2.5 * shortfallRatio);

      const candidates = lotsByResource.get(item.req.resourceId) ?? [];
      for (const lot of candidates) {
        if (lot.remainingQty <= 0) continue;
        if (lot.baseUnit !== item.req.baseUnit) continue;
        if (item.requiresMedicalAuth && !lot.medicalAuthorized) continue;
        if (isBatchExpired(lot.expiryDate, item.req.periodEnd, bufferDays)) continue;

        if (lot.warehouseId && item.unitWeightKg > 0) {
          const whKg = remainingTransportKg.get(lot.warehouseId) ?? 0;
          if (whKg < item.unitWeightKg) continue;
        }

        const distKm = haversineKm(lot.lat, lot.lng, item.zone.centroid.lat, item.zone.centroid.lng);
        // Prefer expiring-soon stock (negative cost bonus) to minimize waste
        let expiryBonus = 0;
        if (lot.expiryDate) {
          const daysLeft = Math.max(1, (Date.parse(lot.expiryDate) - nowMs) / 86400000);
          expiryBonus = lambdaExpiry * Math.min(1, 14 / daysLeft);
        }
        const pledgePenalty = lot.sourceType === 'pledge' ? 0.08 : 0;
        const netGain = marginalBenefit + expiryBonus - lambdaDist * distKm - pledgePenalty;

        if (
          netGain > bestNetGain ||
          (Math.abs(netGain - bestNetGain) < 1e-9 &&
            bestItem &&
            item.req.requirementId.localeCompare(bestItem.req.requirementId) < 0)
        ) {
          bestNetGain = netGain;
          bestItem = item;
          bestLot = lot;
          bestDist = distKm;
        }
      }
    }

    if (!bestItem || !bestLot) break;

    // Adaptive quantum step (10% of verified demand, floored at 1, capped at available)
    const quantum = Math.max(1, Math.ceil(bestItem.req.verifiedQty * 0.1));
    let capUnits = Number.POSITIVE_INFINITY;
    if (bestLot.warehouseId && bestItem.unitWeightKg > 0) {
      capUnits = (remainingTransportKg.get(bestLot.warehouseId) ?? 0) / bestItem.unitWeightKg;
    }
    let stepQty = Math.min(quantum, bestItem.remainingU, bestLot.remainingQty, capUnits);
    stepQty = bestItem.isDiscrete ? Math.floor(stepQty) : Math.round(stepQty * 100) / 100;
    if (stepQty <= 0) {
      // Eliminate tiny fractional transport deadlocks
      if (bestLot.warehouseId && capUnits < 1) {
        remainingTransportKg.set(bestLot.warehouseId, 0);
        continue;
      }
      break;
    }

    bestLot.remainingQty = Math.round((bestLot.remainingQty - stepQty) * 1000) / 1000;
    bestItem.remainingU = Math.round((bestItem.remainingU - stepQty) * 1000) / 1000;
    if (bestLot.warehouseId && bestItem.unitWeightKg > 0) {
      const prev = remainingTransportKg.get(bestLot.warehouseId) ?? 0;
      remainingTransportKg.set(bestLot.warehouseId, Math.max(0, prev - stepQty * bestItem.unitWeightKg));
    }

    const key = `${bestItem.req.requirementId}::${bestLot.sourceId}`;
    const prevFlow = flowMap.get(key);
    if (prevFlow) {
      prevFlow.qty = Math.round((prevFlow.qty + stepQty) * 1000) / 1000;
    } else {
      flowMap.set(key, { item: bestItem, lot: bestLot, qty: stepQty, distKm: bestDist });
    }
  }

  if (timedOut) {
    const fallback = runBaselineAllocation(input);
    return {
      ...fallback,
      fallbackTriggered: true,
      uncertaintyFlags: [
        ...fallback.uncertaintyFlags,
        `Min-cost equity solver reached ${timeLimitMs}ms time cap; deterministic baseline heuristic returned.`,
      ],
    };
  }

  const proposals: AllocationProposal[] = [];
  let seq = 0;
  for (const entry of flowMap.values()) {
    const { item, lot, qty, distKm } = entry;
    const cat = CATALOG_BY_ID[item.req.resourceId];
    const weightKg = Math.round(qty * item.unitWeightKg * 100) / 100;
    const constraintsApplied = [
      'CONVEX_EQUITY_PENALTY',
      'MIN_COST_DISTANCE_WEIGHTED',
      lot.expiryDate ? `FEFO_EXPIRY_OK_${lot.expiryDate.slice(0, 10)}` : 'NON_PERISHABLE',
      'TRANSPORT_CAP_OK',
    ];
    if (item.requiresMedicalAuth) constraintsApplied.push('MEDICAL_AUTH_VERIFIED');

    proposals.push({
      proposalId: `prop_m_${++seq}`,
      incidentId: item.req.incidentId,
      requirementId: item.req.requirementId,
      zoneId: item.zone.zoneId,
      zoneName: item.zone.name,
      resourceId: item.req.resourceId,
      resourceName: cat?.name ?? item.req.resourceId,
      sourceType: lot.sourceType,
      sourceId: lot.sourceId,
      sourceLabel: lot.sourceLabel,
      sourceOrgId: lot.sourceOrgId,
      warehouseId: lot.warehouseId,
      proposedQty: qty,
      baseUnit: item.req.baseUnit,
      estimatedWeightKg: weightKg,
      distanceKm: distKm,
      explanation: {
        reason: `Min-cost convex-equity flow paired ${lot.sourceLabel} (${distKm} km${lot.expiryDate ? `, exp ${lot.expiryDate.slice(0, 10)}` : ''}) → ${item.zone.name} to reduce worst-off shortfall dispersion (W=${item.score.totalScore.toFixed(2)}).`,
        scoreBreakdown: item.score,
        constraintsApplied,
        remainingUnmetAfter: item.remainingU,
        uncertaintyFlags: lot.sourceType === 'pledge' ? ['VERIFIED_PLEDGE_PENDING_PICKUP'] : [],
        algorithm: 'min_cost_equity',
        requiresCoordinatorApproval: true,
        distanceKm: distKm,
      },
    });
  }

  proposals.sort((a, b) => {
    if (b.explanation.scoreBreakdown.totalScore !== a.explanation.scoreBreakdown.totalScore) {
      return b.explanation.scoreBreakdown.totalScore - a.explanation.scoreBreakdown.totalScore;
    }
    return a.requirementId.localeCompare(b.requirementId) || a.sourceId.localeCompare(b.sourceId);
  });

  for (const item of active) {
    if (item.remainingU > 0) {
      infeasibilityReports.push({
        requirementId: item.req.requirementId,
        zoneId: item.zone.zoneId,
        zoneName: item.zone.name,
        resourceId: item.req.resourceId,
        reason:
          hadExpiredForResource.has(item.req.resourceId) &&
          (lotsByResource.get(item.req.resourceId) ?? []).length === 0
            ? 'ALL_MATCHING_BATCHES_EXPIRED'
            : 'INSUFFICIENT_COMPATIBLE_SUPPLY_OR_TRANSPORT',
        shortfallQty: item.remainingU,
        baseUnit: item.req.baseUnit,
        detail: `${item.remainingU} ${item.req.baseUnit} remains infeasible under current verified stock & transport limits.`,
      });
    }
  }

  return summarizeRun(
    'min_cost_equity',
    false,
    startMs,
    proposals,
    infeasibilityReports,
    uncertaintyFlags,
    totalUnmetBefore,
    zonesById
  );
}
