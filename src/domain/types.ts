export type Language = 'en' | 'hi';

export type PortalId =
  | 'overview'
  | 'citizen'
  | 'volunteer'
  | 'ngo'
  | 'supplier'
  | 'admin'
  | 'account'
  | 'map';

export type PlatformRole =
  | 'citizen'
  | 'volunteer'
  | 'supplier'
  | 'org_user'
  | 'platform_admin';

export type OrgType = 'ngo' | 'ddma_govt' | 'municipal' | 'supplier';
export type VerificationStatus =
  | 'pending_verification'
  | 'verified'
  | 'suspended'
  | 'revoked';

export type OrgMemberRole =
  | 'org_admin'
  | 'org_staff'
  | 'warehouse_manager'
  | 'dispatcher';

export type IncidentRole =
  | 'incident_coordinator'
  | 'verifier'
  | 'logistics_observer'
  | 'responder';

export type IncidentType =
  | 'flood'
  | 'earthquake'
  | 'storm'
  | 'heatwave'
  | 'landslide'
  | 'other';

export type IncidentStatus =
  | 'draft'
  | 'under_verification'
  | 'approved'
  | 'active'
  | 'recovery'
  | 'closed'
  | 'archived';

export type AccessibilityStatus =
  | 'accessible'
  | 'restricted'
  | 'cut_off'
  | 'unassessed';

export type VisibilityTier =
  | 'public'
  | 'incident_restricted'
  | 'org_restricted'
  | 'sensitive';

export type ReliefCenterStatus =
  | 'preparing'
  | 'open'
  | 'at_capacity'
  | 'temporarily_closed'
  | 'closed';

export type ResourceCategory =
  | 'drinking_water'
  | 'packaged_food'
  | 'hygiene'
  | 'clothing'
  | 'blankets'
  | 'shelter_materials'
  | 'sanitation'
  | 'medical_supplies'
  | 'transport_capacity'
  | 'logistical_equipment'
  | 'other_approved';

export type BatchCondition =
  | 'new'
  | 'good'
  | 'usable_minor_wear'
  | 'damaged'
  | 'expired';

export type MovementType =
  | 'intake'
  | 'reserve'
  | 'release_reservation'
  | 'dispatch'
  | 'accept_delivery'
  | 'damage'
  | 'expire'
  | 'adjustment'
  | 'return';

export type PledgeStatus =
  | 'submitted'
  | 'under_review'
  | 'approved'
  | 'partially_committed'
  | 'fully_committed'
  | 'withdrawn'
  | 'expired'
  | 'fulfilled';

export type AllocationStatus =
  | 'proposed'
  | 'approved'
  | 'partially_fulfilled'
  | 'fulfilled'
  | 'rejected'
  | 'cancelled'
  | 'expired';

export type ReservationStatus =
  | 'active'
  | 'partially_dispatched'
  | 'completed'
  | 'released'
  | 'expired';

export type ConsignmentStatus =
  | 'created'
  | 'dispatch_approved'
  | 'in_transit'
  | 'arrived'
  | 'received_accepted'
  | 'received_with_discrepancy'
  | 'rejected'
  | 'returned'
  | 'cancelled'
  | 'closed';

export type AssistanceRequestStatus =
  | 'submitted'
  | 'under_review'
  | 'verified_linked'
  | 'potential_duplicate'
  | 'merged'
  | 'rejected'
  | 'fulfilled_proxy'
  | 'withdrawn';

export type SyncState =
  | 'locally_saved'
  | 'pending_sync'
  | 'synchronizing'
  | 'server_accepted'
  | 'conflict_detected'
  | 'rejected'
  | 'requires_manual_intervention';

export interface AllowedUnit {
  unit: string;
  label: string;
  labelHi: string;
  multiplierToBase: number;
}

export interface ResourceCatalogItem {
  resourceId: string;
  category: ResourceCategory;
  name: string;
  nameHi: string;
  baseUnit: string;
  baseUnitHi: string;
  allowedUnits: AllowedUnit[];
  isPerishable: boolean;
  requiresMedicalAuth: boolean;
  isDiscrete: boolean;
  unitWeightKg: number;
  active: boolean;
}

export interface Organization {
  orgId: string;
  name: string;
  orgType: OrgType;
  registrationNumber: string;
  verificationStatus: VerificationStatus;
  applicantUid: string;
  operatingDistricts: string[];
  contactEmail: string;
  contactPhone: string;
  enrolledIncidentIds: string[];
  verifiedByUid?: string;
  createdAt: string;
  updatedAt: string;
}

