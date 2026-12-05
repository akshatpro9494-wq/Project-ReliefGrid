/**
 * Cloudflare Workers-compatible Cloud Firestore REST API v1 adapter.
 * Uses pure Fetch API + Web Crypto RS256 (ZERO firebase-admin, ZERO gRPC, ZERO Node.js fs/http).
 *
 * Targets the exact configured projectId + firestoreDatabaseId so ReliefGrid never silently
 * falls back to `(default)` when a dedicated named database is provisioned.
 */
import { bytesToBase64Url } from './firebaseAuth';

const GOOGLE_TOKEN_URI = 'https://oauth2.googleapis.com/token';
const FIRESTORE_SCOPE = 'https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/identitytoolkit';

export interface ServiceAccountCredentials {
  client_email: string;
  private_key: string;
  project_id?: string;
  token_uri?: string;
}

export interface FirestoreRestConfig {
  projectId: string;
  databaseId: string;
  fetchFn?: typeof fetch;
}

export type FirestoreRestValue =
  | { nullValue: null }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { stringValue: string }
  | { timestampValue: string }
  | { arrayValue: { values?: FirestoreRestValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreRestValue> } };

export interface FirestoreRestWrite {
  update?: {
    name: string;
    fields: Record<string, FirestoreRestValue>;
  };
  delete?: string;
  currentDocument?: { exists?: boolean; updateTime?: string };
  updateTransforms?: Array<{
    fieldPath: string;
    setToServerValue?: 'REQUEST_TIME';
  }>;
}

let cachedSaToken: { token: string; expiresAtMs: number; clientEmail: string } | null = null;

export function parseServiceAccountJson(raw: string | undefined): ServiceAccountCredentials | null {
  if (!raw || raw.trim().length === 0) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<ServiceAccountCredentials>;
    if (
      typeof parsed.client_email === 'string' &&
      parsed.client_email.includes('@') &&
      typeof parsed.private_key === 'string' &&
      parsed.private_key.includes('BEGIN PRIVATE KEY')
    ) {
      return {
        client_email: parsed.client_email,
        private_key: parsed.private_key,
        project_id: typeof parsed.project_id === 'string' ? parsed.project_id : undefined,
        token_uri: typeof parsed.token_uri === 'string' ? parsed.token_uri : undefined,
      };
    }
    return null;
  } catch {
    return null;
  }
}

function pemToPkcs8Bytes(pem: string): ArrayBuffer {
  const clean = pem
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '');
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes.buffer;
}

/**
 * Mints a short-lived Google OAuth2 access token from a service account JSON using Web Crypto RS256.
 */
