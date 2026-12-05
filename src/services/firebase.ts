import { initializeApp, getApps, getApp, type FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, getRedirectResult, GoogleAuthProvider, onAuthStateChanged, type Auth, type User } from 'firebase/auth';
import {
  connectFirestoreEmulator,
  doc,
  getDocFromServer,
  getFirestore,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export const isFirebaseConfigured = Boolean(
  firebaseConfig?.projectId &&
    firebaseConfig.projectId !== 'remixed-project-id' &&
    firebaseConfig.apiKey
);

export const FIREBASE_META = {
  projectId: firebaseConfig.projectId,
  firestoreDatabaseId: firebaseConfig.firestoreDatabaseId || '(default)',
  storageBucket: firebaseConfig.storageBucket || '',
  authDomain: firebaseConfig.authDomain || '',
};

const useEmulators = import.meta.env.DEV && import.meta.env.VITE_RELIEFGRID_EMULATORS === '1';
export const supportsSameOriginAuthRedirect = !useEmulators && import.meta.env.VITE_FIREBASE_USE_SAME_ORIGIN_AUTH === 'true'
  && typeof window !== 'undefined' && window.location.protocol === 'https:';

let app: FirebaseApp;
if (getApps().length > 0) {
  app = getApp();
} else {
  app = initializeApp(useEmulators
    ? { ...firebaseConfig, projectId: 'demo-reliefgrid', apiKey: 'demo-reliefgrid', authDomain: 'demo-reliefgrid.firebaseapp.com' }
    : supportsSameOriginAuthRedirect
    ? { ...firebaseConfig, authDomain: window.location.host }
    : firebaseConfig);
}

// CRITICAL: Pass provisioned firestoreDatabaseId so reads/writes target this dedicated database
export const db: Firestore = firebaseConfig.firestoreDatabaseId
  ? getFirestore(app, firebaseConfig.firestoreDatabaseId)
  : getFirestore(app);

export const auth: Auth = getAuth(app);
if (useEmulators) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
}
export function watchAuth(onChange: (user: User | null) => void): () => void {
  return onAuthStateChanged(auth, onChange);
}

export async function completeGoogleRedirect(): Promise<void> {
  if (supportsSameOriginAuthRedirect) await getRedirectResult(auth);
}

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : 'unknown';
  if (import.meta.env.DEV) console.error('ReliefGrid data operation failed', operationType, path, code);
  throw new Error(code === 'permission-denied' ? 'Your account does not have permission for this action.' : 'This action could not be completed. Please try again.');
}

export interface LiveConnectionStatus {
  checked: boolean;
  reachable: boolean;
  offlineDetected: boolean;
  detail: string;
  checkedAt: string;
}

/**
 * Startup connectivity check per Firebase integration specification.
 * Strictly distinguishes config presence from live server response.
 */
export async function testFirestoreConnection(): Promise<LiveConnectionStatus> {
  const checkedAt = new Date().toISOString();
  if (!isFirebaseConfigured) {
    return {
      checked: true,
      reachable: false,
      offlineDetected: false,
      detail: 'Firebase configuration missing or placeholder.',
      checkedAt,
    };
  }
  try {
    await getDocFromServer(doc(db, 'operationalSettings', 'global'));
    return {
      checked: true,
      reachable: true,
      offlineDetected: false,
      detail: `Connected to Firestore database '${FIREBASE_META.firestoreDatabaseId}'.`,
      checkedAt,
    };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.includes('the client is offline')) {
      console.error('Please check your Firebase configuration (client appears offline).');
      return {
        checked: true,
        reachable: false,
        offlineDetected: true,
        detail: 'Client offline or unreachable Firestore endpoint.',
        checkedAt,
      };
    }
    // A permission-denied response still proves network reachability to the live rules engine
    if (msg.includes('permission') || msg.includes('PERMISSION_DENIED')) {
      return {
        checked: true,
        reachable: true,
        offlineDetected: false,
        detail: `Firestore reachable (rules active on '${FIREBASE_META.firestoreDatabaseId}').`,
        checkedAt,
      };
    }
    return {
      checked: true,
      reachable: false,
      offlineDetected: false,
      detail: msg.slice(0, 140),
      checkedAt,
    };
  }
}