export interface OrganizationApplication {
  appId: string;
  applicantUid: string;
  orgName: string;
  orgType: OrgType;
  registrationNumber: string;
  operatingDistricts: string[];
  contactEmail: string;
  contactPhone: string;
  status: 'submitted' | 'under_review' | 'approved' | 'rejected';
  reviewNotes?: string;
  createdOrgId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Incident {
  incidentId: string;
  title: string;
  titleHi: string;
  incidentType: IncidentType;
  status: IncidentStatus;
  publicVisible: boolean;
  officialReference: string;
  district: string;
  state: string;
  leadOrgId: string;
  bbox: [number, number, number, number];
  polygonCoords: [number, number][];
  operationalStart: string;
  operationalEnd?: string;
  lastVerifiedAt: string;
  dataFreshnessAt: string;
  isSimulation: boolean;
}

export interface RoadClosure {
  id: string;
  description: string;
  verifiedAt: string;
  verifiedByUid: string;
}

export interface ReliefZone {
  zoneId: string;
  incidentId: string;
  name: string;
  nameHi: string;
  polygonCoords: [number, number][];
  centroid: { lat: number; lng: number };
  geohash: string;
  estimatedAffectedPop: number;
  accessibilityStatus: AccessibilityStatus;
  verifiedAlternativeTransport?: boolean;
  roadClosures: RoadClosure[];
  remotenessScore: number; // 0..1
  lastAssessedAt: string;
  visibilityTier: 'public' | 'incident_restricted';
}

export interface ReliefCenter {
  centerId: string;
  incidentId: string;
  zoneId: string;
  orgId: string;
  name: string;
  nameHi?: string;
  visibilityTier: VisibilityTier;
  location: { lat: number | null; lng: number | null; geohash: string; addressText: string };
  operationalStatus: ReliefCenterStatus;
  verifiedCapacity: number;
  reportedOccupancy: number;
  capacityVerifiedAt: string;
  accessibilityFeatures: string[];
  availableResources: string[];
  contactChannel: string;
  operationalHours: string;
  admissionProcedure: string;
  publicVisible: boolean;
}

export interface Requirement {
  requirementId: string;
  incidentId: string;
  zoneId: string;
  resourceId: string;
  category: ResourceCategory;
  baseUnit: string;
  periodKey: string;
  periodStart: string;
  periodEnd: string;
  requestedQty: number;
  verifiedQty: number; // R
  deliveredQty: number; // D (last-mile accepted/distributed)
  committedQty: number; // C (active reservations not yet delivered)
  unallocatedQty: number; // U = max(0, R - D - C)
  priorityLevel: 1 | 2 | 3 | 4 | 5;
  verificationStatus: 'pending' | 'verified' | 'revised' | 'closed';
  verificationSource: string;
  verifiedByUid?: string;
  version: number;
  lastUpdatedAt: string;
}

export interface Warehouse {
  warehouseId: string;
  orgId: string;
  name: string;
  district: string;
  location: { lat: number; lng: number; geohash: string; addressText: string };
  visibilityTier: 'org_restricted' | 'incident_restricted' | 'sensitive';
  status: 'active' | 'full' | 'inactive';
  coldChainCapable: boolean;
  enrolledIncidentIds: string[];
  transportCapacityKg: number;
}

export interface InventoryBatch {
  batchId: string;
  warehouseId: string;
  orgId: string;
  resourceId: string;
  baseUnit: string;
  lotCode: string;
  onHandQty: number;
  reservedQty: number;
  availableQty: number; // onHandQty - reservedQty
  incomingQty: number;
  dispatchedQty: number;
  damagedQty: number;
  expiredQty: number;
  condition: BatchCondition;
  expiryDate: string | null;
  medicalAuthorized: boolean;
  version: number;
  updatedAt: string;
}

export interface InventoryMovement {
  movementId: string;
  batchId: string;
  warehouseId: string;
  orgId: string;
  movementType: MovementType;
  deltaOnHand: number;
  deltaReserved: number;
  deltaDispatched: number;
  referenceType: 'pledge' | 'reservation' | 'consignment' | 'manual_audit';
  referenceId: string;
  reason: string;
  actorUid: string;
  createdAt: string;
}

export interface Pledge {
  pledgeId: string;
  supplierUid: string;
  supplierName: string;
  supplierOrgId?: string;
  incidentId: string;
  resourceId: string;
  offeredQty: number;
  committedQty: number;
  fulfilledQty: number;
  originalUnit: string;
  normalizedQty: number;
  baseUnit: string;
  condition: 'new' | 'good' | 'refurbished';
  expiryDate: string | null;
  availableFrom: string;
  availableUntil: string;
  logisticsMode: 'supplier_delivery' | 'pickup_required';
  pickupLocation?: string;
  location?: { lat: number; lng: number };
  restrictions?: string;
  status: PledgeStatus;
  verifiedPhysically: boolean;
  version: number;
  createdAt: string;
}

export interface AllocationExplanation {
  reason: string;
  scoreBreakdown: {
    priority: number;
    deadline: number;
    remoteness: number;
    unmetRatio: number;
    totalScore: number;
  };
  constraintsApplied: string[];
  remainingUnmetAfter: number;
  uncertaintyFlags: string[];
  algorithm: 'baseline_heuristic' | 'min_cost_equity' | 'manual';
  requiresCoordinatorApproval: true;
  distanceKm: number;
}

export interface Allocation {
  allocationId: string;
  incidentId: string;
  requirementId: string;
  zoneId: string;
  resourceId: string;
  sourceType: 'inventory_batch' | 'pledge';
  sourceId: string;
  sourceOrgId: string;
  proposedQty: number;
  approvedQty: number;
  baseUnit: string;
  status: AllocationStatus;
  proposalOrigin: 'coordinator' | 'ngo_offer' | 'algorithm_recommendation';
  explanation: AllocationExplanation;
  overrideJustification?: string;
  proposedByUid: string;
  approvedByUid?: string;
  approvedAt?: string;
  idempotencyKey: string;
  createdAt: string;
}

export interface Reservation {
  reservationId: string;
  allocationId: string;
  incidentId: string;
  requirementId: string;
  sourceType: 'inventory_batch' | 'pledge';
  sourceId: string;
  sourceOrgId: string;
  reservedQty: number;
  dispatchedQty: number;
  deliveredQty: number;
  status: ReservationStatus;
  expiresAt: string;
  version: number;
  createdAt: string;
}

export interface Consignment {
  consignmentId: string;
  qrToken: string; // opaque rgc_<ID>, strictly zero PII
  incidentId: string;
  allocationId: string;
  reservationId: string;
  sourceOrgId: string;
  destinationType: 'warehouse' | 'relief_center' | 'distribution_point';
  destinationId: string;
  destinationName: string;
  destinationZoneId: string;
  resourceId: string;
  baseUnit: string;
  dispatchedQty: number;
  acceptedQty: number;
  damagedQty: number;
  shortageQty: number;
  distributedQty: number;
  status: ConsignmentStatus;
  vehicleInfo?: string;
  assignedVolunteerUid?: string;
  dispatchedAt?: string;
  arrivedAt?: string;
  discrepancyNotes?: string;
  discrepancyResolved?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface DeliveryEvent {
  eventId: string;
  consignmentId: string;
  incidentId: string;
  eventType:
    | 'dispatch_verified'
    | 'handover'
    | 'arrival_acknowledged'
    | 'receipt_verified'
    | 'discrepancy_reported'
    | 'rejected'
    | 'returned';
  acceptedQty: number;
  damagedQty: number;
  shortageQty: number;
  notes?: string;
  scanMethod: 'qr_camera' | 'manual_code';
  actorUid: string;
  createdAt: string;
}

export interface DistributionEvent {
  distributionId: string;
  consignmentId: string;
  incidentId: string;
  zoneId: string;
  centerId?: string;
  orgId: string;
  resourceId: string;
  distributedQty: number;
  baseUnit: string;
  beneficiaryHouseholdsCount: number; // aggregate count only — zero survivor PII
  distributionLocationTier: 'relief_center' | 'distribution_point';
  recordedByUid: string;
  createdAt: string;
}

export interface VerifiedQualification {
  code: string;
  label: string;
  verifiedByOrgId: string;
  verifiedAt: string;
  expiresAt: string;
}

export interface AvailabilitySlot {
  dayOfWeek: number; // 0..6
  startHour: number;
  endHour: number;
}

export interface VolunteerProfile {
  uid: string;
  displayName: string;
  ageBracket: '18_plus' | 'under_18';
  skills: string[];
  verifiedQualifications: VerifiedQualification[];
  languages: string[];
  availabilitySlots: AvailabilitySlot[];
  availabilityText?: string;
  preferredDistricts: string[];
  affiliatedOrgId?: string;
  verificationStatus: 'pending' | 'verified';
  activeAssignmentsCount: number;
  maxConcurrentTasks: number;
  safetyPolicyAcceptedAt: string;
}

export type TaskCategory =
  | 'admin'
  | 'warehouse'
  | 'inventory'
  | 'translation'
  | 'food_packaging'
  | 'data_entry'
  | 'distribution_assist'
  | 'specialized_medical'
  | 'specialized_rescue';

export interface VolunteerTask {
  taskId: string;
  incidentId: string;
  zoneId?: string;
  orgId: string;
  title: string;
  titleHi?: string;
  category: TaskCategory;
  isHazardousOrSpecialized: boolean;
  requiredQualifications: string[];
  requiredLanguages: string[];
  minAge18: boolean;
  slotsNeeded: number;
  slotsFilled: number;
  shiftStart: string;
  shiftEnd: string;
  district: string;
  status: 'open' | 'assigned' | 'in_progress' | 'completed' | 'cancelled';
}

export interface TaskAssignment {
  assignmentId: string;
  taskId: string;
  incidentId: string;
  uid: string;
  status: 'proposed' | 'accepted' | 'declined' | 'active' | 'completed' | 'cancelled';
  safetyAcknowledged: boolean;
  approvedByUid?: string;
  hoursLogged?: number;
  completionNotes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AssistanceRequest {
  requestId: string;
  trackingToken: string; // shown once to citizen; only hash persisted on server/Firestore
  trackingTokenHash: string;
  reporterUid?: string;
  incidentId: string;
  zoneId?: string;
  localityText: string;
  approxGeo?: { lat: number; lng: number; geohash: string };
  locationSource: 'gps' | 'manual';
  category: ResourceCategory;
  resourceId?: string;
  requestedQty: number;
  description: string;
  contactChannel?: string;
  consentGiven: boolean;
  photoPreviewName?: string;
  status: AssistanceRequestStatus;
  linkedRequirementId?: string;
  duplicateGroupId?: string;
  clientOperationId: string;
  createdAt: string;
  updatedAt: string;
}

export interface DuplicateReview {
  reviewId: string;
  incidentId: string;
  primaryRequestId: string;
  candidateRequestId: string;
  similarityScore: number;
  matchSignals: string[];
  decision: 'pending' | 'confirmed_duplicate' | 'distinct_households' | 'appealed';
  decidedByUid?: string;
  decisionReason?: string;
  createdAt: string;
}

export interface OperationalSettings {
  settingsId: 'global';
  publicIncidentInfo: boolean;
  citizenRequests: boolean;
  orgOnboarding: boolean;
  volunteerRegistration: boolean;
  liveCommitments: boolean;
  allocationApprovals: boolean;
  dispatchManagement: boolean;
  distributionRecording: boolean;
  optionalAiEnabled: boolean;
  emergencySuspension: boolean;
  suspensionBanner: string;
  updatedByUid: string;
  updatedAt: string;
}

export interface AuditLogEntry {
  auditId: string;
  actorUid: string;
  actorRole: string;
  action: string;
  targetCollection: string;
  targetId: string;
  incidentId?: string;
  orgId?: string;
  reason?: string;
  summary: string;
  createdAt: string;
}

export interface AppNotification {
  notificationId: string;
  recipientUid: string;
  incidentId?: string;
  type: string;
  title: string;
  body: string;
  read: boolean;
  createdAt: string;
}

export interface InfeasibilityReport {
  requirementId: string;
  zoneId: string;
  zoneName: string;
  resourceId: string;
  reason:
    | 'ACCESS_CUT_OFF_NO_VERIFIED_ROUTE'
    | 'INSUFFICIENT_COMPATIBLE_SUPPLY_OR_TRANSPORT'
    | 'MEDICAL_AUTHORIZATION_REQUIRED'
    | 'ALL_MATCHING_BATCHES_EXPIRED';
  shortfallQty: number;
  baseUnit: string;
  detail: string;
}

export interface SolverWeights {
  priority: number; // alpha
  deadline: number; // beta
  remoteness: number; // gamma
  unmetRatio: number; // delta
}

export interface OfflineOutboxItem {
  opId: string;
  idempotencyKey: string;
  ownerUid: string;
  type: 'citizen_request' | 'delivery_ack' | 'distribution_log' | 'task_status' | 'pledge_submit';
  label: string;
  payload: Record<string, unknown>;
  attachmentName?: string;
  syncState: SyncState;
  retryCount: number;
  nextRetryAt: number | null;
  lastError?: string;
  conflictDetail?: string;
  createdAt: string;
  updatedAt: string;
}
