const BASE32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const QR_TOKEN_REGEX = /^rgc_[0-9A-Za-z]{8,48}$/;

/**
 * Generates an opaque, PII-free consignment QR identifier (rgc_<ULID-like>).
 * Contains ZERO names, phone numbers, coordinates, or resource descriptions.
 */
export function generateOpaqueQrToken(nowMs = Date.now(), randomBytes?: Uint8Array): string {
  let timeChars = '';
  let t = Math.max(0, Math.floor(nowMs));
  for (let i = 0; i < 10; i++) {
    timeChars = BASE32[t % 32] + timeChars;
    t = Math.floor(t / 32);
  }
  let randChars = '';
  for (let i = 0; i < 14; i++) {
    const val = randomBytes
      ? randomBytes[i % randomBytes.length]
      : Math.floor(Math.random() * 256);
    randChars += BASE32[val % 32];
  }
  return `rgc_${timeChars}${randChars}`;
}

export function isValidOpaqueQrToken(token: string): boolean {
  const trimmed = token.trim();
  if (!QR_TOKEN_REGEX.test(trimmed)) return false;
  // Double guard against accidental embedded emails/phones/json
  if (trimmed.includes('@') || trimmed.includes('{') || trimmed.includes(' ')) return false;
  return true;
}

export function generateOpaqueTrackingToken(nowMs = Date.now()): string {
  let code = '';
  let t = Math.floor(nowMs / 1000);
  for (let i = 0; i < 6; i++) {
    code = BASE32[t % 32] + code;
    t = Math.floor(t / 32);
  }
  for (let i = 0; i < 6; i++) {
    code += BASE32[Math.floor(Math.random() * 32)];
  }
  return `RGT-${code.slice(0, 6)}-${code.slice(6)}`;
}

/**
 * Deterministic lightweight SHA-like hex digest for pure environments (client & Node).
 * Production browser/server can additionally use WebCrypto SHA-256 via hashTokenSha256.
 */
export function deterministicTokenHash(token: string): string {
  let h1 = 0xdeadbeef ^ token.length;
  let h2 = 0x41c6ce57 ^ token.length;
  for (let i = 0; i < token.length; i++) {
    const ch = token.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const partA = (h1 >>> 0).toString(16).padStart(8, '0');
  const partB = (h2 >>> 0).toString(16).padStart(8, '0');
  return `h_${partA}${partB}${partA.split('').reverse().join('')}`;
}

export const MAX_SYNC_RETRIES = 8;
export const MAX_BACKOFF_MS = 5 * 60 * 1000; // 5 minutes

/**
 * OFF-002 Exponential backoff: 2^n * 1000ms + jitter, capped at 5 minutes.
 */
export function computeBackoffMs(retryCount: number, jitterFactor = 0.25): number {
  const safeRetry = Math.max(0, Math.floor(retryCount));
  const base = Math.min(MAX_BACKOFF_MS, Math.pow(2, safeRetry) * 1000);
  const clampedJitter = Math.max(0, Math.min(1, jitterFactor));
  const jitter = Math.round(base * 0.2 * clampedJitter);
  return Math.min(MAX_BACKOFF_MS, base + jitter);
}
