/**
 * Cloudflare Workers-compatible Firebase ID Token verification using Web Crypto API.
 * Strictly verifies RS256 cryptographic signature against Google's official JWKS endpoint,
 * honoring Cache-Control key rotation TTL and validating iss, aud, exp, iat, auth_time, and sub.
 *
 * ZERO unverified JWT decoding. ZERO firebase-admin / Node.js dependencies.
 */

export const FIREBASE_JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

const CLOCK_SKEW_SEC = 60;
const DEFAULT_JWKS_TTL_MS = 60 * 60 * 1000; // 1 hour fallback if Cache-Control absent

export interface VerifiedFirebaseToken {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  name: string | null;
  signInProvider: string | null;
  issuedAt: number;
  expiresAt: number;
  authTime: number | null;
  projectId: string;
  kid: string;
}

export interface FirebaseJwtVerifyOptions {
  projectId: string;
  nowSec?: number;
  fetchFn?: typeof fetch;
  /** Optional static JWKS override strictly for unit/Worker cryptographic tests. */
  jwksOverride?: { keys: JsonWebKeyWithKid[] };
  /** Optional OAuth2 access token to perform live account revocation/disabled lookup. */
  serviceAccountAccessToken?: string;
}

export interface JsonWebKeyWithKid extends JsonWebKey {
  kid?: string;
  alg?: string;
  use?: string;
}

export type TokenVerifyResult =
  | { ok: true; claims: VerifiedFirebaseToken; revocationChecked: boolean }
  | { ok: false; code: string; message: string; status: 401 | 403 | 503 };

interface CachedJwks {
  keys: Map<string, CryptoKey>;
  expiresAtMs: number;
}

let jwksCache: CachedJwks | null = null;

export function clearJwksCache(): void {
  jwksCache = null;
}

export function base64UrlToBytes(input: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]+$/.test(input)) {
    throw new Error('Invalid base64url characters');
  }
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (input.length % 4)) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function parseMaxAgeMs(cacheControl: string | null): number {
  if (!cacheControl) return DEFAULT_JWKS_TTL_MS;
  const match = /max-age=(\d+)/i.exec(cacheControl);
  if (!match) return DEFAULT_JWKS_TTL_MS;
  const sec = Number(match[1]);
  if (!Number.isFinite(sec) || sec <= 0) return 60_000;
  return Math.min(sec * 1000, 24 * 60 * 60 * 1000);
}

