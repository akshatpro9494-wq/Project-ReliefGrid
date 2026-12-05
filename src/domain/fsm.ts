import type {
  ConsignmentStatus,
  IncidentStatus,
  PledgeStatus,
  ReliefCenterStatus,
} from './types';

export const INCIDENT_TRANSITIONS: Record<IncidentStatus, IncidentStatus[]> = {
  draft: ['under_verification'],
  under_verification: ['draft', 'approved'],
  approved: ['active'],
  active: ['recovery'],
  recovery: ['closed'],
  closed: ['archived'],
  archived: [],
};

export function canTransitionIncident(
  from: IncidentStatus,
  to: IncidentStatus,
  officialReference: string
): { allowed: boolean; reason?: string } {
  const validTargets = INCIDENT_TRANSITIONS[from] ?? [];
  if (!validTargets.includes(to)) {
    return {
      allowed: false,
      reason: `Invalid incident transition from '${from}' to '${to}'. Allowed: ${validTargets.join(', ') || 'none (terminal)'}.`,
    };
  }
  if (
    (to === 'under_verification' || to === 'approved' || to === 'active') &&
    officialReference.trim().length < 3
  ) {
    return {
      allowed: false,
      reason: 'An official authority reference number (e.g. DDMA order ID) is required before verification or activation.',
    };
  }
  return { allowed: true };
}

export const PLEDGE_TRANSITIONS: Record<PledgeStatus, PledgeStatus[]> = {
  submitted: ['under_review', 'withdrawn'],
  under_review: ['approved', 'withdrawn'],
  approved: ['partially_committed', 'fully_committed', 'withdrawn', 'expired'],
  partially_committed: ['fully_committed', 'fulfilled', 'expired'],
  fully_committed: ['fulfilled'],
  withdrawn: [],
  expired: [],
  fulfilled: [],
};

export function canTransitionPledge(
  from: PledgeStatus,
  to: PledgeStatus,
  committedQty = 0
): { allowed: boolean; reason?: string } {
  const valid = PLEDGE_TRANSITIONS[from] ?? [];
  if (!valid.includes(to)) {
    return { allowed: false, reason: `Cannot transition pledge from '${from}' to '${to}'.` };
  }
  if (to === 'withdrawn' && committedQty > 0) {
    return {
      allowed: false,
      reason: 'Cannot withdraw a pledge while approved commitments are active.',
    };
  }
  return { allowed: true };
}

export const CONSIGNMENT_TRANSITIONS: Record<ConsignmentStatus, ConsignmentStatus[]> = {
  created: ['dispatch_approved', 'cancelled'],
  dispatch_approved: ['in_transit', 'cancelled'],
  in_transit: ['arrived', 'returned'],
  arrived: ['received_accepted', 'received_with_discrepancy', 'rejected'],
  received_accepted: ['closed'],
  received_with_discrepancy: ['closed'],
  rejected: ['returned'],
  returned: ['closed'],
  cancelled: [],
  closed: [],
};

export const LIFECYCLE_15_STEPS: { step: number; key: string; en: string; hi: string }[] = [
  { step: 1, key: 'req_verified', en: 'Requirement verified', hi: 'आवश्यकता सत्यापित' },
  { step: 2, key: 'resource_id', en: 'Resource identified', hi: 'संसाधन चिन्हित' },
  { step: 3, key: 'alloc_proposed', en: 'Allocation proposed', hi: 'आवंटन प्रस्तावित' },
  { step: 4, key: 'alloc_approved', en: 'Allocation approved', hi: 'आवंटन स्वीकृत' },
  { step: 5, key: 'stock_reserved', en: 'Inventory reserved', hi: 'स्टॉक आरक्षित' },
  { step: 6, key: 'cns_created', en: 'Consignment created', hi: 'खेप सृजित' },
  { step: 7, key: 'dispatch_auth', en: 'Dispatch authorized', hi: 'प्रेषण अधिकृत' },
  { step: 8, key: 'dispatched', en: 'Consignment dispatched', hi: 'खेप प्रेषित' },
  { step: 9, key: 'arrived', en: 'Arrival acknowledged', hi: 'आगमन पुष्ट' },
  { step: 10, key: 'inspected', en: 'Quantity & condition checked', hi: 'मात्रा एवं स्थिति जाँची' },
  { step: 11, key: 'receipt_recorded', en: 'Accepted delivery recorded', hi: 'स्वीकृत प्राप्ति दर्ज' },
  { step: 12, key: 'distributed', en: 'Community distribution recorded', hi: 'समुदाय वितरण दर्ज' },
  { step: 13, key: 'discrepancy', en: 'Discrepancies resolved', hi: 'विसंगतियाँ निपटाईं' },
  { step: 14, key: 'reconciled', en: 'Inventory & demand reconciled', hi: 'स्टॉक एवं मांग मिलान' },
  { step: 15, key: 'audit_done', en: 'Audit trail completed', hi: 'ऑडिट ट्रेल पूर्ण' },
];

