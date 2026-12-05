import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getDocsFromServer,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  where,
  type Timestamp,
} from 'firebase/firestore';
import { signInWithPopup, signInWithRedirect, signOut, type User } from 'firebase/auth';
import { executeAtomicReservation } from './allocationTransaction';
import { canTransitionPledge } from '../domain/fsm';
import { CATALOG_BY_ID } from '../domain/catalog';
import { DEFAULT_LIVE_SETTINGS } from '../domain/workspace';
import type {
  AssistanceRequest,
  AppNotification,
  AuditLogEntry,
  Consignment,
  DistributionEvent,
  Incident,
  InventoryBatch,
  InventoryMovement,
  Organization,
  Language,
  OperationalSettings,
  OrganizationApplication,
  PlatformRole,
  Pledge,
  Reservation,
  ReliefCenter,
  VolunteerProfile,
  TaskAssignment,
  VolunteerTask,
  Warehouse,
} from '../domain/types';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
  supportsSameOriginAuthRedirect,
} from './firebase';

export const BOOTSTRAP_ADMIN_EMAIL = 'akshatsingore@gmail.com';

function tsToIso(val: unknown): string {
  if (val && typeof val === 'object' && 'toDate' in val && typeof (val as Timestamp).toDate === 'function') {
    return (val as Timestamp).toDate().toISOString();
  }
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

export async function signInWithGoogle(): Promise<User | null> {
  try {
    return (await signInWithPopup(auth, googleProvider)).user;
  } catch (error) {
    const code = error && typeof error === 'object' && 'code' in error ? error.code : null;
    if (!supportsSameOriginAuthRedirect || (code !== 'auth/popup-blocked' && code !== 'auth/operation-not-supported-in-this-environment')) throw error;
    await signInWithRedirect(auth, googleProvider);
    return null;
  }
}

export async function signOutReliefGrid(): Promise<void> {
  await signOut(auth);
}

export interface PersistedUserProfile {
  uid: string;
  displayName: string;
  email?: string;
  phone?: string;
  preferredLang: Language;
  platformRole: PlatformRole;
  status: 'active' | 'suspended';
  isPlatformAdmin: boolean;
}

export async function ensureUserProfile(user: User, preferredLang: Language = 'en'): Promise<PersistedUserProfile> {
  const path = `users/${user.uid}`;
  const isBootstrapAdmin =
    Boolean(user.emailVerified) && user.email?.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL;

  try {
    const ref = doc(db, 'users', user.uid);
    let isAdminDoc = false;
    try {
      const adminSnap = await getDocFromServer(doc(db, 'admins', user.uid));
      isAdminDoc = adminSnap.exists();
    } catch {
      isAdminDoc = false;
    }

    const data = await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (snap.exists()) return snap.data();
      const role: PlatformRole = isBootstrapAdmin || isAdminDoc ? 'platform_admin' : 'citizen';
      const displayName = (user.displayName || user.email?.split('@')[0] || 'ReliefGrid User').slice(0, 120);
      const profile = {
        uid: user.uid,
        displayName,
        email: (user.email ?? '').slice(0, 180),
        preferredLang,
        platformRole: role,
        status: 'active' as const,
      };
      tx.set(ref, {
        ...profile,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return profile;
    });

    return {
      uid: user.uid,
      displayName: String(data.displayName ?? user.displayName ?? 'User'),
      email: typeof data.email === 'string' ? data.email : user.email ?? undefined,
      phone: 'phone' in data && typeof data.phone === 'string' ? data.phone : undefined,
      preferredLang: data.preferredLang === 'hi' ? 'hi' : 'en',
      platformRole: (data.platformRole as PlatformRole) ?? 'citizen',
      status: data.status === 'suspended' ? 'suspended' : 'active',
      isPlatformAdmin: isBootstrapAdmin || isAdminDoc,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateOwnProfile(uid: string, displayName: string): Promise<void> {
  const name = displayName.trim();
  if (!name || name.length > 120) throw new Error('Invalid display name');
  await updateDoc(doc(db, 'users', uid), { displayName: name, updatedAt: serverTimestamp() });
}

export async function hasCoordinatorMembership(incidentId: string, uid: string): Promise<boolean> {
  const membership = await getDoc(doc(db, 'incidentMemberships', incidentId + '_' + uid));
  const data = membership.data();
  return data?.uid === uid && data.incidentId === incidentId && data.status === 'active' && data.role === 'incident_coordinator';
}

export async function updateUserLanguage(uid: string, lang: Language): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      preferredLang: lang,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

function parseStoredOperationalSettings(data: Record<string, unknown> | undefined): OperationalSettings {
  if (!data) return DEFAULT_LIVE_SETTINGS;
  return {
    settingsId: 'global',
    publicIncidentInfo: data.publicIncidentInfo === true,
    citizenRequests: data.citizenRequests === true,
    orgOnboarding: data.orgOnboarding === true,
    volunteerRegistration: data.volunteerRegistration === true,
    liveCommitments: data.liveCommitments === true,
    allocationApprovals: data.allocationApprovals === true,
    dispatchManagement: data.dispatchManagement === true,
    distributionRecording: data.distributionRecording === true,
    optionalAiEnabled: data.optionalAiEnabled === true,
    emergencySuspension: data.emergencySuspension === true,
    suspensionBanner: typeof data.suspensionBanner === 'string' ? data.suspensionBanner : '',
    updatedByUid: typeof data.updatedByUid === 'string' ? data.updatedByUid : DEFAULT_LIVE_SETTINGS.updatedByUid,
    updatedAt: tsToIso(data.updatedAt),
  };
}

export async function loadOperationalSettings(): Promise<OperationalSettings> {
  try {
    const [snap, approval] = await Promise.all([
      getDocFromServer(doc(db, 'operationalSettings', 'global')),
      getDocFromServer(doc(db, 'releaseControls', 'operations')),
    ]);
    const d = snap.data();
    const settings = parseStoredOperationalSettings(d);
    if (approval.data()?.institutionalApproval === true && d?.emergencySuspension === false) return settings;
    return { ...DEFAULT_LIVE_SETTINGS, emergencySuspension: settings.emergencySuspension,
      suspensionBanner: settings.suspensionBanner, updatedByUid: settings.updatedByUid, updatedAt: settings.updatedAt };
  } catch {
    // Graceful fallback if uninitialized or offline
    return DEFAULT_LIVE_SETTINGS;
  }
}

export async function saveOperationalSettingsLive(
  changes: Partial<Omit<OperationalSettings, 'settingsId' | 'updatedAt' | 'updatedByUid'>>,
  reason: string
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Sign in required.');
  const path = 'operationalSettings/global';
  try {
    await runTransaction(db, async (tx) => {
      const settingsRef = doc(db, 'operationalSettings', 'global');
      const settings = { ...parseStoredOperationalSettings((await tx.get(settingsRef)).data()), ...changes };
      tx.set(settingsRef, {
        ...settings,
        settingsId: 'global',
        suspensionBanner: settings.suspensionBanner.slice(0, 280),
        updatedByUid: uid,
        updatedAt: serverTimestamp(),
      });
      const auditId = `aud_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      tx.set(doc(db, 'auditLogs', auditId), {
        auditId,
        actorUid: uid,
        actorRole: 'platform_admin',
        action: 'operational_settings.updated',
        targetCollection: 'operationalSettings',
        targetId: 'global',
        reason: reason.slice(0, 400),
        summary: `Emergency suspension=${settings.emergencySuspension}, citizenRequests=${settings.citizenRequests}, liveCommitments=${settings.liveCommitments}, allocations=${settings.allocationApprovals}`.slice(0, 500),
        createdAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadPublicIncidentsLive(): Promise<Incident[]> {
  const path = 'incidents';
  try {
    const q = query(
      collection(db, path),
      where('publicVisible', '==', true),
      where('status', 'in', ['active', 'recovery']),
      limit(25)
    );
    const snaps = await getDocs(q);
    return snaps.docs.filter((snapshot) => snapshot.data().isSimulation !== true && !/^sim[-_]/i.test(snapshot.id)).map((s) => {
      const d = s.data();
      return {
        incidentId: s.id,
        title: String(d.title ?? ''),
        titleHi: String(d.titleHi ?? d.title ?? ''),
        incidentType: d.incidentType ?? 'other',
        status: d.status ?? 'active',
        publicVisible: Boolean(d.publicVisible),
        officialReference: String(d.officialReference ?? ''),
        district: String(d.district ?? ''),
        state: String(d.state ?? ''),
        leadOrgId: String(d.leadOrgId ?? ''),
        bbox: Array.isArray(d.bbox) ? (d.bbox as [number, number, number, number]) : [78, 10, 79, 11],
        polygonCoords: [],
        operationalStart: tsToIso(d.createdAt),
        lastVerifiedAt: tsToIso(d.updatedAt),
        dataFreshnessAt: tsToIso(d.updatedAt),
        isSimulation: false,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function loadPublicReliefCentersLive(): Promise<ReliefCenter[]> {
  const path = 'reliefCenters';
  try {
    const q = query(
      collection(db, path),
      where('publicVisible', '==', true),
      where('visibilityTier', '==', 'public'),
      limit(50)
    );
    const snaps = await getDocs(q);
    return snaps.docs.filter((snapshot) => !/^sim[-_]/i.test(String(snapshot.data().incidentId ?? ''))).map((s) => {
      const d = s.data();
      return {
        centerId: s.id,
        incidentId: String(d.incidentId ?? ''),
        zoneId: String(d.zoneId ?? ''),
        orgId: String(d.orgId ?? ''),
        name: String(d.name ?? ''),
        visibilityTier: 'public',
        location: {
          lat: typeof d.lat === 'number' && Number.isFinite(d.lat) && Math.abs(d.lat) <= 90 ? d.lat : null,
          lng: typeof d.lng === 'number' && Number.isFinite(d.lng) && Math.abs(d.lng) <= 180 ? d.lng : null,
          geohash: '',
          addressText: String(d.addressText ?? ''),
        },
        operationalStatus: d.operationalStatus ?? 'preparing',
        verifiedCapacity: Number(d.verifiedCapacity ?? 0),
        reportedOccupancy: Number(d.reportedOccupancy ?? 0),
        capacityVerifiedAt: d.capacityVerifiedAt == null ? '' : tsToIso(d.capacityVerifiedAt),
        accessibilityFeatures: [],
        availableResources: [],
        contactChannel: String(d.contactChannel ?? ''),
        operationalHours: String(d.operationalHours ?? ''),
        admissionProcedure: String(d.admissionProcedure ?? ''),
        publicVisible: true,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createOrgApplicationLive(
  input: Omit<OrganizationApplication, 'appId' | 'applicantUid' | 'status' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Sign in required.');
  const appId = `app_${crypto.randomUUID()}`;
  const path = `organizationApplications/${appId}`;
  try {
    await setDoc(doc(db, 'organizationApplications', appId), {
      appId,
      applicantUid: uid,
      orgName: input.orgName.slice(0, 160),
      orgType: input.orgType,
      registrationNumber: input.registrationNumber.slice(0, 80),
      operatingDistricts: input.operatingDistricts.slice(0, 20),
      contactEmail: input.contactEmail.slice(0, 180),
      contactPhone: input.contactPhone.slice(0, 24),
      status: 'submitted',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return appId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function loadGovernanceWorkspace() {
  const readAll = async <T>(name: string) => {
    const records = await getDocsFromServer(query(collection(db, name), limit(100)));
    return records.docs.map((record) => ({
      ...record.data(), createdAt: tsToIso(record.data().createdAt), updatedAt: tsToIso(record.data().updatedAt),
    } as T));
  };
  const [orgApplications, organizations, auditLogs, settings] = await Promise.all([
    readAll<OrganizationApplication>('organizationApplications'),
    readAll<Organization>('organizations'),
    readAll<AuditLogEntry>('auditLogs'),
    getDocFromServer(doc(db, 'operationalSettings', 'global')),
  ]);
  return { governanceApplications: orgApplications, governanceOrganizations: organizations, auditLogs,
    configuredSettings: parseStoredOperationalSettings(settings.data()) };
}

export async function reviewOrganizationLive(appId: string, decision: 'approved' | 'rejected', notes: string) {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Sign in required');
  await runTransaction(db, async (tx) => {
    const ref = doc(db, 'organizationApplications', appId);
    const app = (await tx.get(ref)).data();
    if (!app) throw new Error('Application unavailable');
    if (app.status === decision) return;
    if (!['submitted', 'under_review'].includes(app.status)) throw new Error('The application has already been reviewed.');
    const orgId = appId;
    tx.update(ref, {
      status: decision, reviewedByUid: uid, reviewNotes: notes.slice(0, 400),
      ...(decision === 'approved' && { createdOrgId: orgId }), updatedAt: serverTimestamp(),
    });
    if (decision === 'approved') {
      tx.set(doc(db, 'organizations', orgId), {
        orgId, sourceApplicationId: appId, name: app.orgName, orgType: app.orgType, applicantUid: app.applicantUid,
        registrationNumber: app.registrationNumber, operatingDistricts: app.operatingDistricts,
        verificationStatus: 'verified', verifiedByUid: uid, enrolledIncidentIds: [],
        contactEmail: app.contactEmail ?? '', contactPhone: app.contactPhone ?? '',
        createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
      });
    }
  });
}

export async function setOrganizationStatusLive(orgId: string, verificationStatus: 'verified' | 'suspended' | 'revoked') {
  await updateDoc(doc(db, 'organizations', orgId), { verificationStatus, updatedAt: serverTimestamp() });
}

export type OrganizationMemberRole = 'org_admin' | 'org_staff' | 'warehouse_manager' | 'dispatcher';

export async function loadOrganizationMembers(orgId: string) {
  return readScoped<{ memberId: string; uid: string; role: OrganizationMemberRole; status: 'active' | 'invited' | 'revoked' }>(
    'organizationMembers', 'orgId', orgId,
  );
}

export async function saveOrganizationMember(orgId: string, uid: string, role: OrganizationMemberRole, status: 'active' | 'revoked') {
  const actorUid = auth.currentUser?.uid;
  const memberId = orgId + '_' + uid;
  if (!actorUid || actorUid === uid || !/^[a-zA-Z0-9_-]{1,128}$/.test(memberId)) throw new Error('Enter an eligible account ID.');
  await runTransaction(db, async (tx) => {
    const orgRef = doc(db, 'organizations', orgId);
    const ref = doc(db, 'organizationMembers', memberId);
    const [org, user, current] = await Promise.all([
      tx.get(orgRef), tx.get(doc(db, 'users', uid)), tx.get(ref),
    ]);
    if (!org.exists() || (status === 'active' && (org.data().verificationStatus !== 'verified' || user.data()?.status !== 'active'))) {
      throw new Error('Membership requires a verified organization and an active account.');
    }
    if (current.exists()) tx.update(ref, { role, status, updatedAt: serverTimestamp() });
    else if (status === 'active') {
      tx.set(ref, { memberId, orgId, uid, role, status, invitedByUid: actorUid,
        createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    } else throw new Error('Membership not found.');
  });
}

export async function submitAssistanceRequestLive(
  reqData: Pick<
    AssistanceRequest,
    | 'requestId'
    | 'trackingTokenHash'
    | 'incidentId'
    | 'localityText'
    | 'locationSource'
    | 'category'
    | 'requestedQty'
    | 'description'
    | 'contactChannel'
    | 'clientOperationId'
    | 'approxGeo'
  >
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Sign in with Google required to submit live Firestore requests.');
  const path = `assistanceRequests/${reqData.requestId}`;
  try {
    await runTransaction(db, async (tx) => {
      const idemRef = doc(db, 'idempotencyKeys', reqData.clientOperationId.slice(0, 120));
      const idemSnap = await tx.get(idemRef);
      if (idemSnap.exists()) {
        const operation = idemSnap.data();
        if (operation.actorUid !== uid || operation.endpoint !== 'assistanceRequests.create'
          || (operation.requestId !== undefined && operation.requestId !== reqData.requestId)) {
          throw new Error('This submission does not match the saved request.');
        }
        return;
      }

      tx.set(idemRef, {
        keyHash: reqData.clientOperationId.slice(0, 120),
        actorUid: uid,
        endpoint: 'assistanceRequests.create',
        requestId: reqData.requestId,
        createdAt: serverTimestamp(),
      });
      tx.set(doc(db, 'assistanceRequests', reqData.requestId), {
        requestId: reqData.requestId,
        trackingTokenHash: reqData.trackingTokenHash,
        reporterUid: uid,
        incidentId: reqData.incidentId,
        localityText: reqData.localityText.slice(0, 200),
        locationSource: reqData.locationSource,
        ...(reqData.locationSource === 'gps' && reqData.approxGeo && {
          approxLat: reqData.approxGeo.lat, approxLng: reqData.approxGeo.lng, geohash: reqData.approxGeo.geohash,
        }),
        category: reqData.category,
        requestedQty: reqData.requestedQty,
        description: reqData.description.slice(0, 1000),
        contactChannel: (reqData.contactChannel ?? '').slice(0, 120),
        consentGiven: true,
        status: 'submitted',
        clientOperationId: reqData.clientOperationId.slice(0, 120),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function withdrawAssistanceRequestLive(requestId: string): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Sign in required');
  await runTransaction(db, async (transaction) => {
    const ref = doc(db, 'assistanceRequests', requestId);
    const current = (await transaction.get(ref)).data();
    if (!current || current.reporterUid !== uid) throw new Error('Request unavailable');
    if (current.status === 'withdrawn') return;
    if (current.status !== 'submitted' && current.status !== 'under_review') throw new Error('This request is no longer pending');
    transaction.update(ref, { status: 'withdrawn', updatedAt: serverTimestamp() });
  });
}

export async function submitPledgeLive(
  pledge: Pick<
    Pledge,
    | 'pledgeId'
    | 'incidentId'
    | 'resourceId'
    | 'offeredQty'
    | 'originalUnit'
    | 'normalizedQty'
    | 'baseUnit'
    | 'condition'
    | 'logisticsMode'
    | 'pickupLocation'
    | 'expiryDate'
    | 'availableFrom'
    | 'availableUntil'
    | 'restrictions'
  >
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Sign in required.');
  const path = `pledges/${pledge.pledgeId}`;
  try {
    await setDoc(doc(db, 'pledges', pledge.pledgeId), {
      pledgeId: pledge.pledgeId,
      supplierUid: uid,
      incidentId: pledge.incidentId,
      resourceId: pledge.resourceId,
      offeredQty: pledge.offeredQty,
      originalUnit: pledge.originalUnit,
      normalizedQty: pledge.normalizedQty,
      committedQty: 0,
      baseUnit: pledge.baseUnit,
      condition: pledge.condition,
      logisticsMode: pledge.logisticsMode,
      pickupLocation: (pledge.pickupLocation ?? '').slice(0, 200),
      ...(pledge.expiryDate && { expiryIso: pledge.expiryDate }),
      ...(pledge.availableFrom && { availableFromIso: pledge.availableFrom }),
      ...(pledge.availableUntil && { availableUntilIso: pledge.availableUntil }),
      ...(pledge.restrictions && { restrictions: pledge.restrictions.slice(0, 240) }),
      status: 'submitted',
      verifiedPhysically: false,
      version: 1,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

async function readScoped<T>(name: string, field: string, value: string): Promise<T[]> {
  const snapshot = await getDocsFromServer(query(collection(db, name), where(field, '==', value), limit(100)));
  return snapshot.docs.map((entry) => {
    const record = entry.data();
    return { ...record,
      ...('createdAt' in record && { createdAt: tsToIso(record.createdAt) }),
      ...('updatedAt' in record && { updatedAt: tsToIso(record.updatedAt) }),
    } as T;
  });
}

export async function loadPersonalWorkspace(uid: string, includeTasks: boolean) {
  const [assistanceRequests, pledges, orgApplications, notifications, volunteer, taskAssignments, openTasks] = await Promise.allSettled([
    loadMyRequestsLive(uid),
    readScoped<Pledge & { expiryIso?: string; availableFromIso?: string; availableUntilIso?: string }>('pledges', 'supplierUid', uid),
    readScoped<OrganizationApplication>('organizationApplications', 'applicantUid', uid),
    readScoped<AppNotification>('notifications', 'recipientUid', uid),
    getDocFromServer(doc(db, 'volunteerProfiles', uid)),
    readScoped<TaskAssignment>('taskAssignments', 'uid', uid),
    includeTasks ? getDocsFromServer(query(collection(db, 'tasks'), where('status', '==', 'open'),
      where('isHazardousOrSpecialized', '==', false), limit(50))) : null,
  ]);
  const volunteerData = volunteer.status === 'fulfilled' ? volunteer.value.data() : undefined;
  const tasks: VolunteerTask[] = openTasks.status === 'fulfilled' && openTasks.value
    ? openTasks.value.docs.map((snap) => {
      const record = snap.data();
      return { ...record, taskId: snap.id, shiftStart: record.shiftStartIso, shiftEnd: record.shiftEndIso,
        district: record.district ?? '', requiredQualifications: record.requiredQualifications ?? [],
        requiredLanguages: record.requiredLanguages ?? [] } as VolunteerTask;
    }) : [];
  const volunteers: VolunteerProfile[] = volunteerData ? [{
    uid, displayName: volunteerData.displayName ?? '', ageBracket: volunteerData.ageBracket,
    skills: volunteerData.skills ?? [], languages: volunteerData.languages ?? [],
    availabilitySlots: [], availabilityText: volunteerData.availabilityText ?? '',
    preferredDistricts: volunteerData.preferredDistricts ?? [], verifiedQualifications: [],
    verificationStatus: 'pending', activeAssignmentsCount: volunteerData.activeAssignmentsCount,
    maxConcurrentTasks: volunteerData.maxConcurrentTasks,
    safetyPolicyAcceptedAt: tsToIso(volunteerData.updatedAt),
  }] : [];
  return {
    ...(assistanceRequests.status === 'fulfilled' && { assistanceRequests: assistanceRequests.value }),
    ...(pledges.status === 'fulfilled' && { pledges: pledges.value.map((p) => ({
      ...p, supplierName: '', expiryDate: p.expiryIso ?? null, availableFrom: p.availableFromIso ?? '',
      availableUntil: p.availableUntilIso ?? '', fulfilledQty: p.fulfilledQty ?? 0,
    })) }),
    ...(orgApplications.status === 'fulfilled' && { orgApplications: orgApplications.value }),
    ...(notifications.status === 'fulfilled' && { notifications: notifications.value }),
    ...(volunteer.status === 'fulfilled' && { volunteers }),
    ...(taskAssignments.status === 'fulfilled' && { taskAssignments: taskAssignments.value }),
    tasks,
  };
}

export async function loadOrganizationWorkspace(uid: string) {
  const memberships = await readScoped<{ orgId: string; status: string }>('organizationMembers', 'uid', uid);
  const orgIds = [...new Set(memberships.filter((member) => member.status === 'active').map((member) => member.orgId))];
  const workspaces = await Promise.all(orgIds.map(async (orgId) => {
    const org = await getDocFromServer(doc(db, 'organizations', orgId));
    if (org.data()?.verificationStatus !== 'verified') return null;
    const [warehouses, batches, consignments, distributions, reservations, movements] = await Promise.all([
      readScoped<Warehouse>('warehouses', 'orgId', orgId),
      readScoped<InventoryBatch & { expiryIso?: string }>('inventoryBatches', 'orgId', orgId),
      readScoped<Consignment>('consignments', 'sourceOrgId', orgId),
      readScoped<DistributionEvent>('distributionEvents', 'orgId', orgId),
      readScoped<Reservation>('reservations', 'sourceOrgId', orgId),
      readScoped<InventoryMovement>('inventoryMovements', 'orgId', orgId),
    ]);
    return {
      org: { ...org.data(), orgId } as Organization, warehouses, consignments, distributions, reservations, movements,
      batches: batches.map((batch) => ({ ...batch, expiryDate: batch.expiryIso ?? batch.expiryDate ?? null })),
    };
  }));
  return {
    organizations: workspaces.flatMap((item) => item ? [item.org] : []),
    warehouses: workspaces.flatMap((item) => item?.warehouses ?? []),
    batches: workspaces.flatMap((item) => item?.batches ?? []),
    consignments: workspaces.flatMap((item) => item?.consignments ?? []),
    distributions: workspaces.flatMap((item) => item?.distributions ?? []),
    reservations: workspaces.flatMap((item) => item?.reservations ?? []),
    movements: workspaces.flatMap((item) => item?.movements ?? []),
  };
}

export async function intakeInventoryLive(input: {
  warehouseId: string;
  resourceId: string;
  lotCode: string;
  qty: number;
  condition: InventoryBatch['condition'];
  expiryDate: string | null;
  medicalAuthorized: boolean;
  reason: string;
}) {
  const uid = auth.currentUser?.uid;
  const resource = CATALOG_BY_ID[input.resourceId];
  const lotCode = input.lotCode.trim().toUpperCase();
  const reason = input.reason.trim();
  if (!uid || !resource || !lotCode || lotCode.length > 80 || !reason || reason.length > 300
    || !Number.isFinite(input.qty) || input.qty <= 0) throw new Error('A valid resource, lot, quantity and reason are required.');
  const expiryIso = input.expiryDate ? new Date(input.expiryDate).toISOString() : null;
  const warehouse = (await getDocFromServer(doc(db, 'warehouses', input.warehouseId))).data();
  if (!warehouse || warehouse.status !== 'active') throw new Error('Select an active warehouse.');
  const lot = doc(collection(db, 'inventoryBatches'));
  const movement = doc(collection(db, 'inventoryMovements'));
  const batch = writeBatch(db);
  batch.set(lot, {
    batchId: lot.id, warehouseId: input.warehouseId, orgId: warehouse.orgId,
    resourceId: input.resourceId, baseUnit: resource.baseUnit, lotCode,
    onHandQty: input.qty, availableQty: input.qty, reservedQty: 0, incomingQty: 0,
    dispatchedQty: 0, damagedQty: 0, expiredQty: 0, condition: input.condition,
    ...(expiryIso && { expiryIso }), medicalAuthorized: input.medicalAuthorized,
    intakeMovementId: movement.id, version: 1, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  });
  batch.set(movement, {
    movementId: movement.id, batchId: lot.id, warehouseId: input.warehouseId, orgId: warehouse.orgId,
    movementType: 'intake', deltaOnHand: input.qty, deltaReserved: 0, deltaDispatched: 0,
    referenceType: 'manual_audit', referenceId: lot.id, reason, actorUid: uid, createdAt: serverTimestamp(),
  });
  await batch.commit();
  return lot.id;
}

export async function markOwnNotificationRead(notificationId: string) {
  await updateDoc(doc(db, 'notifications', notificationId), { read: true });
}

export async function withdrawPledgeLive(pledgeId: string) {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Sign in required');
  await runTransaction(db, async (tx) => {
    const ref = doc(db, 'pledges', pledgeId);
    const pledge = (await tx.get(ref)).data();
    if (!pledge || pledge.supplierUid !== uid) throw new Error('Pledge unavailable');
    if (pledge.status === 'withdrawn') return;
    if (!canTransitionPledge(pledge.status, 'withdrawn', pledge.committedQty).allowed) throw new Error('Pledge cannot be withdrawn');
    tx.update(ref, { status: 'withdrawn', version: pledge.version + 1, updatedAt: serverTimestamp() });
  });
}

export async function requestVolunteerAssignment(taskId: string) {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Sign in required');
  const assignmentId = taskId + '_' + uid;
  await runTransaction(db, async (tx) => {
    const ref = doc(db, 'taskAssignments', assignmentId);
    const taskRef = doc(db, 'tasks', taskId);
    const [assignment, taskSnap] = await Promise.all([tx.get(ref), tx.get(taskRef)]);
    if (assignment.exists()) return;
    const task = taskSnap.data();
    if (!task || task.status !== 'open' || task.isHazardousOrSpecialized || task.slotsFilled >= task.slotsNeeded) {
      throw new Error('Task unavailable');
    }
    tx.set(ref, {
      assignmentId, taskId, incidentId: task.incidentId, uid, status: 'proposed', safetyAcknowledged: true,
      createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    });
  });
}

export async function updateOwnAssignment(
  assignmentId: string,
  status: 'accepted' | 'declined' | 'active' | 'completed' | 'cancelled',
  hoursLogged?: number,
) {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Sign in required');
  await runTransaction(db, async (tx) => {
    const ref = doc(db, 'taskAssignments', assignmentId);
    const assignment = (await tx.get(ref)).data();
    if (!assignment || assignment.uid !== uid) throw new Error('Assignment unavailable');
    if (assignment.status === status) return;
    tx.update(ref, {
      status, updatedAt: serverTimestamp(),
      ...(status === 'completed' && { hoursLogged: hoursLogged ?? 0 }),
    });
  });
}

export async function saveVolunteerProfileLive(
  profile: Pick<
    VolunteerProfile,
    'displayName' | 'ageBracket' | 'skills' | 'languages' | 'preferredDistricts' | 'maxConcurrentTasks' | 'availabilityText'
  >
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Sign in required.');
  const path = `volunteerProfiles/${uid}`;
  try {
    const ref = doc(db, 'volunteerProfiles', uid);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid,
        displayName: profile.displayName.slice(0, 120),
        ageBracket: profile.ageBracket,
        skills: profile.skills.slice(0, 20),
        languages: profile.languages.slice(0, 10),
        preferredDistricts: profile.preferredDistricts.slice(0, 15),
        activeAssignmentsCount: 0,
        maxConcurrentTasks: profile.maxConcurrentTasks,
        availabilityText: profile.availabilityText?.slice(0, 160) ?? '',
        safetyPolicyAccepted: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        displayName: profile.displayName.slice(0, 120),
        ageBracket: profile.ageBracket,
        skills: profile.skills.slice(0, 20),
        languages: profile.languages.slice(0, 10),
        preferredDistricts: profile.preferredDistricts.slice(0, 15),
        maxConcurrentTasks: profile.maxConcurrentTasks,
        availabilityText: profile.availabilityText?.slice(0, 160) ?? '',
        safetyPolicyAccepted: true,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function executeAtomicReservationLive(params: Parameters<typeof executeAtomicReservation>[2]) {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Sign in required.');
  try {
    return await executeAtomicReservation(db, uid, params);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'requirements/' + params.requirementId);
  }
}

export async function loadMyRequestsLive(uid: string): Promise<AssistanceRequest[]> {
  const path = 'assistanceRequests';
  try {
    const q = query(collection(db, path), where('reporterUid', '==', uid), limit(30));
    const snaps = await getDocs(q);
    return snaps.docs.map((s) => {
      const d = s.data();
      return {
        requestId: s.id,
        trackingToken: 'Saved on submission',
        trackingTokenHash: String(d.trackingTokenHash ?? ''),
        reporterUid: String(d.reporterUid ?? ''),
        incidentId: String(d.incidentId ?? ''),
        localityText: String(d.localityText ?? ''),
        locationSource: d.locationSource === 'gps' ? 'gps' : 'manual',
        category: d.category ?? 'other_approved',
        requestedQty: Number(d.requestedQty ?? 0),
        description: String(d.description ?? ''),
        contactChannel: typeof d.contactChannel === 'string' ? d.contactChannel : undefined,
        consentGiven: Boolean(d.consentGiven),
        status: d.status ?? 'submitted',
        clientOperationId: String(d.clientOperationId ?? ''),
        createdAt: tsToIso(d.createdAt),
        updatedAt: tsToIso(d.updatedAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export { completeGoogleRedirect, testFirestoreConnection, watchAuth } from './firebase';
