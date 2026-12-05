import { stripHtmlTags } from '../domain/schemas';
import type { CloudflareRateLimiterBinding, ReliefGridWorkerEnv } from './types';

export function makeRequestId(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  let hex = '';
  for (const b of bytes) {
    hex += b.toString(16).padStart(2, '0');
  }
  return `req_${hex}`;
}

export function getClientIp(request: Request): string {
  const cfIp = request.headers.get('cf-connecting-ip')?.trim();
  if (cfIp) return cfIp;
  const xff = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  if (xff) return xff;
  return 'local';
}

export function parseAllowedOrigins(env: ReliefGridWorkerEnv): string[] {
  const raw = env.ALLOWED_ORIGINS ?? '';
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && (s.startsWith('https://') || s.startsWith('http://localhost')));
}

export function applySecurityHeaders(
  headers: Headers,
  request: Request,
  env: ReliefGridWorkerEnv,
  options: { cacheControl?: string; allowMethods?: string } = {}
): void {
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('Permissions-Policy', 'camera=(self), geolocation=(self), microphone=()');
  headers.set('Cache-Control', options.cacheControl ?? 'no-store, private');
  headers.set('Vary', 'Origin, Authorization');

  const origin = request.headers.get('origin');
  if (origin) {
    let reqOrigin = '';
    try {
      reqOrigin = new URL(request.url).origin;
    } catch {
      reqOrigin = '';
    }
    const allowed = parseAllowedOrigins(env);
    if (origin === reqOrigin || allowed.includes(origin)) {
      headers.set('Access-Control-Allow-Origin', origin);
      headers.set('Access-Control-Allow-Credentials', 'false');
      headers.set(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, X-Idempotency-Key, X-Requested-With'
      );
      headers.set('Access-Control-Allow-Methods', options.allowMethods ?? 'GET, POST, OPTIONS');
      headers.set('Access-Control-Max-Age', '600');
    }
  }
}

export function jsonResponse(
  body: unknown,
  request: Request,
  env: ReliefGridWorkerEnv,
  init: { status?: number; cacheControl?: string; extraHeaders?: Record<string, string> } = {}
): Response {
  const headers = new Headers({ 'Content-Type': 'application/json; charset=utf-8' });
  applySecurityHeaders(headers, request, env, { cacheControl: init.cacheControl });
  if (init.extraHeaders) {
    for (const [k, v] of Object.entries(init.extraHeaders)) {
      headers.set(k, v);
    }
  }
  return new Response(JSON.stringify(body), {
    status: init.status ?? 200,
    headers,
  });
}

export function errorResponse(
  request: Request,
  env: ReliefGridWorkerEnv,
  status: number,
  code: string,
  message: string,
  extraHeaders?: Record<string, string>
): Response {
  return jsonResponse(
    {
      error: {
        code,
        message,
        requestId: makeRequestId(),
      },
    },
    request,
    env,
    { status, cacheControl: 'no-store, private', extraHeaders }
  );
}

/**
 * Constant-time string comparison using Web Crypto SHA-256 digests so lengths
 * and byte positions do not leak via early exit.
 */
export async function timingSafeEqual(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [da, db] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(a)),
    crypto.subtle.digest('SHA-256', enc.encode(b)),
  ]);
  const ba = new Uint8Array(da);
  const bb = new Uint8Array(db);
  let diff = 0;
  for (let i = 0; i < ba.length; i++) {
    diff |= ba[i] ^ bb[i];
  }
  return diff === 0 && a.length === b.length;
}

export function redactPii(text: string): string {
  return stripHtmlTags(text)
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[REDACTED_EMAIL]')
    .replace(/\b(?:\+?91[\s-]?)?[6-9]\d{9}\b/g, '[REDACTED_PHONE]')
    .replace(/\b[2-9]\d{3}[\s-]?\d{4}[\s-]?\d{4}\b/g, '[REDACTED_ID]');
}

/**
 * Enforce strict byte budget BEFORE JSON parsing to avoid memory exhaustion
 * inside 128 MB Cloudflare Worker isolates.
 */
export async function readJsonBodyBounded(
  request: Request,
  maxBytes: number
): Promise<{ ok: true; data: unknown } | { ok: false; status: number; code: string; message: string }> {
  const declaredLen = request.headers.get('content-length');
  if (declaredLen !== null) {
    const parsedLen = Number(declaredLen);
    if (Number.isFinite(parsedLen) && parsedLen > maxBytes) {
      return {
        ok: false,
        status: 413,
        code: 'PAYLOAD_TOO_LARGE',
        message: `Request payload exceeds the ${Math.round(maxBytes / 1024)} KiB limit.`,
      };
    }
  }

  let rawBytes: ArrayBuffer;
  try {
    rawBytes = await request.arrayBuffer();
  } catch {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_BODY',
      message: 'Could not read request body.',
    };
  }

  if (rawBytes.byteLength > maxBytes) {
    return {
      ok: false,
      status: 413,
      code: 'PAYLOAD_TOO_LARGE',
      message: `Request payload exceeds the ${Math.round(maxBytes / 1024)} KiB limit.`,
    };
  }

  if (rawBytes.byteLength === 0) {
    return { ok: true, data: {} };
  }

  const text = new TextDecoder('utf-8', { fatal: false }).decode(rawBytes);
  try {
    return { ok: true, data: JSON.parse(text) };
  } catch {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_JSON',
      message: 'Request body must be valid JSON.',
    };
  }
}

/**
 * Hybrid Rate Limiter:
 * 1. If a Cloudflare distributed Rate Limiting binding (`env.RATE_LIMITER`) is attached,
 *    enforce it first across edge locations.
 * 2. Always apply a bounded isolate-local sliding window as a secondary burst guard.
 * Note: Isolate-local buckets reset when Cloudflare recycles an isolate and are not shared
 * globally; production deployments should also enable Cloudflare edge Rate Limiting rules.
 */
const isolateBuckets = new Map<string, number[]>();
const MAX_TRACKED_KEYS = 2000;

export function clearIsolateRateLimits(): void {
  isolateBuckets.clear();
}

export async function checkRateLimit(params: {
  request: Request;
  bucket: string;
  maxRequests: number;
  windowMs: number;
  binding?: CloudflareRateLimiterBinding;
  nowMs?: number;
}): Promise<{ allowed: true } | { allowed: false; retryAfterSec: number; scope: 'edge_binding' | 'isolate_local' }> {
  const ip = getClientIp(params.request);
  const key = `${params.bucket}:${ip}`;

  if (params.binding) {
    try {
      const outcome = await params.binding.limit({ key });
      if (!outcome.success) {
        return { allowed: false, retryAfterSec: Math.max(1, Math.ceil(params.windowMs / 1000)), scope: 'edge_binding' };
      }
    } catch {
      // Fail open to isolate-local limiter if edge binding throws transiently
    }
  }

  const now = params.nowMs ?? Date.now();
  const prev = isolateBuckets.get(key) ?? [];
  const hits = prev.filter((ts) => now - ts < params.windowMs);

  if (hits.length >= params.maxRequests) {
    const retryAfterSec = Math.max(1, Math.ceil((params.windowMs - (now - hits[0])) / 1000));
    isolateBuckets.set(key, hits);
    return { allowed: false, retryAfterSec, scope: 'isolate_local' };
  }

  hits.push(now);
  if (isolateBuckets.size >= MAX_TRACKED_KEYS && !isolateBuckets.has(key)) {
    const oldestKey = isolateBuckets.keys().next().value;
    if (oldestKey) isolateBuckets.delete(oldestKey);
  }
  isolateBuckets.set(key, hits);
  return { allowed: true };
}
