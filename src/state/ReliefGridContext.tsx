import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { User } from 'firebase/auth';
import { computeAuthoritativeMetrics, type AuthoritativeMetrics } from '../domain/analytics';
import { CATALOG_BY_ID } from '../domain/catalog';
import { coarsenCoordinates, detectDuplicateCandidates, geohashEncode } from '../domain/duplicates';
import {
  canTransitionConsignment,
  canTransitionIncident,
  canTransitionPledge,
} from '../domain/fsm';
import {
  AtomicReservationStore,
  computeUnmetDemand,
  reconcileDeliveryOnRequirement,
} from '../domain/inventory';
import {
  deterministicTokenHash,
  generateOpaqueQrToken,
  generateOpaqueTrackingToken,
} from '../domain/qr';
import { createEmptyLiveDataset, type WorkspaceDataset } from '../domain/workspace';
import { evaluateVolunteerEligibility } from '../domain/volunteers';
import type {
  AccessibilityStatus,
  Allocation,
  AssistanceRequest,
  AuditLogEntry,
  BatchCondition,
  Consignment,
  ConsignmentStatus,
  DistributionEvent,
  IncidentStatus,
  InventoryBatch,
  Language,
  OfflineOutboxItem,
  OperationalSettings,
  OrgType,
  Pledge,
  PledgeStatus,
  PortalId,
  ResourceCategory,
  VolunteerProfile,
} from '../domain/types';
import {
  deleteOutboxItem,
  listOutboxItems,
  purgePrivateOfflineData,
  upsertOutboxItem,
} from '../offline/offlineStore';
import type { LiveConnectionStatus } from '../services/firebase';
import type { PersistedUserProfile } from '../services/firestoreOps';

export interface ApiHealthSnapshot {
  worker?: {
    available: boolean;
    runtime: string;
    edgeRateLimiterBound: boolean;
    staticAssetsBound: boolean;
  };
  app: {
    status: string;
    name: string;
    version: string;
    environment: string;
    simulationModeEnv: boolean;
  };
  config: {
    firebaseClientConfigured: boolean;
    firebaseAccessEnabled?: boolean;
    firebaseAuthConfigured: boolean;
    tokenVerifierMode?: string;
    firestoreDatabaseConfigured: boolean;
    firestoreAdapterMode?: string;
    serviceAccountConfigured?: boolean;
    storageBucketConfigured: boolean;
    privatePhotoStorageAvailable?: boolean;
    aiProvider: string;
    aiKeyConfigured: boolean;
    cronSecretConfigured?: boolean;
  };
  liveVerification: {
    note: string;
    firestoreRestProbe?: {
      checked: boolean;
      reachable: boolean;
      rulesResponding: boolean;
      detail: string;
    };
    firestorePersistenceVerified: boolean;
    storageBucketProvisioned: string;
  };
  checkedAt: string;
}

const VALID_PORTALS: PortalId[] = [
  'overview',
  'map',
  'citizen',
  'volunteer',
  'ngo',
  'supplier',
  'admin',
  'account',
];

function parsePortalFromLocation(): PortalId {
  if (typeof window === 'undefined') return 'overview';
  const seg = window.location.pathname.replace(/^\/+|\/+$/g, '').split('/')[0]?.toLowerCase();
  if (seg && VALID_PORTALS.includes(seg as PortalId)) return seg as PortalId;
  return 'overview';
}

