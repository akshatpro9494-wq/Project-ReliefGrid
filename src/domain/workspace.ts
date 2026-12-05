import type {
  Allocation,
  AppNotification,
  AssistanceRequest,
  AuditLogEntry,
  Consignment,
  DeliveryEvent,
  DistributionEvent,
  DuplicateReview,
  Incident,
  InventoryBatch,
  InventoryMovement,
  OfflineOutboxItem,
  OperationalSettings,
  Organization,
  OrganizationApplication,
  Pledge,
  ReliefCenter,
  ReliefZone,
  Requirement,
  Reservation,
  TaskAssignment,
  VolunteerProfile,
  VolunteerTask,
  Warehouse,
} from './types';

export interface WorkspaceDataset {
  isSimulation: boolean;
  incident: Incident | null;
  incidents: Incident[];
  organizations: Organization[];
  orgApplications: OrganizationApplication[];
  governanceApplications?: OrganizationApplication[];
  governanceOrganizations?: Organization[];
  zones: ReliefZone[];
  centers: ReliefCenter[];
  requirements: Requirement[];
  warehouses: Warehouse[];
  batches: InventoryBatch[];
  movements: InventoryMovement[];
  pledges: Pledge[];
  allocations: Allocation[];
  reservations: Reservation[];
  consignments: Consignment[];
  deliveryEvents: DeliveryEvent[];
  distributions: DistributionEvent[];
  volunteers: VolunteerProfile[];
  tasks: VolunteerTask[];
  taskAssignments: TaskAssignment[];
  assistanceRequests: AssistanceRequest[];
  duplicateReviews: DuplicateReview[];
  auditLogs: AuditLogEntry[];
  notifications: AppNotification[];
  settings: OperationalSettings;
  configuredSettings?: OperationalSettings;
  seedOutbox: OfflineOutboxItem[];
}

export const DEFAULT_LIVE_SETTINGS: OperationalSettings = {
  settingsId: 'global',
  publicIncidentInfo: false,
  citizenRequests: false,
  orgOnboarding: false,
  volunteerRegistration: false,
  liveCommitments: false,
  allocationApprovals: false,
  dispatchManagement: false,
  distributionRecording: false,
  optionalAiEnabled: false,
  emergencySuspension: false,
  suspensionBanner: '',
  updatedByUid: 'system_default',
  updatedAt: '2026-12-05T00:00:00.000Z',
};

export function createEmptyLiveDataset(settings: OperationalSettings = DEFAULT_LIVE_SETTINGS): WorkspaceDataset {
  return {
    isSimulation: false,
    incident: null,
    incidents: [],
    organizations: [],
    orgApplications: [],
    zones: [],
    centers: [],
    requirements: [],
    warehouses: [],
    batches: [],
    movements: [],
    pledges: [],
    allocations: [],
    reservations: [],
    consignments: [],
    deliveryEvents: [],
    distributions: [],
    volunteers: [],
    tasks: [],
    taskAssignments: [],
    assistanceRequests: [],
    duplicateReviews: [],
    auditLogs: [],
    notifications: [],
    settings,
    seedOutbox: [],
  };
}
