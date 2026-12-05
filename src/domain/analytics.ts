import { CATALOG_BY_ID } from './catalog';
import { computeUnmetDemand } from './inventory';
import type {
  Consignment,
  DistributionEvent,
  Incident,
  InventoryBatch,
  Organization,
  Pledge,
  ReliefCenter,
  ReliefZone,
  Requirement,
  VolunteerProfile,
} from './types';

export interface AuthoritativeMetrics {
  totalVerifiedRequirementR: number;
  totalDeliveredLastMileD: number;
  totalCommittedC: number;
  totalUnmetU: number;
  fulfillmentPct: number; // capped per requirement: sum(min(R,D)) / sum(R) * 100
  commitmentCoveragePct: number; // sum(min(R,D+C)) / sum(R) * 100
  pendingPledgesQty: number; // strictly isolated from D and C!
  warehouseReceiptQty: number;
  communityDistributedQty: number;
  warehouseToLastMileConversionPct: number;
  inventoryUtilizationPct: number;
  wasteLossRatePct: number;
  activeVolunteerUtilizationPct: number;
  discrepancyCount: number;
  staleZonesCount: number;
  maxFreshnessLagHours: number;
  medianTimeToFulfillmentHours: number | null;
  equityGiniIndex: number; // 0 = perfect equity across zones, 1 = complete inequity
}

/**
 * Computes Gini coefficient on non-negative values (0 = perfectly equitable).
 */
export function computeGini(values: number[]): number {
  const clean = values.filter((v) => Number.isFinite(v) && v >= 0).sort((a, b) => a - b);
  const n = clean.length;
  if (n <= 1) return 0;
  const sum = clean.reduce((acc, v) => acc + v, 0);
  if (sum === 0) return 0;
  let weighted = 0;
  for (let i = 0; i < n; i++) {
    weighted += (2 * (i + 1) - n - 1) * clean[i];
  }
  return Math.round((weighted / (n * sum)) * 1000) / 1000;
}