async function importJwksKeys(rawKeys: JsonWebKeyWithKid[]): Promise<Map<string, CryptoKey>> {
  const map = new Map<string, CryptoKey>();
  for (const jwk of rawKeys) {
    if (!jwk.kid || jwk.kty !== 'RSA') continue;
    try {
      const key = await crypto.subtle.importKey(
        'jwk',
        jwk,
        { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
        false,
        ['verify']
      );
      map.set(jwk.kid, key);
    } catch {
      // Skip malformed key entry without failing other valid rotated keys
    }
  }
  return map;
}

async function getSigningKey(
  kid: string,
  options: FirebaseJwtVerifyOptions,
  forceRefresh = false
): Promise<CryptoKey | null> {
  if (options.jwksOverride) {
    const map = await importJwksKeys(options.jwksOverride.keys);
    return map.get(kid) ?? null;
  }

  const nowMs = (options.nowSec ?? Math.floor(Date.now() / 1000)) * 1000;
  if (!forceRefresh && jwksCache && nowMs < jwksCache.expiresAtMs) {
    const hit = jwksCache.keys.get(kid);
    if (hit) return hit;
  }

  const fetchImpl = options.fetchFn ?? fetch;
  const res = await fetchImpl(FIREBASE_JWKS_URL, {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    throw new Error(`JWKS_FETCH_FAILED_${res.status}`);
  }
  const body = (await res.json()) as { keys?: JsonWebKeyWithKid[] };
  if (!Array.isArray(body?.keys)) {
    throw new Error('JWKS_INVALID_PAYLOAD');
  }
  const map = await importJwksKeys(body.keys);
  jwksCache = {
    keys: map,
    expiresAtMs: nowMs + parseMaxAgeMs(res.headers.get('cache-control')),
  };
  return map.get(kid) ?? null;
}

export function extractBearerToken(request: Request): string | null {
  const header = request.headers.get('authorization');
  if (!header) return null;
  const match = /^Bearer\s+([A-Za-z0-9._-]+)$/.exec(header.trim());
  return match ? match[1] : null;
}

async function checkAccountRevocation(params: {
  uid: string;
  authTime: number | null;
  issuedAt: number;
  projectId: string;
  accessToken: string;
  fetchFn: typeof fetch;
}): Promise<{ ok: true } | { ok: false; code: string; message: string; status: 401 | 403 }> {
  const url = `https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(params.projectId)}/accounts:lookup`;
  const res = await params.fetchFn(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ localId: [params.uid] }),
  });
  if (!res.ok) {
    return { ok: false, code: 'AUTH_REVOCATION_CHECK_FAILED', message: 'Unable to confirm account status.', status: 401 };
  }
  const data = (await res.json()) as {
    users?: Array<{ disabled?: boolean; validSince?: string }>;
  };
  const user = data.users?.[0];
  if (!user) {
    return { ok: false, code: 'AUTH_USER_NOT_FOUND', message: 'Account no longer exists.', status: 401 };
  }
  if (user.disabled) {
    return { ok: false, code: 'AUTH_USER_DISABLED', message: 'Account has been disabled.', status: 403 };
  }
  const validSinceSec = user.validSince ? Number(user.validSince) : 0;
  const tokenTime = params.authTime ?? params.issuedAt;
  if (Number.isFinite(validSinceSec) && validSinceSec > 0 && tokenTime < validSinceSec) {
    return { ok: false, code: 'AUTH_TOKEN_REVOKED', message: 'Session token has been revoked.', status: 401 };
  }
  return { ok: true };
}