export async function getServiceAccountAccessToken(
  creds: ServiceAccountCredentials,
  fetchFn: typeof fetch = fetch
): Promise<string> {
  const nowMs = Date.now();
  if (
    cachedSaToken &&
    cachedSaToken.clientEmail === creds.client_email &&
    nowMs < cachedSaToken.expiresAtMs - 5 * 60 * 1000
  ) {
    return cachedSaToken.token;
  }

  const nowSec = Math.floor(nowMs / 1000);
  const tokenUri = creds.token_uri || GOOGLE_TOKEN_URI;
  const enc = new TextEncoder();
  const headerB64 = bytesToBase64Url(enc.encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' })));
  const claimB64 = bytesToBase64Url(
    enc.encode(
      JSON.stringify({
        iss: creds.client_email,
        scope: FIRESTORE_SCOPE,
        aud: tokenUri,
        iat: nowSec,
        exp: nowSec + 3600,
      })
    )
  );
  const signingInput = `${headerB64}.${claimB64}`;

  const privateKey = await crypto.subtle.importKey(
    'pkcs8',
    pemToPkcs8Bytes(creds.private_key),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const signature = await crypto.subtle.sign(
    { name: 'RSASSA-PKCS1-v1_5' },
    privateKey,
    enc.encode(signingInput)
  );
  const assertion = `${signingInput}.${bytesToBase64Url(new Uint8Array(signature))}`;

  const res = await fetchFn(tokenUri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  if (!res.ok) {
    throw new Error(`SERVICE_ACCOUNT_TOKEN_EXCHANGE_FAILED_${res.status}`);
  }
  const data = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token) {
    throw new Error('SERVICE_ACCOUNT_MISSING_ACCESS_TOKEN');
  }
  cachedSaToken = {
    token: data.access_token,
    expiresAtMs: nowMs + (Number(data.expires_in) || 3600) * 1000,
    clientEmail: creds.client_email,
  };
  return data.access_token;
}

export function buildDatabaseRoot(projectId: string, databaseId: string): string {
  const safeDb = databaseId && databaseId.trim().length > 0 ? databaseId.trim() : '(default)';
  return `projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(safeDb)}`;
}

export function toFirestoreValue(val: unknown): FirestoreRestValue {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    if (Number.isInteger(val)) return { integerValue: String(val) };
    return { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (val instanceof Date) return { timestampValue: val.toISOString() };
  if (Array.isArray(val)) return { arrayValue: { values: val.map((v) => toFirestoreValue(v)) } };
  if (typeof val === 'object') {
    const fields: Record<string, FirestoreRestValue> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) fields[k] = toFirestoreValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

export function fromFirestoreValue(val: FirestoreRestValue | undefined): unknown {
  if (!val) return null;
  if ('nullValue' in val) return null;
  if ('booleanValue' in val) return val.booleanValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return val.doubleValue;
  if ('stringValue' in val) return val.stringValue;
  if ('timestampValue' in val) return val.timestampValue;
  if ('arrayValue' in val) return (val.arrayValue.values ?? []).map((v) => fromFirestoreValue(v));
  if ('mapValue' in val) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val.mapValue.fields ?? {})) {
      out[k] = fromFirestoreValue(v);
    }
    return out;
  }
  return null;
}

export class FirestoreRestClient {
  private readonly projectId: string;
  private readonly databaseId: string;
  private readonly fetchFn: typeof fetch;
  private readonly dbRoot: string;
  private readonly baseUrl: string;

  constructor(config: FirestoreRestConfig) {
    this.projectId = config.projectId;
    this.databaseId = config.databaseId || '(default)';
    this.fetchFn = config.fetchFn ?? ((input, init) => fetch(input, init));
    this.dbRoot = buildDatabaseRoot(this.projectId, this.databaseId);
    this.baseUrl = `https://firestore.googleapis.com/v1/${this.dbRoot}`;
  }

  documentPath(collectionPath: string, docId: string): string {
    return `${this.dbRoot}/documents/${collectionPath}/${encodeURIComponent(docId)}`;
  }

  async checkReachability(bearerToken?: string): Promise<{
    reachable: boolean;
    rulesResponding: boolean;
    status: number | null;
    detail: string;
  }> {
    const url = `${this.baseUrl}/documents/operationalSettings/global`;
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (bearerToken) headers.Authorization = `Bearer ${bearerToken}`;
    try {
      const res = await this.fetchFn(url, { method: 'GET', headers });
      if (res.status === 200 || res.status === 404) {
        return {
          reachable: true,
          rulesResponding: true,
          status: res.status,
          detail:
            res.status === 200
              ? 'Firestore REST API returned operationalSettings/global.'
              : 'Firestore REST API reachable (document uninitialized; safe defaults apply).',
        };
      }
      if (res.status === 403) {
        return {
          reachable: true,
          rulesResponding: true,
          status: 403,
          detail: 'Firestore REST API reachable and enforcing deployed security rules.',
        };
      }
      return {
        reachable: false,
        rulesResponding: false,
        status: res.status,
        detail: `Firestore REST API returned HTTP ${res.status}.`,
      };
    } catch {
      return {
        reachable: false,
        rulesResponding: false,
        status: null,
        detail: 'Network error reaching Firestore REST endpoint.',
      };
    }
  }

  async getDocument(
    collectionPath: string,
    docId: string,
    bearerToken?: string,
    transaction?: string
  ): Promise<{ exists: boolean; updateTime?: string; data?: Record<string, unknown> }> {
    const qs = transaction ? `?transaction=${encodeURIComponent(transaction)}` : '';
    const url = `${this.baseUrl}/documents/${collectionPath}/${encodeURIComponent(docId)}${qs}`;
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (bearerToken) headers.Authorization = `Bearer ${bearerToken}`;
    const res = await this.fetchFn(url, { method: 'GET', headers });
    if (res.status === 404) return { exists: false };
    if (!res.ok) throw new Error(`FIRESTORE_GET_FAILED_${res.status}`);
    const raw = (await res.json()) as {
      updateTime?: string;
      fields?: Record<string, FirestoreRestValue>;
    };
    const data: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(raw.fields ?? {})) {
      data[k] = fromFirestoreValue(v);
    }
    return { exists: true, updateTime: raw.updateTime, data };
  }

  async beginTransaction(bearerToken: string, retryTransaction?: string): Promise<string> {
    const url = `${this.baseUrl}/documents:beginTransaction`;
    const body = {
      options: {
        readWrite: retryTransaction ? { retryTransaction } : {},
      },
    };
    const res = await this.fetchFn(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${bearerToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`FIRESTORE_BEGIN_TX_FAILED_${res.status}`);
    const data = (await res.json()) as { transaction?: string };
    if (!data.transaction) throw new Error('FIRESTORE_EMPTY_TRANSACTION_ID');
    return data.transaction;
  }

  async commitTransaction(
    bearerToken: string,
    transaction: string,
    writes: FirestoreRestWrite[]
  ): Promise<{ commitTime: string }> {
    const url = `${this.baseUrl}/documents:commit`;
    const res = await this.fetchFn(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${bearerToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ transaction, writes }),
    });
    if (res.status === 409 || res.status === 412) {
      throw new Error('FIRESTORE_TX_CONFLICT');
    }
    if (!res.ok) throw new Error(`FIRESTORE_COMMIT_TX_FAILED_${res.status}`);
    const data = (await res.json()) as { commitTime?: string };
    return { commitTime: data.commitTime ?? new Date().toISOString() };
  }

  async rollbackTransaction(bearerToken: string, transaction: string): Promise<void> {
    const url = `${this.baseUrl}/documents:rollback`;
    await this.fetchFn(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${bearerToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ transaction }),
    });
  }
}