export function computeAuthoritativeMetrics(input: {
  requirements: Requirement[];
  batches: InventoryBatch[];
  pledges: Pledge[];
  consignments: Consignment[];
  distributions: DistributionEvent[];
  zones: ReliefZone[];
  volunteers: VolunteerProfile[];
  nowMs?: number;
}): AuthoritativeMetrics {
  const nowMs = input.nowMs ?? Date.now();
  const verifiedReqs = input.requirements.filter((r) => r.verificationStatus === 'verified');

  let sumR = 0;
  let sumD = 0;
  let sumC = 0;
  let sumU = 0;
  let sumCappedD = 0;
  let sumCappedDC = 0;

  const zoneRatios = new Map<string, { r: number; dc: number }>();

  for (const r of verifiedReqs) {
    const u = computeUnmetDemand(r.verifiedQty, r.deliveredQty, r.committedQty);
    sumR += r.verifiedQty;
    sumD += r.deliveredQty;
    sumC += r.committedQty;
    sumU += u;
    sumCappedD += Math.min(r.verifiedQty, r.deliveredQty);
    sumCappedDC += Math.min(r.verifiedQty, r.deliveredQty + r.committedQty);

    const zr = zoneRatios.get(r.zoneId) ?? { r: 0, dc: 0 };
    zr.r += r.verifiedQty;
    zr.dc += Math.min(r.verifiedQty, r.deliveredQty + r.committedQty);
    zoneRatios.set(r.zoneId, zr);
  }

  const fulfillmentPct = sumR > 0 ? Math.round((sumCappedD / sumR) * 1000) / 10 : 0;
  const commitmentCoveragePct = sumR > 0 ? Math.round((sumCappedDC / sumR) * 1000) / 10 : 0;

  // Strictly isolated pending/uncommitted pledges
  const pendingPledgesQty = input.pledges
    .filter((p) => ['submitted', 'under_review', 'approved', 'partially_committed'].includes(p.status))
    .reduce((acc, p) => acc + Math.max(0, p.normalizedQty - p.committedQty), 0);

  // Warehouse vs last-mile distinction
  const warehouseReceiptQty = input.consignments
    .filter((c) => c.destinationType === 'warehouse')
    .reduce((acc, c) => acc + c.acceptedQty, 0);
  const totalAcceptedQty = input.consignments.reduce((acc, c) => acc + c.acceptedQty, 0);
  const communityDistributedQty = input.distributions.reduce((acc, d) => acc + d.distributedQty, 0);
  const conversionDenom = Math.max(warehouseReceiptQty, totalAcceptedQty);
  const warehouseToLastMileConversionPct =
    conversionDenom > 0 ? Math.min(100, Math.round((communityDistributedQty / conversionDenom) * 1000) / 10) : 0;

  // Inventory utilization & loss rate
  let reservedPlusDispatched = 0;
  let onHandPlusDispatched = 0;
  let lossQty = 0;
  let totalIntakeApprox = 0;

  for (const b of input.batches) {
    reservedPlusDispatched += b.reservedQty + b.dispatchedQty;
    onHandPlusDispatched += b.onHandQty + b.dispatchedQty;
    lossQty += b.damagedQty + b.expiredQty;
    totalIntakeApprox += b.onHandQty + b.dispatchedQty + b.damagedQty + b.expiredQty;
  }

  const inventoryUtilizationPct =
    onHandPlusDispatched > 0
      ? Math.round((reservedPlusDispatched / onHandPlusDispatched) * 1000) / 10
      : 0;
  const wasteLossRatePct =
    totalIntakeApprox > 0 ? Math.round((lossQty / totalIntakeApprox) * 1000) / 10 : 0;

  const activeVols = input.volunteers.filter((v) => v.activeAssignmentsCount > 0).length;
  const activeVolunteerUtilizationPct =
    input.volunteers.length > 0 ? Math.round((activeVols / input.volunteers.length) * 1000) / 10 : 0;

  const discrepancyCount = input.consignments.filter(
    (c) => c.status === 'received_with_discrepancy' && !c.discrepancyResolved
  ).length;

  let maxLag = 0;
  let staleZonesCount = 0;
  for (const z of input.zones) {
    const ts = Date.parse(z.lastAssessedAt);
    const hours = Number.isNaN(ts) ? 0 : Math.max(0, (nowMs - ts) / 3600000);
    if (hours > maxLag) maxLag = hours;
    if (hours > 6 || z.accessibilityStatus === 'unassessed') staleZonesCount++;
  }

  // Median time-to-fulfillment across delivered distributions matched to consignment dispatch
  const durations: number[] = [];
  const cnsById = new Map(input.consignments.map((c) => [c.consignmentId, c]));
  for (const d of input.distributions) {
    const c = cnsById.get(d.consignmentId);
    if (c?.createdAt) {
      const h = (Date.parse(d.createdAt) - Date.parse(c.createdAt)) / 3600000;
      if (Number.isFinite(h) && h >= 0) durations.push(h);
    }
  }
  durations.sort((a, b) => a - b);
  const medianTimeToFulfillmentHours =
    durations.length === 0
      ? null
      : Math.round(
          (durations.length % 2 === 1
            ? durations[(durations.length - 1) / 2]
            : (durations[durations.length / 2 - 1] + durations[durations.length / 2]) / 2) * 10
        ) / 10;

  const ratios = Array.from(zoneRatios.values()).map((z) => (z.r > 0 ? z.dc / z.r : 0));

  return {
    totalVerifiedRequirementR: Math.round(sumR * 100) / 100,
    totalDeliveredLastMileD: Math.round(sumD * 100) / 100,
    totalCommittedC: Math.round(sumC * 100) / 100,
    totalUnmetU: Math.round(sumU * 100) / 100,
    fulfillmentPct,
    commitmentCoveragePct,
    pendingPledgesQty: Math.round(pendingPledgesQty * 100) / 100,
    warehouseReceiptQty: Math.round(warehouseReceiptQty * 100) / 100,
    communityDistributedQty: Math.round(communityDistributedQty * 100) / 100,
    warehouseToLastMileConversionPct,
    inventoryUtilizationPct,
    wasteLossRatePct,
    activeVolunteerUtilizationPct,
    discrepancyCount,
    staleZonesCount,
    maxFreshnessLagHours: Math.round(maxLag * 10) / 10,
    medianTimeToFulfillmentHours,
    equityGiniIndex: computeGini(ratios),
  };
}