export async function verifyFirebaseIdToken(
  token: string,
  options: FirebaseJwtVerifyOptions
): Promise<TokenVerifyResult> {
  if (!options.projectId || options.projectId === 'remixed-project-id') {
    return {
      ok: false,
      status: 503,
      code: 'AUTH_NOT_CONFIGURED',
      message: 'Firebase project identifier is not configured on this runtime.',
    };
  }

  const parts = token.split('.');
  if (parts.length !== 3 || parts.some((p) => p.length === 0)) {
    return { ok: false, status: 401, code: 'AUTH_MALFORMED_TOKEN', message: 'Malformed bearer token.' };
  }

  const [headerB64, payloadB64, sigB64] = parts;
  let header: { alg?: unknown; kid?: unknown; typ?: unknown };
  let payload: Record<string, unknown>;
  let signatureBytes: Uint8Array;

  try {
    const decoder = new TextDecoder('utf-8', { fatal: true });
    header = JSON.parse(decoder.decode(base64UrlToBytes(headerB64)));
    payload = JSON.parse(decoder.decode(base64UrlToBytes(payloadB64)));
    if (!header || typeof header !== 'object' || Array.isArray(header)
      || !payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return { ok: false, status: 401, code: 'AUTH_MALFORMED_TOKEN', message: 'Could not parse bearer token.' };
    }
    signatureBytes = base64UrlToBytes(sigB64);
  } catch {
    return { ok: false, status: 401, code: 'AUTH_MALFORMED_TOKEN', message: 'Could not parse bearer token.' };
  }

  // Strictly require RS256 (reject alg: none, HS256, etc.)
  if (header.alg !== 'RS256') {
    return { ok: false, status: 401, code: 'AUTH_UNSUPPORTED_ALG', message: 'Unsupported token signing algorithm.' };
  }
  if (typeof header.kid !== 'string' || header.kid.length === 0 || header.kid.length > 128) {
    return { ok: false, status: 401, code: 'AUTH_MISSING_KID', message: 'Token header missing key identifier.' };
  }

  // Validate issuer, audience, subject, and timestamps BEFORE returning claims
  const nowSec = options.nowSec ?? Math.floor(Date.now() / 1000);
  const expectedIss = `https://securetoken.google.com/${options.projectId}`;

  if (payload.aud !== options.projectId) {
    return { ok: false, status: 401, code: 'AUTH_INVALID_AUDIENCE', message: 'Token audience mismatch.' };
  }
  if (payload.iss !== expectedIss) {
    return { ok: false, status: 401, code: 'AUTH_INVALID_ISSUER', message: 'Token issuer mismatch.' };
  }
  if (typeof payload.sub !== 'string' || payload.sub.trim().length === 0 || payload.sub.length > 128) {
    return { ok: false, status: 401, code: 'AUTH_INVALID_SUBJECT', message: 'Token subject is invalid.' };
  }
  if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp) || payload.exp <= nowSec) {
    return { ok: false, status: 401, code: 'AUTH_TOKEN_EXPIRED', message: 'Authentication token has expired.' };
  }
  if (typeof payload.iat !== 'number' || !Number.isFinite(payload.iat) || payload.iat > nowSec + CLOCK_SKEW_SEC) {
    return { ok: false, status: 401, code: 'AUTH_INVALID_IAT', message: 'Token issued-at claim is invalid.' };
  }
  const authTime = typeof payload.auth_time === 'number' && Number.isFinite(payload.auth_time) ? payload.auth_time : null;
  if (authTime === null || authTime < 0 || authTime > nowSec + CLOCK_SKEW_SEC || authTime > payload.iat) {
    return { ok: false, status: 401, code: 'AUTH_INVALID_AUTH_TIME', message: 'Token auth_time claim is invalid.' };
  }

  // Fetch signing key (with single forced refresh on cache miss for seamless Google key rotation)
  let signingKey: CryptoKey | null = null;
  try {
    signingKey = await getSigningKey(header.kid, options, false);
    if (!signingKey && !options.jwksOverride) {
      signingKey = await getSigningKey(header.kid, options, true);
    }
  } catch {
    return {
      ok: false,
      status: 503,
      code: 'AUTH_KEYS_UNAVAILABLE',
      message: 'Unable to retrieve Firebase token signing keys.',
    };
  }

  if (!signingKey) {
    return { ok: false, status: 401, code: 'AUTH_UNKNOWN_KEY', message: 'Token signed with unrecognized key.' };
  }

  const signedInput = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
  const sigBuffer = signatureBytes.buffer.slice(
    signatureBytes.byteOffset,
    signatureBytes.byteOffset + signatureBytes.byteLength
  ) as ArrayBuffer;
  const isValid = await crypto.subtle.verify(
    { name: 'RSASSA-PKCS1-v1_5' },
    signingKey,
    sigBuffer,
    signedInput
  );

  if (!isValid) {
    return { ok: false, status: 401, code: 'AUTH_INVALID_SIGNATURE', message: 'Token signature verification failed.' };
  }

  let revocationChecked = false;
  if (options.serviceAccountAccessToken) {
    const revCheck = await checkAccountRevocation({
      uid: payload.sub,
      authTime,
      issuedAt: payload.iat,
      projectId: options.projectId,
      accessToken: options.serviceAccountAccessToken,
      fetchFn: options.fetchFn ?? fetch,
    });
    if (!revCheck.ok) {
      return revCheck;
    }
    revocationChecked = true;
  }

  const firebaseMeta =
    payload.firebase && typeof payload.firebase === 'object'
      ? (payload.firebase as { sign_in_provider?: unknown })
      : undefined;

  return {
    ok: true,
    revocationChecked,
    claims: {
      uid: payload.sub,
      email: typeof payload.email === 'string' ? payload.email : null,
      emailVerified: payload.email_verified === true,
      name: typeof payload.name === 'string' ? payload.name : null,
      signInProvider:
        typeof firebaseMeta?.sign_in_provider === 'string' ? firebaseMeta.sign_in_provider : null,
      issuedAt: payload.iat,
      expiresAt: payload.exp,
      authTime,
      projectId: options.projectId,
      kid: header.kid,
    },
  };
}
