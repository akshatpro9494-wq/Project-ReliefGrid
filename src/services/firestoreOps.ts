import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Timestamp,
} from 'firebase/firestore';
import { signInWithPopup, signInWithRedirect, signOut, type User } from 'firebase/auth';
import { computeUnmetDemand } from '../domain/inventory';
import { DEFAULT_LIVE_SETTINGS } from '../domain/workspace';
import type {
  AssistanceRequest,
  Incident,
  Language,
  OperationalSettings,
  OrganizationApplication,
  PlatformRole,
  Pledge,
  ReliefCenter,
  Requirement,
  VolunteerProfile,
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
    const snap = await getDoc(ref);
    let isAdminDoc = false;
    try {
      const adminSnap = await getDoc(doc(db, 'admins', user.uid));
      isAdminDoc = adminSnap.exists();
    } catch {
      isAdminDoc = false;
    }

    if (!snap.exists()) {
      const role: PlatformRole = isBootstrapAdmin || isAdminDoc ? 'platform_admin' : 'citizen';
      const displayName = (user.displayName || user.email?.split('@')[0] || 'ReliefGrid User').slice(0, 120);
      await setDoc(ref, {
        uid: user.uid,
        displayName,
        email: (user.email ?? '').slice(0, 180),
        preferredLang,
        platformRole: role,
        status: 'active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return {
        uid: user.uid,
        displayName,
        email: user.email ?? undefined,
        preferredLang,
        platformRole: role,
        status: 'active',
        isPlatformAdmin: isBootstrapAdmin || isAdminDoc,
      };
    }

    const data = snap.data();
    return {
      uid: user.uid,
      displayName: String(data.displayName ?? user.displayName ?? 'User'),
      email: typeof data.email === 'string' ? data.email : user.email ?? undefined,
      phone: typeof data.phone === 'string' ? data.phone : undefined,
      preferredLang: data.preferredLang === 'hi' ? 'hi' : 'en',
      platformRole: (data.platformRole as PlatformRole) ?? 'citizen',
      status: data.status === 'suspended' ? 'suspended' : 'active',
      isPlatformAdmin: isBootstrapAdmin || isAdminDoc,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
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

export async function loadOperationalSettings(): Promise<OperationalSettings> {
  const path = 'operationalSettings/global';
  try {
    const snap = await getDoc(doc(db, 'operationalSettings', 'global'));
    if (!snap.exists()) return DEFAULT_LIVE_SETTINGS;
    const d = snap.data();
    return {
      settingsId: 'global',
      publicIncidentInfo: Boolean(d.publicIncidentInfo),
      citizenRequests: Boolean(d.citizenRequests),
      orgOnboarding: Boolean(d.orgOnboarding),
      volunteerRegistration: Boolean(d.volunteerRegistration),
      liveCommitments: Boolean(d.liveCommitments),
      allocationApprovals: Boolean(d.allocationApprovals),
      dispatchManagement: Boolean(d.dispatchManagement),
      distributionRecording: Boolean(d.distributionRecording),
      optionalAiEnabled: Boolean(d.optionalAiEnabled),
      emergencySuspension: Boolean(d.emergencySuspension),
      suspensionBanner: typeof d.suspensionBanner === 'string' ? d.suspensionBanner : '',
      updatedByUid: String(d.updatedByUid ?? 'admin'),
      updatedAt: tsToIso(d.updatedAt),
    };
  } catch {
    // Graceful fallback if uninitialized or offline
    return DEFAULT_LIVE_SETTINGS;
  }
}

export async function saveOperationalSettingsLive(
  settings: Omit<OperationalSettings, 'updatedAt'>,
  reason: string
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Sign in required.');
  const path = 'operationalSettings/global';
  try {
    await runTransaction(db, async (tx) => {
      tx.set(doc(db, 'operationalSettings', 'global'), {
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
  const appId = `app_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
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
  >
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Sign in with Google required to submit live Firestore requests.');
  const path = `assistanceRequests/${reqData.requestId}`;
  try {
    await runTransaction(db, async (tx) => {
      const idemRef = doc(db, 'idempotencyKeys', reqData.clientOperationId.slice(0, 120));
      const idemSnap = await tx.get(idemRef);
      if (idemSnap.exists()) return; // Idempotent replay protection

      tx.set(idemRef, {
        keyHash: reqData.clientOperationId.slice(0, 120),
        actorUid: uid,
        endpoint: 'assistanceRequests.create',
        createdAt: serverTimestamp(),
      });
      tx.set(doc(db, 'assistanceRequests', reqData.requestId), {
        requestId: reqData.requestId,
        trackingTokenHash: reqData.trackingTokenHash,
        reporterUid: uid,
        incidentId: reqData.incidentId,
        localityText: reqData.localityText.slice(0, 200),
        locationSource: reqData.locationSource,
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

export async function saveVolunteerProfileLive(
  profile: Pick<
    VolunteerProfile,
    'displayName' | 'ageBracket' | 'skills' | 'languages' | 'preferredDistricts' | 'maxConcurrentTasks'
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
        safetyPolicyAccepted: true,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

/**
 * Genuine Cloud Firestore atomic reservation transaction with idempotency lock,
 * optimistic version bump, and capped partial reservation (min(requested, U, available)).
 */
export async function executeAtomicReservationLive(params: {
  idempotencyKey: string;
  allocationId: string;
  incidentId: string;
  requirementId: string;
  batchId: string;
  requestedQty: number;
  overrideJustification?: string;
}): Promise<{ reservedQty: number; remainingUnmet: number; replayed: boolean }> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Sign in required.');
  const path = `requirements/${params.requirementId}`;
  try {
    return await runTransaction(db, async (tx) => {
      const idemRef = doc(db, 'idempotencyKeys', params.idempotencyKey.slice(0, 120));
      const reqRef = doc(db, 'requirements', params.requirementId);
      const batRef = doc(db, 'inventoryBatches', params.batchId);

      const [idemSnap, reqSnap, batSnap] = await Promise.all([
        tx.get(idemRef),
        tx.get(reqRef),
        tx.get(batRef),
      ]);

      if (idemSnap.exists()) {
        const rd = reqSnap.data() as Partial<Requirement> | undefined;
        return { reservedQty: 0, remainingUnmet: Number(rd?.unallocatedQty ?? 0), replayed: true };
      }
      if (!reqSnap.exists() || !batSnap.exists()) {
        throw new Error('Requirement or inventory batch not found.');
      }

      const r = reqSnap.data();
      const b = batSnap.data();
      const currentU = computeUnmetDemand(
        Number(r.verifiedQty ?? 0),
        Number(r.deliveredQty ?? 0),
        Number(r.committedQty ?? 0)
      );
      const avail = Number(b.availableQty ?? 0);
      const reservable = Math.min(params.requestedQty, currentU, avail);
      if (reservable <= 0) {
        throw new Error('409 CONFLICT: Requirement already met or batch out of stock.');
      }

      const nextC = Number(r.committedQty ?? 0) + reservable;
      const nextU = computeUnmetDemand(Number(r.verifiedQty ?? 0), Number(r.deliveredQty ?? 0), nextC);
      const nextReserved = Number(b.reservedQty ?? 0) + reservable;
      const nextAvail = Number(b.onHandQty ?? 0) - nextReserved;
      const resId = `rsv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const movId = `mov_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const audId = `aud_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

      tx.set(idemRef, {
        keyHash: params.idempotencyKey.slice(0, 120),
        actorUid: uid,
        endpoint: 'allocations.approve',
        createdAt: serverTimestamp(),
      });
      tx.update(reqRef, {
        committedQty: nextC,
        unallocatedQty: nextU,
        version: Number(r.version ?? 1) + 1,
        updatedAt: serverTimestamp(),
      });
      tx.update(batRef, {
        reservedQty: nextReserved,
        availableQty: nextAvail,
        version: Number(b.version ?? 1) + 1,
        updatedAt: serverTimestamp(),
      });
      tx.set(doc(db, 'reservations', resId), {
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
      tx.set(doc(db, 'inventoryMovements', movId), {
        movementId: movId,
        batchId: params.batchId,
        warehouseId: String(b.warehouseId),
        orgId: String(b.orgId),
        movementType: 'reserve',
        deltaOnHand: 0,
        deltaReserved: reservable,
        deltaDispatched: 0,
        referenceType: 'reservation',
        referenceId: resId,
        reason: `Atomic reservation for ${params.requirementId}`,
        actorUid: uid,
        createdAt: serverTimestamp(),
      });
      tx.set(doc(db, 'auditLogs', audId), {
        auditId: audId,
        actorUid: uid,
        actorRole: 'incident_coordinator',
        action: 'allocation.approved_reserved',
        targetCollection: 'reservations',
        targetId: resId,
        incidentId: params.incidentId,
        orgId: String(b.orgId),
        reason: (params.overrideJustification ?? 'Coordinator approval').slice(0, 400),
        summary: `Reserved ${reservable} of ${params.requestedQty} requested (remaining U=${nextU}).`,
        createdAt: serverTimestamp(),
      });

      return { reservedQty: reservable, remainingUnmet: nextU, replayed: false };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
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