function escapeCsvCell(val: unknown): string {
  const s = String(val ?? '');
  // Guard against CSV formula injection (=, +, -, @)
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  if (safe.includes(',') || safe.includes('"') || safe.includes('\n')) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function exportRequirementsCsv(
  requirements: Requirement[],
  zones: ReliefZone[],
  incident: Incident
): string {
  const zMap = new Map(zones.map((z) => [z.zoneId, z]));
  const header = [
    'incident_id',
    'is_simulation',
    'zone_id',
    'zone_name',
    'accessibility',
    'remoteness_score',
    'resource_id',
    'resource_name',
    'category',
    'base_unit',
    'period_key',
    'verified_R',
    'delivered_D',
    'committed_C',
    'unmet_U',
    'priority_1_5',
    'verification_status',
    'last_updated_at',
  ];
  const rows = requirements.map((r) => {
    const z = zMap.get(r.zoneId);
    const c = CATALOG_BY_ID[r.resourceId];
    return [
      r.incidentId,
      incident.isSimulation,
      r.zoneId,
      z?.name ?? r.zoneId,
      z?.accessibilityStatus ?? 'unknown',
      z?.remotenessScore ?? '',
      r.resourceId,
      c?.name ?? r.resourceId,
      r.category,
      r.baseUnit,
      r.periodKey,
      r.verifiedQty,
      r.deliveredQty,
      r.committedQty,
      computeUnmetDemand(r.verifiedQty, r.deliveredQty, r.committedQty),
      r.priorityLevel,
      r.verificationStatus,
      r.lastUpdatedAt,
    ];
  });
  return [header, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\n');
}

/**
 * UN OCHA 3W / 4W Humanitarian Interoperability Export (Who, What, Where, When).
 * Strictly strips survivor PII and sensitive shelter coordinates.
 */
export function exportOcha3w4wCsv(input: {
  incident: Incident;
  organizations: Organization[];
  zones: ReliefZone[];
  distributions: DistributionEvent[];
  consignments: Consignment[];
}): string {
  const orgMap = new Map(input.organizations.map((o) => [o.orgId, o]));
  const zoneMap = new Map(input.zones.map((z) => [z.zoneId, z]));

  const header = [
    'WHO_organization',
    'WHO_org_type',
    'WHO_verification',
    'WHAT_cluster_category',
    'WHAT_resource',
    'WHAT_quantity_distributed',
    'WHAT_unit',
    'WHAT_households_aggregate',
    'WHERE_state',
    'WHERE_district',
    'WHERE_zone',
    'WHERE_lat',
    'WHERE_lng',
    'WHEN_date_utc',
    'WHEN_incident_status',
    'PROVENANCE_incident_ref',
    'IS_SIMULATION',
  ];

  const rows = input.distributions.map((d) => {
    const org = orgMap.get(d.orgId);
    const z = zoneMap.get(d.zoneId);
    const cat = CATALOG_BY_ID[d.resourceId];
    return [
      org?.name ?? d.orgId,
      org?.orgType ?? 'ngo',
      org?.verificationStatus ?? 'unknown',
      cat?.category ?? 'other_approved',
      cat?.name ?? d.resourceId,
      d.distributedQty,
      d.baseUnit,
      d.beneficiaryHouseholdsCount,
      input.incident.state,
      input.incident.district,
      z?.name ?? d.zoneId,
      z?.centroid.lat ?? '',
      z?.centroid.lng ?? '',
      d.createdAt,
      input.incident.status,
      input.incident.officialReference,
      input.incident.isSimulation,
    ];
  });

  return [header, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\n');
}

/**
 * Exports authorized GeoJSON FeatureCollection (suppresses 'sensitive' shelters & survivor PII).
 */
export function exportPublicGeoJson(input: {
  incident: Incident;
  zones: ReliefZone[];
  centers: ReliefCenter[];
  requirements: Requirement[];
  includeRestricted: boolean;
}) {
  const unmetByZone = new Map<string, number>();
  for (const r of input.requirements) {
    if (r.verificationStatus !== 'verified') continue;
    const u = computeUnmetDemand(r.verifiedQty, r.deliveredQty, r.committedQty);
    unmetByZone.set(r.zoneId, (unmetByZone.get(r.zoneId) ?? 0) + u);
  }

  const features: Array<Record<string, unknown>> = [
    {
      type: 'Feature',
      properties: {
        featureType: 'incident_boundary',
        incidentId: input.incident.incidentId,
        title: input.incident.title,
        status: input.incident.status,
        officialReference: input.incident.officialReference,
        isSimulation: input.incident.isSimulation,
      },
      geometry: {
        type: 'Polygon',
        coordinates: [input.incident.polygonCoords],
      },
    },
  ];

  for (const z of input.zones) {
    if (!input.includeRestricted && z.visibilityTier !== 'public') continue;
    features.push({
      type: 'Feature',
      properties: {
        featureType: 'relief_zone',
        zoneId: z.zoneId,
        name: z.name,
        accessibilityStatus: z.accessibilityStatus,
        remotenessScore: z.remotenessScore,
        unmetTotal: unmetByZone.get(z.zoneId) ?? 0,
        lastAssessedAt: z.lastAssessedAt,
      },
      geometry: {
        type: 'Polygon',
        coordinates: [z.polygonCoords],
      },
    });
  }

  for (const c of input.centers) {
    // Hard privacy rule: NEVER include 'sensitive' shelters in GeoJSON exports
    if (c.visibilityTier === 'sensitive' || c.location.lat === null || c.location.lng === null) continue;
    if (!input.includeRestricted && (!c.publicVisible || c.visibilityTier !== 'public')) continue;
    features.push({
      type: 'Feature',
      properties: {
        featureType: 'relief_center',
        centerId: c.centerId,
        name: c.name,
        operationalStatus: c.operationalStatus,
        verifiedCapacity: c.verifiedCapacity,
        reportedOccupancy: c.reportedOccupancy,
        capacityVerifiedAt: c.capacityVerifiedAt,
      },
      geometry: {
        type: 'Point',
        coordinates: [c.location.lng, c.location.lat],
      },
    });
  }

  return {
    type: 'FeatureCollection',
    metadata: {
      exportedAt: new Date().toISOString(),
      source: 'ReliefGrid',
      isSimulation: input.incident.isSimulation,
      attribution: 'Operational overlays by ReliefGrid; base maps OpenStreetMap ODbL',
    },
    features,
  };
}