export function consignmentStepNumber(
  status: ConsignmentStatus,
  distributedQty: number,
  acceptedQty: number,
  discrepancyResolved = false
): number {
  switch (status) {
    case 'created':
      return 6;
    case 'dispatch_approved':
      return 7;
    case 'in_transit':
      return 8;
    case 'arrived':
      return 9;
    case 'received_accepted':
      if (distributedQty >= acceptedQty && acceptedQty > 0) return 14;
      if (distributedQty > 0) return 12;
      return 11;
    case 'received_with_discrepancy':
      if (discrepancyResolved && distributedQty > 0) return 14;
      if (discrepancyResolved) return 13;
      if (distributedQty > 0) return 12;
      return 11;
    case 'rejected':
    case 'returned':
      return 13;
    case 'closed':
      return 15;
    case 'cancelled':
      return 6;
  }
}

export function canTransitionConsignment(
  from: ConsignmentStatus,
  to: ConsignmentStatus,
  counts?: { dispatchedQty: number; acceptedQty: number; damagedQty: number; shortageQty: number }
): { allowed: boolean; reason?: string } {
  const valid = CONSIGNMENT_TRANSITIONS[from] ?? [];
  if (!valid.includes(to)) {
    return {
      allowed: false,
      reason: `Invalid consignment transition '${from}' → '${to}'.`,
    };
  }
  if (to === 'received_accepted' || to === 'received_with_discrepancy') {
    if (!counts) {
      return { allowed: false, reason: 'Receipt counts are required to verify delivery.' };
    }
    const { dispatchedQty, acceptedQty, damagedQty, shortageQty } = counts;
    if (acceptedQty < 0 || damagedQty < 0 || shortageQty < 0) {
      return { allowed: false, reason: 'Accepted, damaged, and shortage quantities cannot be negative.' };
    }
    const sum = acceptedQty + damagedQty + shortageQty;
    if (Math.abs(sum - dispatchedQty) > 0.001) {
      return {
        allowed: false,
        reason: `Accounting mismatch: accepted (${acceptedQty}) + damaged (${damagedQty}) + shortage (${shortageQty}) = ${sum}, expected dispatched (${dispatchedQty}).`,
      };
    }
    if (to === 'received_accepted' && (damagedQty > 0 || shortageQty > 0)) {
      return {
        allowed: false,
        reason: 'Use received_with_discrepancy when damaged or shortage quantities are reported.',
      };
    }
  }
  return { allowed: true };
}

export const RELIEF_CENTER_TRANSITIONS: Record<ReliefCenterStatus, ReliefCenterStatus[]> = {
  preparing: ['open', 'closed'],
  open: ['at_capacity', 'temporarily_closed', 'closed'],
  at_capacity: ['open', 'temporarily_closed', 'closed'],
  temporarily_closed: ['open', 'closed'],
  closed: [],
};

export function isCapacityStale(capacityVerifiedAtIso: string, nowMs = Date.now()): boolean {
  const verifiedMs = Date.parse(capacityVerifiedAtIso);
  if (Number.isNaN(verifiedMs)) return true;
  return nowMs - verifiedMs > 6 * 60 * 60 * 1000; // > 6 hours
}

export function formatFreshnessHours(iso: string, nowMs = Date.now()): number {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return 999;
  return Math.max(0, Math.round(((nowMs - ts) / 3600000) * 10) / 10);
}