function shouldAutoStartSimulation(): boolean {
  if (!import.meta.env.DEV || typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  return (
    params.get('sim') === '1' ||
    params.get('sim') === 'true' ||
    params.get('autostart') === '1' ||
    import.meta.env.VITE_SIMULATION_MODE === 'true'
  );
}

interface ToastMessage {
  id: string;
  tone: 'emerald' | 'amber' | 'red';
  text: string;
}

interface ReliefGridContextValue {
  portal: PortalId;
  setPortal: (p: PortalId) => void;
  lang: Language;
  setLang: (l: Language) => void;
  mode: 'live' | 'simulation';
  enterSimulation: () => void;
  exitSimulation: () => void;
  resetSimulation: () => void;
  dataset: WorkspaceDataset;
  metrics: AuthoritativeMetrics;
  authUser: User | null;
  profile: PersistedUserProfile | null;
  authLoading: boolean;
  personalWorkspaceLoading: boolean;
  incidentCoordinator: boolean;
  handleSignIn: () => Promise<void>;
  handleSignOut: () => Promise<void>;
  saveAccountName: (name: string) => Promise<void>;
  retryAccount: () => void;
  liveConnection: LiveConnectionStatus | null;
  health: ApiHealthSnapshot | null;
  publicDataLoading: boolean;
  refreshHealth: (verifyRest?: boolean) => Promise<void>;
  isOnline: boolean;
  simulateOffline: boolean;
  setSimulateOffline: (v: boolean) => void;
  outbox: OfflineOutboxItem[];
  syncDrawerOpen: boolean;
  setSyncDrawerOpen: (v: boolean) => void;
  syncAllPending: () => Promise<void>;
  retryOutboxItem: (opId: string) => Promise<void>;
  resolveOutboxConflict: (opId: string, resolution: 'accept_server' | 'retry_new_key') => Promise<void>;
  discardOutboxItem: (opId: string) => Promise<void>;
  toast: ToastMessage | null;
  notify: (text: string, tone?: 'emerald' | 'amber' | 'red') => void;
  dismissToast: () => void;
  // Interactive workflow actions
  submitCitizenRequest: (input: {
    incidentId: string;
    localityText: string;
    locationSource: 'gps' | 'manual';
    lat?: number;
    lng?: number;
    category: ResourceCategory;
    requestedQty: number;
    description: string;
    contactChannel?: string;
    photoPreviewName?: string;
  }) => Promise<{ queuedOffline: boolean; trackingToken: string; requestId: string; duplicateFlagged: boolean }>;
  withdrawCitizenRequest: (requestId: string) => Promise<void>;
  submitOrgApplication: (input: {
    orgName: string;
    orgType: OrgType;
    registrationNumber: string;
    operatingDistricts: string[];
    contactEmail: string;
    contactPhone: string;
  }) => Promise<void>;
  reviewOrgApplication: (appId: string, decision: 'approved' | 'rejected', notes: string) => void;
  setOrganizationStatus: (orgId: string, status: 'verified' | 'suspended' | 'revoked') => void;
  transitionIncidentStatus: (nextStatus: IncidentStatus, officialRef: string) => { ok: boolean; error?: string };
  updateZoneAccessibility: (zoneId: string, status: AccessibilityStatus, altTransport?: boolean) => void;
  verifyOrReviseRequirement: (requirementId: string, verifiedQty: number, priorityLevel: 1 | 2 | 3 | 4 | 5) => void;
  intakeInventoryBatch: (input: {
    warehouseId: string;
    resourceId: string;
    lotCode: string;
    qty: number;
    condition: BatchCondition;
    expiryDate: string | null;
    medicalAuthorized: boolean;
    reason: string;
  }) => Promise<boolean>;
  adjustInventoryBatch: (batchId: string, deltaOnHand: number, reason: string) => void;
  submitPledge: (input: {
    incidentId: string;
    resourceId: string;
    offeredQty: number;
    originalUnit: string;
    normalizedQty: number;
    baseUnit: string;
    condition: 'new' | 'good' | 'refurbished';
    expiryDate: string | null;
    availableFrom: string;
    availableUntil: string;
    logisticsMode: 'supplier_delivery' | 'pickup_required';
    pickupLocation?: string;
    restrictions?: string;
  }) => Promise<void>;
  transitionPledgeStatus: (pledgeId: string, nextStatus: PledgeStatus) => Promise<{ ok: boolean; error?: string }>;
  approveAllocationAtomic: (input: {
    allocationId?: string;
    requirementId: string;
    sourceType: 'inventory_batch' | 'pledge';
    sourceId: string;
    requestedQty: number;
    idempotencyKey: string;
    overrideJustification?: string;
  }) => Promise<{ ok: boolean; status: string; reservedQty: number; message: string }>;
  createConsignmentFromReservation: (input: {
    reservationId: string;
    destinationType: 'warehouse' | 'relief_center' | 'distribution_point';
    destinationId: string;
    destinationName: string;
    destinationZoneId: string;
    qty: number;
    vehicleInfo?: string;
  }) => { ok: boolean; consignment?: Consignment; error?: string };
  advanceConsignmentStatus: (input: {
    consignmentId: string;
    nextStatus: ConsignmentStatus;
    acceptedQty?: number;
    damagedQty?: number;
    shortageQty?: number;
    notes?: string;
    scanMethod?: 'qr_camera' | 'manual_code';
  }) => { ok: boolean; error?: string };
  recordDistribution: (input: {
    consignmentId: string;
    distributedQty: number;
    beneficiaryHouseholdsCount: number;
    locationTier: 'relief_center' | 'distribution_point';
  }) => { ok: boolean; error?: string };
  saveVolunteerProfile: (input: Pick<
    VolunteerProfile,
    'displayName' | 'ageBracket' | 'skills' | 'languages' | 'preferredDistricts' | 'maxConcurrentTasks' | 'availabilityText'
  >) => Promise<void>;
  assignVolunteerTask: (taskId: string, actorMode: 'self' | 'coordinator', volunteerUid?: string) => Promise<{
    ok: boolean;
    error?: string;
  }>;
  updateTaskAssignmentStatus: (
    assignmentId: string,
    status: 'accepted' | 'declined' | 'active' | 'completed' | 'cancelled',
    hoursLogged?: number,
    notes?: string
  ) => void;
  decideDuplicateReview: (
    reviewId: string,
    decision: 'confirmed_duplicate' | 'distinct_households' | 'appealed',
    reason: string
  ) => void;
  resolveDiscrepancy: (consignmentId: string, note: string) => void;
  updateOperationalSettings: (
    changes: Partial<Omit<OperationalSettings, 'settingsId' | 'updatedAt' | 'updatedByUid'>>,
    reason: string,
  ) => Promise<void>;
  markNotificationRead: (notificationId: string) => void;
  activeVolunteerUid: string;
}

const ReliefGridContext = createContext<ReliefGridContextValue | null>(null);

export function ReliefGridProvider({ children }: { children: ReactNode }) {
  const [portal, setPortalState] = useState<PortalId>(parsePortalFromLocation);
  const [lang, setLangState] = useState<Language>(() => {
    if (typeof window === 'undefined') return 'en';
    return window.localStorage.getItem('rg_lang') === 'hi' ? 'hi' : 'en';
  });
  const [mode, setMode] = useState<'live' | 'simulation'>('live');
  const [liveData, setLiveData] = useState(() => createEmptyLiveDataset());
  const [simData, setSimData] = useState(() => createEmptyLiveDataset());

  const [authUser, setAuthUser] = useState<User | null>(null);
  const currentUid = useRef<string | undefined>(undefined);
  const [profile, setProfile] = useState<PersistedUserProfile | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [personalWorkspaceLoading, setPersonalWorkspaceLoading] = useState(false);
  const [accountAttempt, setAccountAttempt] = useState(0);
  const [coordinatorKey, setCoordinatorKey] = useState<string | null>(null);
  const incidentId = liveData.incident?.incidentId;
  const membershipKey = authUser && incidentId ? incidentId + '_' + authUser.uid : null;
  const incidentCoordinator = membershipKey !== null && membershipKey === coordinatorKey;
  const [liveConnection, setLiveConnection] = useState<LiveConnectionStatus | null>(null);
  const [publicDataLoading, setPublicDataLoading] = useState(true);
  const [health, setHealth] = useState<ApiHealthSnapshot | null>(null);
  const firebaseEnabled = import.meta.env.DEV || health?.config.firebaseAccessEnabled === true;

  const [navigatorOnline, setNavigatorOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine
  );
  const [simulateOffline, setSimulateOffline] = useState(false);
  const isOnline = navigatorOnline && !simulateOffline;

  const [outbox, setOutbox] = useState<OfflineOutboxItem[]>([]);
  const [syncDrawerOpen, setSyncDrawerOpen] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const notify = useCallback((text: string, tone: 'emerald' | 'amber' | 'red' = 'emerald') => {
    const id = `t_${Date.now()}`;
    setToast({ id, tone, text });
    window.setTimeout(() => {
      setToast((prev) => (prev?.id === id ? null : prev));
    }, 4500);
  }, []);

  const dismissToast = useCallback(() => setToast(null), []);

  // Sync SPA deep-link routes with browser history
  const setPortal = useCallback((next: PortalId) => {
    setPortalState(next);
    if (typeof window !== 'undefined') {
      const targetPath = next === 'overview' ? '/' : `/${next}`;
      const qs = window.location.search;
      if (window.location.pathname !== targetPath) {
        window.history.pushState({ portal: next }, '', `${targetPath}${qs}`);
      }
    }
  }, []);

  useEffect(() => {
    const onPop = () => setPortalState(parsePortalFromLocation());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Online / offline listeners
  useEffect(() => {
    const goOnline = () => setNavigatorOnline(true);
    const goOffline = () => setNavigatorOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  // Refresh /api/health
  const refreshHealth = useCallback(async (verifyRest = false) => {
    try {
      const res = await fetch(verifyRest ? '/api/health?verify=1' : '/api/health', {
        headers: { Accept: 'application/json' },
      });
      if (res.ok) {
        const data = (await res.json()) as ApiHealthSnapshot;
        setHealth(data);
      }
    } catch {
      // Offline or unreachable
    }
  }, []);

  // Load public data after the shell renders.
  useEffect(() => {
    void refreshHealth(false);
  }, [refreshHealth]);

  useEffect(() => {
    if (!firebaseEnabled) {
      setPublicDataLoading(false);
      return;
    }
    let current = true;
    setPublicDataLoading(true);
    void import('../services/firestoreOps').then(async (firestore) => {
      const status = await firestore.testFirestoreConnection();
      if (!current) return;
      setLiveConnection(status);
      if (status.reachable) {
        const settings = await firestore.loadOperationalSettings();
        if (!current) return;
        if (!settings.publicIncidentInfo) {
          setLiveData((prev) => ({ ...prev, settings, incidents: [], incident: null, centers: [] }));
          setPublicDataLoading(false);
          return;
        }
        void Promise.allSettled([
          firestore.loadPublicIncidentsLive(),
          firestore.loadPublicReliefCentersLive(),
        ]).then(([incRes, ctrRes]) => {
          if (!current) return;
          setPublicDataLoading(false);
          if (incRes.status === 'rejected' || ctrRes.status === 'rejected') {
            setLiveConnection({ ...status, reachable: false });
          }
          setLiveData((prev) => {
            const incidents = incRes.status === 'fulfilled' ? incRes.value : prev.incidents;
            const centers = ctrRes.status === 'fulfilled' ? ctrRes.value : prev.centers;
            return {
              ...prev,
              settings,
              incidents,
              incident: incidents[0] ?? null,
              centers,
            };
          });
        });
      } else {
        setPublicDataLoading(false);
      }
    }).catch(() => {
      if (!current) return;
      setPublicDataLoading(false);
      setLiveConnection({ checked: true, reachable: false, offlineDetected: !navigator.onLine, detail: '', checkedAt: new Date().toISOString() });
    });
    return () => { current = false; };
  }, [firebaseEnabled]);

  useEffect(() => {
    if (!firebaseEnabled) {
      setAuthLoading(false);
      return;
    }
    let unsubscribe: (() => void) | undefined;
    let current = true;
    let authChange = 0;
    void import('../services/firestoreOps').then((firestore) => {
      if (!current) return;
      void firestore.completeGoogleRedirect().catch(() => {
        if (current) notify(window.localStorage.getItem('rg_lang') === 'hi'
          ? 'साइन इन पूरा नहीं हुआ। फिर कोशिश करें।'
          : 'Sign-in could not be completed. Please try again.', 'red');
      });
      unsubscribe = firestore.watchAuth(async (user) => {
        const change = ++authChange;
        const isCurrent = () => current && change === authChange;
        currentUid.current = user?.uid;
        setAuthUser(user);
        setPersonalWorkspaceLoading(Boolean(user));
        setProfile(null);
        setCoordinatorKey(null);
        setOutbox([]);
        setLiveData((prev) => ({
          ...createEmptyLiveDataset(prev.settings), incident: prev.incident,
          incidents: prev.incidents, centers: prev.centers,
        }));
        if (!user) {
          setAuthLoading(false);
          return;
        }
        setAuthLoading(true);
        try {
          const profile = await firestore.ensureUserProfile(user, lang);
          if (!isCurrent()) return;
          setProfile(profile);
          setAuthLoading(false);
          if (profile.status === 'active') {
            void firestore.loadOperationalSettings().then((settings) => firestore.loadPersonalWorkspace(user.uid, settings.volunteerRegistration))
              .then((data) => { if (isCurrent()) setLiveData((prev) => ({ ...prev, ...data })); })
              .catch(() => undefined).finally(() => { if (isCurrent()) setPersonalWorkspaceLoading(false); });
            void firestore.loadOrganizationWorkspace(user.uid)
              .then((data) => { if (isCurrent()) setLiveData((prev) => ({ ...prev, ...data })); }).catch(() => undefined);
            if (profile.isPlatformAdmin) {
              void firestore.loadGovernanceWorkspace()
                .then((data) => { if (isCurrent()) setLiveData((prev) => ({ ...prev, ...data })); }).catch(() => undefined);
            }
          } else setPersonalWorkspaceLoading(false);
        } catch {
          // Protected workspaces stay unavailable until the account's authorization is known.
          if (isCurrent()) setPersonalWorkspaceLoading(false);
        } finally {
          if (isCurrent()) setAuthLoading(false);
        }
      });
    }).catch(() => { if (current) setAuthLoading(false); });
    return () => {
      current = false;
      unsubscribe?.();
    };
    // The subscription must survive language changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firebaseEnabled, notify, accountAttempt]);

  useEffect(() => {
    if (!authUser || !incidentId) return;
    let current = true;
    void import('../services/firestoreOps').then((firestore) => firestore.hasCoordinatorMembership(incidentId, authUser.uid))
      .then((allowed) => { if (current) setCoordinatorKey(allowed ? membershipKey : null); })
      .catch(() => { if (current) setCoordinatorKey(null); });
    return () => { current = false; };
  }, [authUser, incidentId, membershipKey]);

  // Load IndexedDB outbox items (merged with simulation seed outbox in sim mode)
  useEffect(() => {
    const owner = mode === 'simulation' ? 'sim_user' : authUser?.uid ?? 'anon_local';
    let current = true;
    setOutbox([]);
    void listOutboxItems(owner).then((rows) => {
      if (!current) return;
      if (mode === 'simulation' && rows.length === 0) {
        setOutbox(simData.seedOutbox);
      } else {
        setOutbox(rows);
      }
    });
    return () => { current = false; };
  }, [mode, authUser?.uid, simData.seedOutbox]);

  const setLang = useCallback(
    (next: Language) => {
      setLangState(next);
      if (typeof window !== 'undefined') {
        window.localStorage.setItem('rg_lang', next);
        document.documentElement.lang = next;
      }
      if (authUser && mode === 'live') {
        void import('../services/firestoreOps').then((firestore) => firestore.updateUserLanguage(authUser.uid, next)).catch(() => undefined);
      }
    },
    [authUser, mode]
  );

  const enterSimulation = useCallback(async () => {
    if (!import.meta.env.DEV) return;
    const { buildSimulationDataset } = await import('../domain/simulation');
    setSimData(buildSimulationDataset());
    setMode('simulation');
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('sim', '1');
      window.history.replaceState({}, '', url.pathname + url.search);
    }
    notify('Entered isolated Simulation Sandbox (SIM-2026-KAVERI-FLOOD). No live Firestore writes.', 'amber');
  }, [notify]);

  useEffect(() => {
    if (import.meta.env.DEV && shouldAutoStartSimulation()) void enterSimulation();
  }, [enterSimulation]);

  const exitSimulation = useCallback(() => {
    setMode('live');
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.delete('sim');
      url.searchParams.delete('autostart');
      window.history.replaceState({}, '', url.pathname + url.search);
    }
    notify('Returned to Live Firebase mode.', 'emerald');
  }, [notify]);

  const resetSimulation = useCallback(async () => {
    if (!import.meta.env.DEV) return;
    const { buildSimulationDataset } = await import('../domain/simulation');
    const fresh = buildSimulationDataset();
    setSimData(fresh);
    setOutbox(fresh.seedOutbox);
    notify('Simulation dataset reset to canonical baseline.', 'amber');
  }, [notify]);

  const handleSignIn = useCallback(async () => {
    if (!firebaseEnabled) {
      notify(lang === 'hi' ? 'खाता और राहत सेवाएँ अभी उपलब्ध नहीं हैं।' : 'Account access and relief operations are currently unavailable.', 'amber');
      return;
    }
    try {
      const user = await (await import('../services/firestoreOps')).signInWithGoogle();
      if (user && parsePortalFromLocation() === 'overview') setPortal('account');
    } catch {
      notify(lang === 'hi' ? 'साइन इन पूरा नहीं हुआ। फिर कोशिश करें।' : 'Sign-in could not be completed. Please try again.', 'red');
    }
  }, [firebaseEnabled, lang, notify, setPortal]);

  const handleSignOut = useCallback(async () => {
    const uid = authUser?.uid;
    try {
      await (await import('../services/firestoreOps')).signOutReliefGrid();
      if (uid) await purgePrivateOfflineData(uid);
      setLiveData((prev) => ({ ...prev, assistanceRequests: [] }));
      notify(lang === 'hi' ? 'आप साइन आउट हो गए हैं।' : 'Signed out.', 'emerald');
    } catch {
      notify(lang === 'hi' ? 'साइन आउट नहीं हुआ। फिर कोशिश करें।' : 'Sign-out failed. Please retry.', 'red');
    }
  }, [authUser?.uid, lang, notify]);

  const saveAccountName = async (name: string) => {
    if (!authUser || profile?.uid !== authUser.uid || profile.status !== 'active') throw new Error('Account unavailable');
    const uid = authUser.uid;
    await (await import('../services/firestoreOps')).updateOwnProfile(uid, name);
    setProfile((previous) => previous?.uid === uid ? { ...previous, displayName: name.trim() } : previous);
  };

  const dataset = mode === 'simulation' ? simData : liveData;
  const activeVolunteerUid =
    mode === 'simulation' ? simData.volunteers[0]?.uid ?? 'sim_vol_001' : authUser?.uid ?? 'local_vol';

  const metrics = useMemo(
    () =>
      computeAuthoritativeMetrics({
        requirements: dataset.requirements,
        batches: dataset.batches,
        pledges: dataset.pledges,
        consignments: dataset.consignments,
        distributions: dataset.distributions,
        zones: dataset.zones,
        volunteers: dataset.volunteers,
      }),
    [dataset]
  );

  const appendAudit = (
    prev: WorkspaceDataset,
    entry: Omit<AuditLogEntry, 'auditId' | 'createdAt'>
  ): AuditLogEntry[] => [
    {
      ...entry,
      auditId: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      createdAt: new Date().toISOString(),
    },
    ...prev.auditLogs,
  ];

  // Offline outbox synchronization
  const syncItem = useCallback(
    async (item: OfflineOutboxItem) => {
      if (!isOnline) return;
      if (item.ownerUid !== (mode === 'simulation' ? 'sim_user' : authUser?.uid)) return;
      const syncing: OfflineOutboxItem = {
        ...item,
        syncState: 'synchronizing',
        updatedAt: new Date().toISOString(),
      };
      setOutbox((prev) => prev.map((x) => (x.opId === item.opId ? syncing : x)));

      if (mode === 'simulation') {
        if (item.type === 'citizen_request' && item.payload?.request) {
          const reqObj = item.payload.request as AssistanceRequest;
          setSimData((prev) => {
            if (prev.assistanceRequests.some((r) => r.clientOperationId === reqObj.clientOperationId)) {
              return prev; // Idempotent replay
            }
            const dups = detectDuplicateCandidates(reqObj, prev.assistanceRequests);
            return {
              ...prev,
              assistanceRequests: [reqObj, ...prev.assistanceRequests],
              duplicateReviews: [...dups, ...prev.duplicateReviews],
              auditLogs: appendAudit(prev, {
                actorUid: 'sim_citizen',
                actorRole: 'citizen',
                action: 'offline_outbox.synced',
                targetCollection: 'assistanceRequests',
                targetId: reqObj.requestId,
                incidentId: reqObj.incidentId,
                summary: `Synced offline citizen request ${reqObj.requestId} (idempotency key verified).`,
              }),
            };
          });
        }
        const accepted: OfflineOutboxItem = {
          ...item,
          syncState: 'server_accepted',
          lastError: undefined,
          conflictDetail: undefined,
          nextRetryAt: null,
          updatedAt: new Date().toISOString(),
        };
        setOutbox((prev) => prev.map((x) => (x.opId === item.opId ? accepted : x)));
        await upsertOutboxItem(accepted);
        return;
      }

      // Live mode Firestore replay
      try {
        if (item.type !== 'citizen_request' || !item.payload?.request) throw new Error('This action cannot be synchronized.');
        const reqObj = item.payload.request as AssistanceRequest;
        await (await import('../services/firestoreOps')).submitAssistanceRequestLive(reqObj);
        if (currentUid.current !== item.ownerUid) return;
        setLiveData((prev) => ({ ...prev, assistanceRequests: [
          reqObj, ...prev.assistanceRequests.filter((request) => request.requestId !== reqObj.requestId),
        ] }));
        const accepted: OfflineOutboxItem = {
          ...item,
          syncState: 'server_accepted',
          lastError: undefined,
          nextRetryAt: null,
          updatedAt: new Date().toISOString(),
        };
        setOutbox((prev) => prev.map((x) => (x.opId === item.opId ? accepted : x)));
        await upsertOutboxItem(accepted);
      } catch (err) {
        if (currentUid.current !== item.ownerUid) return;
        const failed: OfflineOutboxItem = {
          ...item,
          syncState: 'rejected',
          retryCount: item.retryCount + 1,
          lastError: err instanceof Error ? err.message.slice(0, 140) : 'Sync failed.',
          updatedAt: new Date().toISOString(),
        };
        setOutbox((prev) => prev.map((x) => (x.opId === item.opId ? failed : x)));
        await upsertOutboxItem(failed);
      }
    },
    [isOnline, mode, authUser?.uid]
  );

  const syncAllPending = useCallback(async () => {
    const candidates = outbox.filter(
      (o) => o.syncState === 'pending_sync' || o.syncState === 'locally_saved'
    );
    for (const c of candidates) {
      await syncItem(c);
    }
  }, [outbox, syncItem]);

  const retryOutboxItem = useCallback(
    async (opId: string) => {
      const target = outbox.find((o) => o.opId === opId);
      if (target) await syncItem(target);
    },
    [outbox, syncItem]
  );

  const resolveOutboxConflict = useCallback(
    async (opId: string, resolution: 'accept_server' | 'retry_new_key') => {
      const target = outbox.find((o) => o.opId === opId);
      if (!target) return;
      if (resolution === 'accept_server') {
        setOutbox((prev) => prev.filter((x) => x.opId !== opId));
        await deleteOutboxItem(opId);
        notify('Accepted authoritative server version and discarded conflicting local record.', 'amber');
      } else {
        const updated: OfflineOutboxItem = {
          ...target,
          idempotencyKey: `idem_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          syncState: 'pending_sync',
          conflictDetail: undefined,
          lastError: undefined,
          updatedAt: new Date().toISOString(),
        };
        setOutbox((prev) => prev.map((x) => (x.opId === opId ? updated : x)));
        await upsertOutboxItem(updated);
        if (isOnline) await syncItem(updated);
      }
    },
    [outbox, isOnline, syncItem, notify]
  );

  const discardOutboxItem = useCallback(async (opId: string) => {
    setOutbox((prev) => prev.filter((x) => x.opId !== opId));
    await deleteOutboxItem(opId);
  }, []);

  // ── Citizen Request ─────────────────────────────────────────────────────────
  const submitCitizenRequest: ReliefGridContextValue['submitCitizenRequest'] = async (input) => {
    const nowIso = new Date().toISOString();
    const requestId = `req_${crypto.randomUUID()}`;
    const trackingToken = generateOpaqueTrackingToken();
    const trackingTokenHash = deterministicTokenHash(trackingToken);
    const clientOperationId = `op_${crypto.randomUUID()}`;

    const approxGeo =
      typeof input.lat === 'number' && typeof input.lng === 'number'
        ? (() => {
            const c = coarsenCoordinates(input.lat, input.lng);
            return { lat: c.lat, lng: c.lng, geohash: geohashEncode(c.lat, c.lng, 6) };
          })()
        : undefined;

    const reqObj: AssistanceRequest = {
      requestId,
      trackingToken,
      trackingTokenHash,
      reporterUid: mode === 'simulation' ? 'sim_citizen_user' : authUser?.uid,
      incidentId: input.incidentId,
      localityText: input.localityText.trim(),
      approxGeo,
      locationSource: input.locationSource,
      category: input.category,
      requestedQty: input.requestedQty,
      description: input.description.trim(),
      contactChannel: input.contactChannel?.trim() || undefined,
      consentGiven: true,
      photoPreviewName: input.photoPreviewName,
      status: 'submitted',
      clientOperationId,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    if (!isOnline) {
      const ownerUid = mode === 'simulation' ? 'sim_user' : authUser?.uid ?? 'anon_local';
      const item: OfflineOutboxItem = {
        opId: requestId,
        idempotencyKey: clientOperationId,
        ownerUid,
        type: 'citizen_request',
        label: `Request: ${input.requestedQty} ${input.category.replace(/_/g, ' ')} — ${input.localityText.slice(0, 28)}`,
        payload: { request: reqObj },
        attachmentName: input.photoPreviewName,
        syncState: 'pending_sync',
        retryCount: 0,
        nextRetryAt: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      await upsertOutboxItem(item);
      setOutbox((prev) => [item, ...prev]);
      notify('Device offline — request saved locally in IndexedDB Sync Queue.', 'amber');
      return { queuedOffline: true, trackingToken, requestId, duplicateFlagged: false };
    }

    if (mode === 'simulation') {
      const dups = detectDuplicateCandidates(reqObj, simData.assistanceRequests, nowIso);
      const finalReq: AssistanceRequest =
        dups.length > 0 ? { ...reqObj, status: 'potential_duplicate' } : reqObj;
      setSimData((prev) => ({
        ...prev,
        assistanceRequests: [finalReq, ...prev.assistanceRequests],
        duplicateReviews: [...dups, ...prev.duplicateReviews],
        auditLogs: appendAudit(prev, {
          actorUid: 'sim_citizen_user',
          actorRole: 'citizen',
          action: 'assistance_request.submitted',
          targetCollection: 'assistanceRequests',
          targetId: requestId,
          incidentId: input.incidentId,
          summary: `Submitted request for ${input.requestedQty} ${input.category} (${dups.length} duplicate review candidate(s)).`,
        }),
      }));
      notify(
        dups.length > 0
          ? 'Request submitted and queued for human duplicate verification (never auto-deleted).'
          : 'Assistance request submitted in simulation sandbox.',
        dups.length > 0 ? 'amber' : 'emerald'
      );
      return { queuedOffline: false, trackingToken, requestId, duplicateFlagged: dups.length > 0 };
    }

    await (await import('../services/firestoreOps')).submitAssistanceRequestLive(reqObj);
    if (currentUid.current === reqObj.reporterUid) setLiveData((prev) => ({
      ...prev,
      assistanceRequests: [reqObj, ...prev.assistanceRequests],
    }));
    notify('Assistance request saved to Cloud Firestore.', 'emerald');
    return { queuedOffline: false, trackingToken, requestId, duplicateFlagged: false };
  };

  const withdrawCitizenRequest = async (requestId: string) => {
    if (mode === 'live') {
      const uid = currentUid.current;
      await (await import('../services/firestoreOps')).withdrawAssistanceRequestLive(requestId);
      if (currentUid.current !== uid) return;
      setLiveData((prev) => ({ ...prev, assistanceRequests: prev.assistanceRequests.map((request) =>
        request.requestId === requestId ? { ...request, status: 'withdrawn' } : request) }));
      return;
    }
    if (mode === 'simulation') {
      setSimData((prev) => ({
        ...prev,
        assistanceRequests: prev.assistanceRequests.map((r) =>
          r.requestId === requestId ? { ...r, status: 'withdrawn', updatedAt: new Date().toISOString() } : r
        ),
      }));
      notify('Request withdrawn.', 'amber');
    }
  };

  // ── Org Onboarding & Verification ───────────────────────────────────────────
  const submitOrgApplication: ReliefGridContextValue['submitOrgApplication'] = async (input) => {
    const nowIso = new Date().toISOString();
    if (mode === 'live') {
      const appId = await (await import('../services/firestoreOps')).createOrgApplicationLive(input);
      setLiveData((prev) => ({
        ...prev,
        orgApplications: [
          {
            ...input,
            appId,
            applicantUid: authUser?.uid ?? '',
            status: 'submitted',
            createdAt: nowIso,
            updatedAt: nowIso,
          },
          ...prev.orgApplications,
        ],
      }));
      notify('Organization application submitted (pending admin verification).', 'emerald');
      return;
    }

    const appId = `sim_app_${Date.now().toString(36)}`;
    setSimData((prev) => ({
      ...prev,
      orgApplications: [
        {
          ...input,
          appId,
          applicantUid: 'sim_applicant',
          status: 'submitted',
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        ...prev.orgApplications,
      ],
      auditLogs: appendAudit(prev, {
        actorUid: 'sim_applicant',
        actorRole: 'org_user',
        action: 'org_application.submitted',
        targetCollection: 'organizationApplications',
        targetId: appId,
        summary: `Applied to onboard '${input.orgName}' (${input.orgType}) — starts pending_verification.`,
      }),
    }));
    notify(`Application submitted for ${input.orgName} (pending admin verification).`, 'emerald');
  };

  const reviewOrgApplication = async (appId: string, decision: 'approved' | 'rejected', notes: string) => {
    if (mode === 'live') {
      const uid = authUser?.uid;
      if (!uid || !profile?.isPlatformAdmin) return;
      try {
        const firestore = await import('../services/firestoreOps');
        await firestore.reviewOrganizationLive(appId, decision, notes);
        const data = await firestore.loadGovernanceWorkspace();
        if (currentUid.current === uid) setLiveData((prev) => ({ ...prev, ...data }));
        notify(lang === 'hi' ? 'आवेदन की समीक्षा सेव हो गई।' : 'Application review saved.', 'emerald');
      } catch { notify(lang === 'hi' ? 'आवेदन की समीक्षा सेव नहीं हुई।' : 'The application review could not be saved.', 'red'); }
      return;
    }
    const nowIso = new Date().toISOString();
    setSimData((prev) => {
      const app = prev.orgApplications.find((a) => a.appId === appId);
      if (!app) return prev;
      const newOrgId = `sim_org_${Date.now().toString(36)}`;
      const nextOrgs =
        decision === 'approved'
          ? [
              ...prev.organizations,
              {
                orgId: newOrgId,
                name: app.orgName,
                orgType: app.orgType,
                registrationNumber: app.registrationNumber,
                verificationStatus: 'verified' as const,
                applicantUid: app.applicantUid,
                operatingDistricts: app.operatingDistricts,
                contactEmail: app.contactEmail,
                contactPhone: app.contactPhone,
                enrolledIncidentIds: prev.incident ? [prev.incident.incidentId] : [],
                verifiedByUid: 'sim_admin_1',
                createdAt: nowIso,
                updatedAt: nowIso,
              },
            ]
          : prev.organizations;
      return {
        ...prev,
        organizations: nextOrgs,
        orgApplications: prev.orgApplications.map((a) =>
          a.appId === appId
            ? { ...a, status: decision, reviewNotes: notes, createdOrgId: decision === 'approved' ? newOrgId : undefined, updatedAt: nowIso }
            : a
        ),
        auditLogs: appendAudit(prev, {
          actorUid: 'sim_admin_1',
          actorRole: 'platform_admin',
          action: `org_application.${decision}`,
          targetCollection: 'organizationApplications',
          targetId: appId,
          reason: notes || 'Admin verification review',
          summary: `${decision === 'approved' ? 'Verified' : 'Rejected'} onboarding application for ${app.orgName}.`,
        }),
      };
    });
    notify(`Organization application ${decision}.`, decision === 'approved' ? 'emerald' : 'amber');
  };

  const setOrganizationStatus = async (orgId: string, status: 'verified' | 'suspended' | 'revoked') => {
    if (mode === 'live') {
      const uid = authUser?.uid;
      if (!uid || !profile?.isPlatformAdmin) return;
      try {
        await (await import('../services/firestoreOps')).setOrganizationStatusLive(orgId, status);
        if (currentUid.current === uid) {
          setLiveData((prev) => ({ ...prev, governanceOrganizations: prev.governanceOrganizations?.map((org) =>
            org.orgId === orgId ? { ...org, verificationStatus: status } : org) }));
          notify(lang === 'hi' ? 'संगठन की स्थिति सहेजी गई।' : 'Organization status saved.', 'emerald');
        }
      } catch { notify(lang === 'hi' ? 'संगठन की स्थिति नहीं बदली।' : 'The organization status could not be updated.', 'red'); }
      return;
    }
    setSimData((prev) => ({
      ...prev,
      organizations: prev.organizations.map((o) =>
        o.orgId === orgId ? { ...o, verificationStatus: status, updatedAt: new Date().toISOString() } : o
      ),
      auditLogs: appendAudit(prev, {
        actorUid: 'sim_admin_1',
        actorRole: 'platform_admin',
        action: 'organization.status_changed',
        targetCollection: 'organizations',
        targetId: orgId,
        summary: `Set organization ${orgId} verification status to '${status}'.`,
      }),
    }));
    notify(`Organization status updated to ${status}.`, status === 'verified' ? 'emerald' : 'amber');
  };

  // ── Incident, Zones & Requirements ──────────────────────────────────────────
  const transitionIncidentStatus = (nextStatus: IncidentStatus, officialRef: string) => {
    const inc = dataset.incident;
    if (!inc) return { ok: false, error: 'No active incident loaded.' };
    const check = canTransitionIncident(inc.status, nextStatus, officialRef);
    if (!check.allowed) return { ok: false, error: check.reason };
    if (mode === 'simulation') {
      const nowIso = new Date().toISOString();
      setSimData((prev) => ({
        ...prev,
        incident: prev.incident
          ? { ...prev.incident, status: nextStatus, officialReference: officialRef, lastVerifiedAt: nowIso }
          : null,
        incidents: prev.incidents.map((i) =>
          i.incidentId === inc.incidentId
            ? { ...i, status: nextStatus, officialReference: officialRef, lastVerifiedAt: nowIso }
            : i
        ),
        auditLogs: appendAudit(prev, {
          actorUid: 'sim_coord_1',
          actorRole: 'incident_coordinator',
          action: 'incident.status_transition',
          targetCollection: 'incidents',
          targetId: inc.incidentId,
          incidentId: inc.incidentId,
          summary: `Transitioned incident '${inc.status}' → '${nextStatus}' (ref: ${officialRef}).`,
        }),
      }));
      notify(`Incident transitioned to '${nextStatus}'.`, 'emerald');
    }
    return { ok: mode === 'simulation', error: mode === 'live' ? 'Live incident transitions are unavailable.' : undefined };
  };

  const updateZoneAccessibility = (
    zoneId: string,
    status: AccessibilityStatus,
    altTransport?: boolean
  ) => {
    if (mode !== 'simulation') return;
    const nowIso = new Date().toISOString();
    setSimData((prev) => ({
      ...prev,
      zones: prev.zones.map((z) =>
        z.zoneId === zoneId
          ? {
              ...z,
              accessibilityStatus: status,
              verifiedAlternativeTransport:
                altTransport !== undefined ? altTransport : z.verifiedAlternativeTransport,
              lastAssessedAt: nowIso,
            }
          : z
      ),
      auditLogs: appendAudit(prev, {
        actorUid: 'sim_coord_1',
        actorRole: 'incident_coordinator',
        action: 'zone.accessibility_updated',
        targetCollection: 'reliefZones',
        targetId: zoneId,
        summary: `Updated zone ${zoneId} accessibility to '${status}' (altTransport=${String(altTransport ?? 'unchanged')}).`,
      }),
    }));
    notify(`Zone accessibility updated to ${status.replace(/_/g, ' ')}.`, 'emerald');
  };

  const verifyOrReviseRequirement = (
    requirementId: string,
    verifiedQty: number,
    priorityLevel: 1 | 2 | 3 | 4 | 5
  ) => {
    if (mode !== 'simulation') return;
    const nowIso = new Date().toISOString();
    setSimData((prev) => ({
      ...prev,
      requirements: prev.requirements.map((r) => {
        if (r.requirementId !== requirementId) return r;
        const cleanR = Math.max(0, Math.round(verifiedQty));
        return {
          ...r,
          verifiedQty: cleanR,
          unallocatedQty: computeUnmetDemand(cleanR, r.deliveredQty, r.committedQty),
          priorityLevel,
          verificationStatus: 'verified',
          verifiedByUid: 'sim_coord_1',
          version: r.version + 1,
          lastUpdatedAt: nowIso,
        };
      }),
      auditLogs: appendAudit(prev, {
        actorUid: 'sim_coord_1',
        actorRole: 'incident_coordinator',
        action: 'requirement.verified',
        targetCollection: 'requirements',
        targetId: requirementId,
        summary: `Verified requirement ${requirementId}: R=${verifiedQty}, priority P${priorityLevel}.`,
      }),
    }));
    notify(`Requirement verified (R=${verifiedQty}, P${priorityLevel}).`, 'emerald');
  };

  // ── Warehouse Inventory ─────────────────────────────────────────────────────
  const intakeInventoryBatch: ReliefGridContextValue['intakeInventoryBatch'] = async (input) => {
    if (mode === 'live') {
      const uid = authUser?.uid;
      if (!uid || !dataset.settings.liveCommitments) return false;
      const firestore = await import('../services/firestoreOps');
      try {
        await firestore.intakeInventoryLive(input);
      } catch {
        notify(lang === 'hi' ? 'भंडार प्रविष्टि सहेजी नहीं गई। अधिकार और विवरण जाँचें।' : 'Inventory intake failed. Check your warehouse permissions and lot details.', 'red');
        return false;
      }
      if (currentUid.current === uid) {
        notify(lang === 'hi' ? 'भंडार प्रविष्टि सहेजी गई।' : 'Inventory intake recorded.', 'emerald');
        void firestore.loadOrganizationWorkspace(uid).then(({ batches, movements }) => {
          if (currentUid.current === uid) setLiveData((prev) => ({ ...prev, batches, movements }));
        }).catch(() => undefined);
      }
      return true;
    }
    const wh = simData.warehouses.find((w) => w.warehouseId === input.warehouseId);
    const cat = CATALOG_BY_ID[input.resourceId];
    if (!wh || !cat || !Number.isFinite(input.qty) || input.qty <= 0) return false;
    const nowIso = new Date().toISOString();
    const batchId = `sim_bat_${Date.now().toString(36)}`;
    const newBatch: InventoryBatch = {
      batchId,
      warehouseId: wh.warehouseId,
      orgId: wh.orgId,
      resourceId: input.resourceId,
      baseUnit: cat.baseUnit,
      lotCode: input.lotCode.trim().toUpperCase(),
      onHandQty: input.qty,
      reservedQty: 0,
      availableQty: input.qty,
      incomingQty: 0,
      dispatchedQty: 0,
      damagedQty: 0,
      expiredQty: 0,
      condition: input.condition,
      expiryDate: input.expiryDate,
      medicalAuthorized: input.medicalAuthorized,
      version: 1,
      updatedAt: nowIso,
    };
    setSimData((prev) => ({
      ...prev,
      batches: [newBatch, ...prev.batches],
      movements: [
        {
          movementId: `mov_${Date.now().toString(36)}`,
          batchId,
          warehouseId: wh.warehouseId,
          orgId: wh.orgId,
          movementType: 'intake',
          deltaOnHand: input.qty,
          deltaReserved: 0,
          deltaDispatched: 0,
          referenceType: 'manual_audit',
          referenceId: batchId,
          reason: input.reason || 'Stock intake',
          actorUid: 'sim_wh_mgr',
          createdAt: nowIso,
        },
        ...prev.movements,
      ],
      auditLogs: appendAudit(prev, {
        actorUid: 'sim_wh_mgr',
        actorRole: 'warehouse_manager',
        action: 'inventory.intake',
        targetCollection: 'inventoryBatches',
        targetId: batchId,
        orgId: wh.orgId,
        summary: `Intake ${input.qty} ${cat.baseUnit} of ${cat.name} (lot ${newBatch.lotCode}).`,
      }),
    }));
    notify(`Logged intake of ${input.qty} ${cat.baseUnit} (${newBatch.lotCode}).`, 'emerald');
    return true;
  };

  const adjustInventoryBatch = (batchId: string, deltaOnHand: number, reason: string) => {
    if (mode !== 'simulation') return;
    const nowIso = new Date().toISOString();
    setSimData((prev) => {
      const target = prev.batches.find((b) => b.batchId === batchId);
      if (!target) return prev;
      const nextOnHand = Math.max(target.reservedQty, target.onHandQty + deltaOnHand);
      const actualDelta = nextOnHand - target.onHandQty;
      if (actualDelta === 0) return prev;
      return {
        ...prev,
        batches: prev.batches.map((b) =>
          b.batchId === batchId
            ? {
                ...b,
                onHandQty: nextOnHand,
                availableQty: nextOnHand - b.reservedQty,
                version: b.version + 1,
                updatedAt: nowIso,
              }
            : b
        ),
        movements: [
          {
            movementId: `mov_${Date.now().toString(36)}`,
            batchId,
            warehouseId: target.warehouseId,
            orgId: target.orgId,
            movementType: 'adjustment',
            deltaOnHand: actualDelta,
            deltaReserved: 0,
            deltaDispatched: 0,
            referenceType: 'manual_audit',
            referenceId: batchId,
            reason,
            actorUid: 'sim_wh_mgr',
            createdAt: nowIso,
          },
          ...prev.movements,
        ],
      };
    });
    notify('Audited inventory adjustment appended to movement ledger.', 'emerald');
  };

  // ── Supplier Pledges (strictly isolated from U) ─────────────────────────────
  const submitPledge: ReliefGridContextValue['submitPledge'] = async (input) => {
    const nowIso = new Date().toISOString();
    const pledgeId = `plg_${crypto.randomUUID()}`;
    if (mode === 'live') {
      await (await import('../services/firestoreOps')).submitPledgeLive({
        pledgeId,
        incidentId: input.incidentId,
        resourceId: input.resourceId,
        offeredQty: input.offeredQty,
        originalUnit: input.originalUnit,
        normalizedQty: input.normalizedQty,
        baseUnit: input.baseUnit,
        condition: input.condition,
        logisticsMode: input.logisticsMode,
        pickupLocation: input.pickupLocation,
        expiryDate: input.expiryDate,
        availableFrom: input.availableFrom,
        availableUntil: input.availableUntil,
        restrictions: input.restrictions,
      });
      const uid = authUser?.uid;
      if (uid && currentUid.current === uid) {
        const records = await (await import('../services/firestoreOps')).loadPersonalWorkspace(uid, dataset.settings.volunteerRegistration);
        if (currentUid.current === uid) setLiveData((prev) => ({ ...prev, ...records }));
      }
      notify(lang === 'hi' ? 'सामग्री का प्रस्ताव भेज दिया गया।' : 'Supply offer submitted.', 'emerald');
      return;
    }

    const newPledge: Pledge = {
      pledgeId,
      supplierUid: 'sim_supplier_user',
      supplierName: 'Exercise supplier',
      incidentId: input.incidentId,
      resourceId: input.resourceId,
      offeredQty: input.offeredQty,
      committedQty: 0,
      fulfilledQty: 0,
      originalUnit: input.originalUnit,
      normalizedQty: input.normalizedQty,
      baseUnit: input.baseUnit,
      condition: input.condition,
      expiryDate: input.expiryDate,
      availableFrom: input.availableFrom,
      availableUntil: input.availableUntil,
      logisticsMode: input.logisticsMode,
      pickupLocation: input.pickupLocation,
      restrictions: input.restrictions,
      status: 'submitted',
      verifiedPhysically: false,
      version: 1,
      createdAt: nowIso,
    };
    setSimData((prev) => ({
      ...prev,
      pledges: [newPledge, ...prev.pledges],
      auditLogs: appendAudit(prev, {
        actorUid: 'sim_supplier_user',
        actorRole: 'supplier',
        action: 'pledge.submitted',
        targetCollection: 'pledges',
        targetId: pledgeId,
        incidentId: input.incidentId,
        summary: `Pledged ${input.offeredQty} ${input.originalUnit} (= ${input.normalizedQty} ${input.baseUnit}). Unmet demand U unchanged.`,
      }),
    }));
    notify(
      `Pledge submitted (${input.normalizedQty} ${input.baseUnit}). Unmet demand (U) unchanged until verified & reserved.`,
      'emerald'
    );
  };

  const transitionPledgeStatus: ReliefGridContextValue['transitionPledgeStatus'] = async (pledgeId, nextStatus) => {
    const p = dataset.pledges.find((x) => x.pledgeId === pledgeId);
    if (!p) return { ok: false, error: 'Pledge not found.' };
    const check = canTransitionPledge(p.status, nextStatus, p.committedQty);
    if (!check.allowed) return { ok: false, error: check.reason };
    if (mode === 'live') {
      const uid = authUser?.uid;
      if (!uid || nextStatus !== 'withdrawn') return { ok: false, error: 'This action requires a coordinator.' };
      try {
        await (await import('../services/firestoreOps')).withdrawPledgeLive(pledgeId);
        if (currentUid.current === uid) setLiveData((prev) => ({ ...prev, pledges: prev.pledges.map((pledge) =>
          pledge.pledgeId === pledgeId ? { ...pledge, status: 'withdrawn' } : pledge) }));
      } catch { return { ok: false, error: lang === 'hi' ? 'प्रस्ताव वापस नहीं लिया गया।' : 'The pledge could not be withdrawn.' }; }
      return { ok: true };
    }
    if (mode === 'simulation') {
      setSimData((prev) => ({
        ...prev,
        pledges: prev.pledges.map((x) =>
          x.pledgeId === pledgeId
            ? {
                ...x,
                status: nextStatus,
                verifiedPhysically: nextStatus === 'approved' ? true : x.verifiedPhysically,
                version: x.version + 1,
              }
            : x
        ),
      }));
      notify(`Pledge ${pledgeId} → ${nextStatus.replace(/_/g, ' ')}.`, 'emerald');
    }
    return { ok: true };
  };

  // ── Atomic Allocation Reservation ───────────────────────────────────────────
  const approveAllocationAtomic: ReliefGridContextValue['approveAllocationAtomic'] = async (input) => {
    if (dataset.settings.emergencySuspension) {
      return {
        ok: false,
        status: 'SUSPENDED',
        reservedQty: 0,
        message: 'Emergency suspension is active. Allocation approvals are paused.',
      };
    }

    if (mode === 'live') {
      if (input.sourceType !== 'inventory_batch') {
        return { ok: false, status: 'UNSUPPORTED', reservedQty: 0, message: 'Live transaction requires inventory batch.' };
      }
      const res = await (await import('../services/firestoreOps')).executeAtomicReservationLive({
        idempotencyKey: input.idempotencyKey,
        allocationId: input.allocationId ?? `alc_${input.idempotencyKey.slice(0, 116)}`,
        incidentId: dataset.incident?.incidentId ?? '',
        requirementId: input.requirementId,
        batchId: input.sourceId,
        requestedQty: input.requestedQty,
        overrideJustification: input.overrideJustification,
      });
      return {
        ok: true,
        status: res.replayed ? 'replayed' : 'reserved',
        reservedQty: res.reservedQty,
        message: `Reserved ${res.reservedQty} (remaining U=${res.remainingUnmet}).`,
      };
    }

    const nowIso = new Date().toISOString();
    const store = new AtomicReservationStore({
      requirements: simData.requirements,
      batches: simData.batches,
      pledges: simData.pledges,
      reservations: simData.reservations,
    });

    const allocationId = input.allocationId ?? `sim_alc_${Date.now().toString(36)}`;
    const outcome = await store.approveAndReserve({
      idempotencyKey: input.idempotencyKey,
      allocationId,
      incidentId: simData.incident?.incidentId ?? '',
      requirementId: input.requirementId,
      sourceType: input.sourceType,
      sourceId: input.sourceId,
      requestedQty: input.requestedQty,
      actorUid: 'sim_coord_1',
      actorRole: 'incident_coordinator',
      overrideJustification: input.overrideJustification,
      nowIso,
    });

    if (outcome.status === 409 || outcome.status === 400) {
      notify(outcome.message || 'Allocation conflict: unmet demand or stock exhausted.', 'red');
      return { ok: false, status: outcome.code, reservedQty: 0, message: outcome.message };
    }

    const req = store.requirements.get(input.requirementId);
    const batch = input.sourceType === 'inventory_batch' ? store.batches.get(input.sourceId) : undefined;
    const pledge = input.sourceType === 'pledge' ? store.pledges.get(input.sourceId) : undefined;

    setSimData((prev) => {
      const existingAlc = prev.allocations.find((a) => a.allocationId === allocationId);
      const nextAllocations: Allocation[] = existingAlc
        ? prev.allocations.map((a) =>
            a.allocationId === allocationId
              ? {
                  ...a,
                  approvedQty: outcome.reservedQty,
                  status: 'approved',
                  approvedByUid: 'sim_coord_1',
                  approvedAt: nowIso,
                  overrideJustification: input.overrideJustification,
                }
              : a
          )
        : [
            {
              allocationId,
              incidentId: prev.incident?.incidentId ?? '',
              requirementId: input.requirementId,
              zoneId: req?.zoneId ?? '',
              resourceId: req?.resourceId ?? '',
              sourceType: input.sourceType,
              sourceId: input.sourceId,
              sourceOrgId: batch?.orgId ?? pledge?.supplierOrgId ?? 'sim_org_01',
              proposedQty: input.requestedQty,
              approvedQty: outcome.reservedQty,
              baseUnit: req?.baseUnit ?? 'unit',
              status: 'approved',
              proposalOrigin: 'algorithm_recommendation',
              explanation: {
                reason: input.overrideJustification || 'Coordinator approved atomic reservation.',
                scoreBreakdown: { priority: 1, deadline: 0.8, remoteness: 0.5, unmetRatio: 0.7, totalScore: 0.8 },
                constraintsApplied: ['ALG-001', 'FEFO', 'ATOMIC_CAP'],
                remainingUnmetAfter: outcome.remainingUnmet,
                uncertaintyFlags: [],
                algorithm: 'manual',
                requiresCoordinatorApproval: true,
                distanceKm: 0,
              },
              overrideJustification: input.overrideJustification,
              proposedByUid: 'sim_coord_1',
              approvedByUid: 'sim_coord_1',
              approvedAt: nowIso,
              idempotencyKey: input.idempotencyKey,
              createdAt: nowIso,
            },
            ...prev.allocations,
          ];

      return {
        ...prev,
        requirements: Array.from(store.requirements.values()),
        batches: Array.from(store.batches.values()),
        pledges: Array.from(store.pledges.values()),
        reservations: Array.from(store.reservations.values()),
        movements: [...store.movements, ...prev.movements],
        allocations: nextAllocations,
        auditLogs: [...store.auditLogs, ...prev.auditLogs],
      };
    });

    const msg =
      outcome.code === 'RESERVED_PARTIAL_CAPPED'
        ? `Partially reserved ${outcome.reservedQty} of ${input.requestedQty} (capped by remaining U; excess retained in stock).`
        : `Atomically reserved ${outcome.reservedQty} units (remaining U=${outcome.remainingUnmet}).`;
    notify(msg, outcome.code === 'RESERVED_PARTIAL_CAPPED' ? 'amber' : 'emerald');
    return { ok: true, status: outcome.code, reservedQty: outcome.reservedQty, message: msg };
  };

  // ── Consignments, QR & 15-Step Lifecycle ────────────────────────────────────
  const createConsignmentFromReservation: ReliefGridContextValue['createConsignmentFromReservation'] = (
    input
  ) => {
    if (mode !== 'simulation') return { ok: false, error: 'Live consignment creation requires verified org role.' };
    const rsv = simData.reservations.find((r) => r.reservationId === input.reservationId);
    if (!rsv) return { ok: false, error: 'Reservation not found.' };
    const remaining = rsv.reservedQty - rsv.dispatchedQty;
    if (input.qty <= 0 || input.qty > remaining) {
      return { ok: false, error: `Quantity must be between 1 and ${remaining} remaining reserved units.` };
    }
    const req = simData.requirements.find((r) => r.requirementId === rsv.requirementId);
    const nowIso = new Date().toISOString();
    const consignment: Consignment = {
      consignmentId: `sim_cns_${Date.now().toString(36)}`,
      qrToken: generateOpaqueQrToken(),
      incidentId: rsv.incidentId,
      allocationId: rsv.allocationId,
      reservationId: rsv.reservationId,
      sourceOrgId: rsv.sourceOrgId,
      destinationType: input.destinationType,
      destinationId: input.destinationId,
      destinationName: input.destinationName,
      destinationZoneId: input.destinationZoneId,
      resourceId: req?.resourceId ?? 'res_food_pkt',
      baseUnit: req?.baseUnit ?? 'unit',
      dispatchedQty: input.qty,
      acceptedQty: 0,
      damagedQty: 0,
      shortageQty: 0,
      distributedQty: 0,
      status: 'created',
      vehicleInfo: input.vehicleInfo,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    setSimData((prev) => ({
      ...prev,
      consignments: [consignment, ...prev.consignments],
      auditLogs: appendAudit(prev, {
        actorUid: 'sim_dispatcher',
        actorRole: 'dispatcher',
        action: 'consignment.created',
        targetCollection: 'consignments',
        targetId: consignment.consignmentId,
        incidentId: consignment.incidentId,
        summary: `Created consignment ${consignment.consignmentId} (${input.qty} ${consignment.baseUnit}) with opaque QR token.`,
      }),
    }));
    notify(`Created consignment with opaque QR token ${consignment.qrToken.slice(0, 12)}…`, 'emerald');
    return { ok: true, consignment };
  };

  const advanceConsignmentStatus: ReliefGridContextValue['advanceConsignmentStatus'] = (input) => {
    if (mode !== 'simulation') return { ok: false, error: 'Live consignment transitions require org sign-in.' };
    const cns = simData.consignments.find((c) => c.consignmentId === input.consignmentId);
    if (!cns) return { ok: false, error: 'Consignment not found.' };

    const isReceipt =
      input.nextStatus === 'received_accepted' || input.nextStatus === 'received_with_discrepancy';
    const counts = isReceipt
      ? {
          dispatchedQty: cns.dispatchedQty,
          acceptedQty: input.acceptedQty ?? cns.dispatchedQty,
          damagedQty: input.damagedQty ?? 0,
          shortageQty: input.shortageQty ?? 0,
        }
      : undefined;

    const check = canTransitionConsignment(cns.status, input.nextStatus, counts);
    if (!check.allowed) return { ok: false, error: check.reason };

    const nowIso = new Date().toISOString();
    setSimData((prev) => {
      let nextReqs = prev.requirements;
      let nextBatches = prev.batches;
      let nextRsvs = prev.reservations;

      if (input.nextStatus === 'in_transit') {
        const rsv = prev.reservations.find((r) => r.reservationId === cns.reservationId);
        if (rsv) {
          nextRsvs = prev.reservations.map((r) =>
            r.reservationId === rsv.reservationId
              ? {
                  ...r,
                  dispatchedQty: Math.min(r.reservedQty, r.dispatchedQty + cns.dispatchedQty),
                  status: r.dispatchedQty + cns.dispatchedQty >= r.reservedQty ? 'completed' : 'partially_dispatched',
                }
              : r
          );
          if (rsv.sourceType === 'inventory_batch') {
            nextBatches = prev.batches.map((b) =>
              b.batchId === rsv.sourceId
                ? {
                    ...b,
                    onHandQty: Math.max(0, b.onHandQty - cns.dispatchedQty),
                    reservedQty: Math.max(0, b.reservedQty - cns.dispatchedQty),
                    dispatchedQty: b.dispatchedQty + cns.dispatchedQty,
                    availableQty: Math.max(
                      0,
                      Math.max(0, b.onHandQty - cns.dispatchedQty) - Math.max(0, b.reservedQty - cns.dispatchedQty)
                    ),
                    updatedAt: nowIso,
                  }
                : b
            );
          }
        }
      }

      if (isReceipt && counts) {
        const rsv = prev.reservations.find((r) => r.reservationId === cns.reservationId);
        if (rsv) {
          nextReqs = prev.requirements.map((req) =>
            req.requirementId === rsv.requirementId
              ? reconcileDeliveryOnRequirement(req, {
                  destinationType: cns.destinationType,
                  acceptedQty: counts.acceptedQty,
                  damagedQty: counts.damagedQty,
                  shortageQty: counts.shortageQty,
                  nowIso,
                })
              : req
          );
        }
      }

      return {
        ...prev,
        requirements: nextReqs,
        batches: nextBatches,
        reservations: nextRsvs,
        consignments: prev.consignments.map((c) =>
          c.consignmentId === cns.consignmentId
            ? {
                ...c,
                status: input.nextStatus,
                dispatchedAt: input.nextStatus === 'in_transit' ? nowIso : c.dispatchedAt,
                arrivedAt: input.nextStatus === 'arrived' ? nowIso : c.arrivedAt,
                acceptedQty: counts ? counts.acceptedQty : c.acceptedQty,
                damagedQty: counts ? counts.damagedQty : c.damagedQty,
                shortageQty: counts ? counts.shortageQty : c.shortageQty,
                discrepancyNotes:
                  input.nextStatus === 'received_with_discrepancy' ? input.notes : c.discrepancyNotes,
                discrepancyResolved:
                  input.nextStatus === 'received_with_discrepancy' ? false : c.discrepancyResolved,
                updatedAt: nowIso,
              }
            : c
        ),
        deliveryEvents: [
          {
            eventId: `dev_${Date.now().toString(36)}`,
            consignmentId: cns.consignmentId,
            incidentId: cns.incidentId,
            eventType:
              input.nextStatus === 'in_transit'
                ? 'dispatch_verified'
                : input.nextStatus === 'arrived'
                  ? 'arrival_acknowledged'
                  : input.nextStatus === 'received_with_discrepancy'
                    ? 'discrepancy_reported'
                    : 'receipt_verified',
            acceptedQty: counts?.acceptedQty ?? 0,
            damagedQty: counts?.damagedQty ?? 0,
            shortageQty: counts?.shortageQty ?? 0,
            notes: input.notes,
            scanMethod: input.scanMethod ?? 'manual_code',
            actorUid: 'sim_receiver',
            createdAt: nowIso,
          },
          ...prev.deliveryEvents,
        ],
        auditLogs: appendAudit(prev, {
          actorUid: 'sim_receiver',
          actorRole: 'dispatcher',
          action: `consignment.${input.nextStatus}`,
          targetCollection: 'consignments',
          targetId: cns.consignmentId,
          incidentId: cns.incidentId,
          summary:
            isReceipt && cns.destinationType === 'warehouse'
              ? `Warehouse staging receipt (${counts?.acceptedQty} ${cns.baseUnit}) — community D unchanged.`
              : `Consignment ${cns.consignmentId} → ${input.nextStatus}.`,
        }),
      };
    });

    notify(
      isReceipt && cns.destinationType === 'warehouse'
        ? 'Warehouse receipt recorded. Community delivered count (D) unchanged until last-mile distribution.'
        : `Consignment transitioned to ${input.nextStatus.replace(/_/g, ' ')}.`,
      input.nextStatus === 'received_with_discrepancy' ? 'amber' : 'emerald'
    );
    return { ok: true };
  };

  const recordDistribution: ReliefGridContextValue['recordDistribution'] = (input) => {
    if (mode !== 'simulation') return { ok: false, error: 'Live distribution logging requires org sign-in.' };
    const cns = simData.consignments.find((c) => c.consignmentId === input.consignmentId);
    if (!cns) return { ok: false, error: 'Consignment not found.' };
    const remaining = cns.acceptedQty - cns.distributedQty;
    if (input.distributedQty <= 0 || input.distributedQty > remaining) {
      return { ok: false, error: `Can distribute between 1 and ${remaining} remaining accepted units.` };
    }
    const nowIso = new Date().toISOString();
    const dist: DistributionEvent = {
      distributionId: `dst_${Date.now().toString(36)}`,
      consignmentId: cns.consignmentId,
      incidentId: cns.incidentId,
      zoneId: cns.destinationZoneId,
      centerId: cns.destinationType === 'relief_center' ? cns.destinationId : undefined,
      orgId: cns.sourceOrgId,
      resourceId: cns.resourceId,
      distributedQty: input.distributedQty,
      baseUnit: cns.baseUnit,
      beneficiaryHouseholdsCount: Math.max(1, Math.round(input.beneficiaryHouseholdsCount)),
      distributionLocationTier: input.locationTier,
      recordedByUid: 'sim_field_staff',
      createdAt: nowIso,
    };
    setSimData((prev) => ({
      ...prev,
      distributions: [dist, ...prev.distributions],
      consignments: prev.consignments.map((c) =>
        c.consignmentId === cns.consignmentId
          ? { ...c, distributedQty: c.distributedQty + input.distributedQty, updatedAt: nowIso }
          : c
      ),
      auditLogs: appendAudit(prev, {
        actorUid: 'sim_field_staff',
        actorRole: 'org_staff',
        action: 'distribution.recorded',
        targetCollection: 'distributionEvents',
        targetId: dist.distributionId,
        incidentId: cns.incidentId,
        summary: `Distributed ${input.distributedQty} ${cns.baseUnit} across ${dist.beneficiaryHouseholdsCount} households (aggregate count only, zero PII).`,
      }),
    }));
    notify(`Logged last-mile distribution to ${dist.beneficiaryHouseholdsCount} households.`, 'emerald');
    return { ok: true };
  };

  // ── Volunteers (ALG-005 hard safety gates) ──────────────────────────────────
  const saveVolunteerProfile: ReliefGridContextValue['saveVolunteerProfile'] = async (input) => {
    if (mode === 'live') {
      const uid = authUser?.uid;
      if (!uid) throw new Error('Sign in required');
      const firestore = await import('../services/firestoreOps');
      await firestore.saveVolunteerProfileLive(input);
      const records = await firestore.loadPersonalWorkspace(uid, dataset.settings.volunteerRegistration);
      if (currentUid.current === uid) setLiveData((prev) => ({ ...prev, ...records }));
      notify(lang === 'hi' ? 'स्वयंसेवक प्रोफ़ाइल सेव हो गई।' : 'Volunteer profile saved.', 'emerald');
      return;
    }
    setSimData((prev) => ({
      ...prev,
      volunteers: prev.volunteers.map((v, i) =>
        i === 0 ? { ...v, ...input, safetyPolicyAcceptedAt: new Date().toISOString() } : v
      ),
    }));
    notify('Volunteer profile updated in simulation sandbox.', 'emerald');
  };

  const assignVolunteerTask: ReliefGridContextValue['assignVolunteerTask'] = async (
    taskId,
    actorMode,
    volunteerUid
  ) => {
    if (mode === 'live') {
      const uid = authUser?.uid;
      if (!uid || actorMode !== 'self') return { ok: false, error: 'Sign in as the volunteer to request an assignment.' };
      try {
        const firestore = await import('../services/firestoreOps');
        await firestore.requestVolunteerAssignment(taskId);
        const data = await firestore.loadPersonalWorkspace(uid, dataset.settings.volunteerRegistration);
        if (currentUid.current === uid) setLiveData((prev) => ({ ...prev, ...data }));
        notify(lang === 'hi' ? 'असाइनमेंट का अनुरोध भेज दिया गया।' : 'Assignment requested for coordinator review.', 'emerald');
        return { ok: true };
      } catch { return { ok: false, error: lang === 'hi' ? 'असाइनमेंट का अनुरोध नहीं भेजा गया।' : 'The assignment could not be requested.' }; }
    }
    const uid = volunteerUid ?? activeVolunteerUid;
    const vol = simData.volunteers.find((v) => v.uid === uid);
    const task = simData.tasks.find((tk) => tk.taskId === taskId);
    if (!vol || !task) return { ok: false, error: 'Volunteer or task not found.' };

    const existing = simData.taskAssignments
      .filter((a) => a.uid === uid && ['proposed', 'accepted', 'active'].includes(a.status))
      .map((a) => ({
        assignment: a,
        task: simData.tasks.find((tk) => tk.taskId === a.taskId)!,
      }))
      .filter((x) => Boolean(x.task));

    const evalRes = evaluateVolunteerEligibility(vol, task, existing, actorMode);
    if (!evalRes.eligible) {
      return { ok: false, error: evalRes.blockingReasons.join(' ') };
    }

    const nowIso = new Date().toISOString();
    const assignmentId = `asg_${Date.now().toString(36)}`;
    setSimData((prev) => ({
      ...prev,
      taskAssignments: [
        {
          assignmentId,
          taskId,
          incidentId: task.incidentId,
          uid,
          status: 'accepted',
          safetyAcknowledged: true,
          approvedByUid: actorMode === 'coordinator' ? 'sim_coord_1' : undefined,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        ...prev.taskAssignments,
      ],
      tasks: prev.tasks.map((tk) =>
        tk.taskId === taskId ? { ...tk, slotsFilled: tk.slotsFilled + 1 } : tk
      ),
      volunteers: prev.volunteers.map((v) =>
        v.uid === uid ? { ...v, activeAssignmentsCount: v.activeAssignmentsCount + 1 } : v
      ),
      auditLogs: appendAudit(prev, {
        actorUid: actorMode === 'coordinator' ? 'sim_coord_1' : uid,
        actorRole: actorMode === 'coordinator' ? 'incident_coordinator' : 'volunteer',
        action: 'volunteer_task.assigned',
        targetCollection: 'taskAssignments',
        targetId: assignmentId,
        summary: `Assigned ${vol.displayName} to '${task.title}' via ${actorMode}.`,
      }),
    }));
    notify(`Assigned to '${task.title}'. Safety acknowledgement recorded.`, 'emerald');
    return { ok: true };
  };

  const updateTaskAssignmentStatus: ReliefGridContextValue['updateTaskAssignmentStatus'] = async (
    assignmentId,
    status,
    hoursLogged,
    notes
  ) => {
    if (mode === 'live') {
      const uid = authUser?.uid;
      if (!uid) return;
      try {
        await (await import('../services/firestoreOps')).updateOwnAssignment(assignmentId, status, hoursLogged);
        if (currentUid.current === uid) setLiveData((prev) => ({ ...prev, taskAssignments: prev.taskAssignments.map((item) =>
          item.assignmentId === assignmentId ? { ...item, status, hoursLogged } : item) }));
      } catch { notify(lang === 'hi' ? 'असाइनमेंट की स्थिति नहीं बदली।' : 'The assignment could not be updated.', 'red'); }
      return;
    }
    const nowIso = new Date().toISOString();
    setSimData((prev) => {
      const target = prev.taskAssignments.find((a) => a.assignmentId === assignmentId);
      if (!target) return prev;
      const releasing =
        (status === 'completed' || status === 'cancelled') &&
        ['accepted', 'active', 'proposed'].includes(target.status);
      return {
        ...prev,
        taskAssignments: prev.taskAssignments.map((a) =>
          a.assignmentId === assignmentId
            ? { ...a, status, hoursLogged: hoursLogged ?? a.hoursLogged, completionNotes: notes ?? a.completionNotes, updatedAt: nowIso }
            : a
        ),
        volunteers: releasing
          ? prev.volunteers.map((v) =>
              v.uid === target.uid
                ? { ...v, activeAssignmentsCount: Math.max(0, v.activeAssignmentsCount - 1) }
                : v
            )
          : prev.volunteers,
      };
    });
    notify(`Assignment marked ${status}.`, 'emerald');
  };

  // ── Duplicate Reviews (Human-in-the-loop, NEVER delete!) ────────────────────
  const decideDuplicateReview: ReliefGridContextValue['decideDuplicateReview'] = (
    reviewId,
    decision,
    reason
  ) => {
    if (mode !== 'simulation') return;
    setSimData((prev) => {
      const rev = prev.duplicateReviews.find((d) => d.reviewId === reviewId);
      if (!rev) return prev;
      return {
        ...prev,
        duplicateReviews: prev.duplicateReviews.map((d) =>
          d.reviewId === reviewId
            ? { ...d, decision, decidedByUid: 'sim_coord_1', decisionReason: reason }
            : d
        ),
        assistanceRequests: prev.assistanceRequests.map((r) => {
          if (r.requestId !== rev.candidateRequestId) return r;
          if (decision === 'confirmed_duplicate') return { ...r, status: 'merged', duplicateGroupId: rev.primaryRequestId };
          if (decision === 'distinct_households') return { ...r, status: 'under_review' };
          return { ...r, status: 'under_review' };
        }),
        auditLogs: appendAudit(prev, {
          actorUid: 'sim_coord_1',
          actorRole: 'incident_coordinator',
          action: `duplicate_review.${decision}`,
          targetCollection: 'duplicateReviews',
          targetId: reviewId,
          reason: reason || 'Coordinator review',
          summary: `Duplicate review ${reviewId} marked '${decision}'. Original record preserved (no auto-delete).`,
        }),
      };
    });
    notify(`Duplicate review marked '${decision.replace(/_/g, ' ')}'. All original records preserved.`, 'emerald');
  };

  const resolveDiscrepancy = (consignmentId: string, note: string) => {
    if (mode !== 'simulation') return;
    setSimData((prev) => ({
      ...prev,
      consignments: prev.consignments.map((c) =>
        c.consignmentId === consignmentId
          ? { ...c, discrepancyResolved: true, discrepancyNotes: `${c.discrepancyNotes ?? ''} [Resolved: ${note}]`.trim(), updatedAt: new Date().toISOString() }
          : c
      ),
      auditLogs: appendAudit(prev, {
        actorUid: 'sim_coord_1',
        actorRole: 'incident_coordinator',
        action: 'discrepancy.resolved',
        targetCollection: 'consignments',
        targetId: consignmentId,
        reason: note,
        summary: `Resolved delivery discrepancy on ${consignmentId}.`,
      }),
    }));
    notify(`Discrepancy on ${consignmentId} resolved and audited.`, 'emerald');
  };

  // ── Operational Activation Feature Flags ────────────────────────────────────
  const updateOperationalSettings: ReliefGridContextValue['updateOperationalSettings'] = async (
    next,
    reason
  ) => {
    if (!reason.trim()) {
      notify(lang === 'hi' ? 'बदलाव का कारण लिखें।' : 'Enter an audit reason for the change.', 'amber');
      return;
    }
    if (mode === 'live') {
      const uid = currentUid.current;
      if (!uid || !profile?.isPlatformAdmin) return;
      try {
        const firestore = await import('../services/firestoreOps');
        await firestore.saveOperationalSettingsLive(next, reason.trim());
        const [settings, governance] = await Promise.all([firestore.loadOperationalSettings(), firestore.loadGovernanceWorkspace()]);
        if (currentUid.current !== uid) return;
        setLiveData((prev) => ({ ...prev, ...governance, settings }));
        notify(lang === 'hi' ? 'संचालन सेटिंग सेव हो गईं।' : 'Operational settings and audit record saved.', 'emerald');
      } catch { notify(lang === 'hi' ? 'संचालन सेटिंग सेव नहीं हुईं।' : 'The operational settings could not be saved.', 'red'); }
      return;
    }
    setSimData((prev) => ({
      ...prev,
      settings: { ...prev.settings, ...next, updatedAt: new Date().toISOString() },
      auditLogs: appendAudit(prev, {
        actorUid: 'sim_admin_1',
        actorRole: 'platform_admin',
        action: 'operational_settings.updated',
        targetCollection: 'operationalSettings',
        targetId: 'global',
        reason: reason || 'Admin feature-flag change',
        summary: `Updated activation flags (emergencySuspension=${next.emergencySuspension}, citizenRequests=${next.citizenRequests}, allocations=${next.allocationApprovals}).`,
      }),
    }));
    notify(
      next.emergencySuspension
        ? 'EMERGENCY SUSPENSION ACTIVATED in simulation.'
        : 'Operational feature flags updated and audited.',
      next.emergencySuspension ? 'red' : 'emerald'
    );
  };

  const markNotificationRead = async (notificationId: string) => {
    if (mode === 'live') {
      const uid = authUser?.uid;
      if (!uid) return;
      try {
        await (await import('../services/firestoreOps')).markOwnNotificationRead(notificationId);
        if (currentUid.current === uid) setLiveData((prev) => ({ ...prev, notifications: prev.notifications.map((item) =>
          item.notificationId === notificationId ? { ...item, read: true } : item) }));
      } catch {
        notify(lang === 'hi' ? 'सूचना की स्थिति नहीं बदली।' : 'The notification could not be updated.', 'red');
      }
      return;
    }
    setSimData((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) =>
        n.notificationId === notificationId ? { ...n, read: true } : n
      ),
    }));
  };

  return (
    <ReliefGridContext.Provider
      value={{
        portal,
        setPortal,
        lang,
        setLang,
        mode,
        enterSimulation,
        exitSimulation,
        resetSimulation,
        dataset,
        metrics,
        authUser,
        profile,
        authLoading,
        personalWorkspaceLoading,
        incidentCoordinator,
        handleSignIn,
        handleSignOut,
        saveAccountName,
        retryAccount: () => setAccountAttempt((attempt) => attempt + 1),
        liveConnection,
        publicDataLoading,
        health,
        refreshHealth,
        isOnline,
        simulateOffline,
        setSimulateOffline,
        outbox,
        syncDrawerOpen,
        setSyncDrawerOpen,
        syncAllPending,
        retryOutboxItem,
        resolveOutboxConflict,
        discardOutboxItem,
        toast,
        notify,
        dismissToast,
        submitCitizenRequest,
        withdrawCitizenRequest,
        submitOrgApplication,
        reviewOrgApplication,
        setOrganizationStatus,
        transitionIncidentStatus,
        updateZoneAccessibility,
        verifyOrReviseRequirement,
        intakeInventoryBatch,
        adjustInventoryBatch,
        submitPledge,
        transitionPledgeStatus,
        approveAllocationAtomic,
        createConsignmentFromReservation,
        advanceConsignmentStatus,
        recordDistribution,
        saveVolunteerProfile,
        assignVolunteerTask,
        updateTaskAssignmentStatus,
        decideDuplicateReview,
        resolveDiscrepancy,
        updateOperationalSettings,
        markNotificationRead,
        activeVolunteerUid,
      }}
    >
      {children}
    </ReliefGridContext.Provider>
  );
}

export function useReliefGrid(): ReliefGridContextValue {
  const ctx = useContext(ReliefGridContext);
  if (!ctx) throw new Error('useReliefGrid must be used inside ReliefGridProvider');
  return ctx;
}
