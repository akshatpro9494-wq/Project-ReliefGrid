import { FirestoreRestClient } from './firestoreRest';
import { extractBearerToken, verifyFirebaseIdToken } from './firebaseAuth';
import { applySecurityHeaders, checkRateLimit, errorResponse, jsonResponse } from './security';
import type { ReliefGridWorkerEnv } from './types';
import type { ApiHandlerDependencies } from './api';

const MAX_BYTES = 1_048_576;

// Accept JPEG scan data with the standard thumbnail-free JFIF header.
export function isMetadataFreeJpeg(bytes: Uint8Array): boolean {
  if (bytes.length < 16 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return false;
  let index = 2;
  let inScan = false;
  let sawScan = false;
  while (index < bytes.length) {
    if (inScan) index = bytes.indexOf(0xff, index);
    if (index < 0 || bytes[index] !== 0xff) return false;
    while (bytes[index] === 0xff) index++;
    const marker = bytes[index++];
    if (marker === 0xd9) return sawScan && index === bytes.length;
    if (inScan && (marker === 0 || (marker >= 0xd0 && marker <= 0xd7))) continue;
    inScan = false;
    if (index + 2 > bytes.length || marker === 0 || marker === 0xd8 || (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe) return false;
    const segment = (bytes[index] << 8) | bytes[index + 1];
    if (segment < 2 || index + segment > bytes.length) return false;
    if (marker === 0xe0 && (segment !== 16 || String.fromCharCode(...bytes.subarray(index + 2, index + 7)) !== 'JFIF\0'
      || bytes[index + 14] !== 0 || bytes[index + 15] !== 0)) return false;
    if (marker === 0xda) { inScan = true; sawScan = true; }
    index += segment;
  }
  return false;
}

async function readPhoto(request: Request): Promise<Uint8Array<ArrayBuffer> | null> {
  const declared = Number(request.headers.get('content-length') ?? 0);
  if (declared > MAX_BYTES || !request.body) return null;
  const reader = request.body.getReader();
  const bytes = new Uint8Array(MAX_BYTES);
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return bytes.subarray(0, size);
      if (size + value.byteLength > MAX_BYTES) {
        await reader.cancel();
        return null;
      }
      bytes.set(value, size);
      size += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
}

export async function handleRequestPhoto(request: Request, requestId: string, env: ReliefGridWorkerEnv, deps: ApiHandlerDependencies): Promise<Response> {
  const bad = (status: number, code: string, message: string) => errorResponse(request, env, status, code, message);
  const bucket = env.REQUEST_PHOTOS;
  if (!bucket || !env.FIREBASE_PROJECT_ID || !env.FIRESTORE_DATABASE_ID
    || (env.APP_ENV === 'production' && env.RELIEFGRID_FIREBASE_ENABLED !== 'true')) {
    return bad(503, 'PHOTO_STORAGE_UNAVAILABLE', 'Private photo storage is unavailable.');
  }
  if (!['GET', 'PUT', 'DELETE'].includes(request.method)) {
    return errorResponse(request, env, 405, 'METHOD_NOT_ALLOWED', 'Unsupported photo operation.', { Allow: 'GET, PUT, DELETE' });
  }
  const limited = await checkRateLimit({ request, bucket: 'request-photo', maxRequests: 20, windowMs: 60_000, binding: env.RATE_LIMITER });
  if (!limited.allowed) return bad(429, 'RATE_LIMIT_EXCEEDED', 'Too many photo requests. Try again later.');
  const token = extractBearerToken(request);
  if (!token) return bad(401, 'AUTH_REQUIRED', 'Sign in to access attachments.');
  const verified = await verifyFirebaseIdToken(token, {
    projectId: env.FIREBASE_PROJECT_ID, fetchFn: deps.fetchFn, jwksOverride: deps.jwksOverride, nowSec: deps.nowSec,
  });
  if (!verified.ok) return bad(verified.status, verified.code, verified.message);
  if (!verified.claims.emailVerified) return bad(403, 'PHOTO_ACCESS_DENIED', 'Photo access is unavailable.');
  const client = new FirestoreRestClient({ projectId: env.FIREBASE_PROJECT_ID, databaseId: env.FIRESTORE_DATABASE_ID, fetchFn: deps.fetchFn });
  const uid = verified.claims.uid;
  try {
    const [record, profile] = await Promise.all([
      client.getDocument('assistanceRequests', requestId, token), client.getDocument('users', uid, token),
    ]);
    if (record.data?.reporterUid !== uid || profile.data?.status !== 'active') return bad(404, 'PHOTO_NOT_FOUND', 'Photo not found.');
    const key = `assistanceRequests/${requestId}/primary.jpg`;
    if (request.method === 'DELETE') {
      await bucket.delete(key);
      return jsonResponse({ deleted: true }, request, env);
    }
    if (request.method === 'GET') {
      const object = await bucket.get(key);
      if (!object || object.customMetadata?.reporterUid !== uid) return bad(404, 'PHOTO_NOT_FOUND', 'Photo not found.');
      const headers = new Headers({ 'Content-Type': 'image/jpeg', 'Content-Disposition': 'inline; filename="attachment.jpg"' });
      applySecurityHeaders(headers, request, env);
      return new Response(await object.arrayBuffer(), { headers });
    }
    const [settings, approval] = await Promise.all([
      client.getDocument('operationalSettings', 'global', token), client.getDocument('releaseControls', 'operations', token),
    ]);
    if (settings.data?.citizenRequests !== true || settings.data.emergencySuspension !== false
      || approval.data?.institutionalApproval !== true || !['submitted', 'under_review'].includes(String(record.data.status))) {
      return bad(403, 'PHOTO_UPLOAD_CLOSED', 'Photo submissions are closed.');
    }
    if (request.headers.get('content-type') !== 'image/jpeg') return bad(415, 'PHOTO_TYPE_INVALID', 'Select a JPEG photo.');
    const bytes = await readPhoto(request);
    if (!bytes) return bad(413, 'PHOTO_TOO_LARGE', 'The compressed photo exceeds 1 MiB.');
    if (!isMetadataFreeJpeg(bytes)) return bad(400, 'PHOTO_INVALID', 'The photo could not be accepted.');
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (byte) => byte.toString(16).padStart(2, '0')).join('');
    const written = await bucket.put(key, bytes, {
      onlyIf: { etagDoesNotMatch: '*' }, httpMetadata: { contentType: 'image/jpeg' }, customMetadata: { reporterUid: uid, sha256: hash },
    });
    if (written) return jsonResponse({ stored: true }, request, env, { status: 201 });
    const previous = await bucket.head(key);
    if (previous?.customMetadata?.reporterUid === uid && previous.customMetadata.sha256 === hash) {
      return jsonResponse({ stored: true }, request, env);
    }
    return bad(409, 'PHOTO_EXISTS', 'Remove the existing photo before replacing it.');
  } catch (error) {
    if (error instanceof Error && error.message === 'FIRESTORE_GET_FAILED_403') return bad(404, 'PHOTO_NOT_FOUND', 'Photo not found.');
    return bad(503, 'PHOTO_REQUEST_FAILED', 'Photo storage did not complete the request.');
  }
}
