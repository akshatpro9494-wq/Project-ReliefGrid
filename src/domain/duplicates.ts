import type { AssistanceRequest, DuplicateReview } from './types';

const GEOHASH_BASE32 = '0123456789bcdefghjkmnpqrstuvwxyz';

export function geohashEncode(lat: number, lng: number, precision = 6): string {
  let idx = 0;
  let bit = 0;
  let evenBit = true;
  let geohash = '';
  let latMin = -90;
  let latMax = 90;
  let lngMin = -180;
  let lngMax = 180;

  while (geohash.length < precision) {
    if (evenBit) {
      const mid = (lngMin + lngMax) / 2;
      if (lng >= mid) {
        idx = idx * 2 + 1;
        lngMin = mid;
      } else {
        idx = idx * 2;
        lngMax = mid;
      }
    } else {
      const mid = (latMin + latMax) / 2;
      if (lat >= mid) {
        idx = idx * 2 + 1;
        latMin = mid;
      } else {
        idx = idx * 2;
        latMax = mid;
      }
    }
    evenBit = !evenBit;
    if (++bit === 5) {
      geohash += GEOHASH_BASE32.charAt(idx);
      bit = 0;
      idx = 0;
    }
  }
  return geohash;
}

/**
 * Coarsens coordinates (~1 km grid) for sensitive survivor privacy masking.
 */
export function coarsenCoordinates(lat: number, lng: number): { lat: number; lng: number } {
  return {
    lat: Math.round(lat * 100) / 100,
    lng: Math.round(lng * 100) / 100,
  };
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 100) / 100;
}

function tokenize(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .split(/\s+/)
      .filter((t) => t.length >= 2)
  );
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 0;
  let intersection = 0;
  for (const item of a) {
    if (b.has(item)) intersection++;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export interface DuplicatePairScore {
  similarityScore: number;
  matchSignals: string[];
  flagged: boolean;
}

export const DUPLICATE_THRESHOLD = 0.65;
const BLOCKING_WINDOW_HOURS = 48;

/**
 * ALG-006: Deterministic Duplicate Assistance Request Similarity Scoring.
 * S = 0.30*geoProx + 0.25*timeProx + 0.20*qtyMatch + 0.25*textSim.
 * Never auto-deletes or auto-rejects; flags suggestions for coordinator human review.
 */
export function scoreDuplicatePair(
  a: Pick<
    AssistanceRequest,
    'incidentId' | 'category' | 'localityText' | 'description' | 'requestedQty' | 'approxGeo' | 'createdAt'
  >,
  b: Pick<
    AssistanceRequest,
    'incidentId' | 'category' | 'localityText' | 'description' | 'requestedQty' | 'approxGeo' | 'createdAt'
  >
): DuplicatePairScore {
  if (a.incidentId !== b.incidentId || a.category !== b.category) {
    return { similarityScore: 0, matchSignals: [], flagged: false };
  }

  const signals: string[] = ['same_incident', 'same_category'];

  // Time proximity within +/- 48h
  const tA = Date.parse(a.createdAt);
  const tB = Date.parse(b.createdAt);
  const diffHours = Number.isFinite(tA) && Number.isFinite(tB) ? Math.abs(tA - tB) / 3600000 : 999;
  if (diffHours > BLOCKING_WINDOW_HOURS) {
    return { similarityScore: 0, matchSignals: [], flagged: false };
  }
  const timeProx = Math.max(0, 1 - diffHours / BLOCKING_WINDOW_HOURS);
  if (diffHours <= 6) signals.push('within_6h');
  else if (diffHours <= 24) signals.push('within_24h');

  // Geo proximity (geohash prefix / haversine or locality text fallback)
  let geoProx = 0;
  if (a.approxGeo && b.approxGeo) {
    if (a.approxGeo.geohash.slice(0, 6) === b.approxGeo.geohash.slice(0, 6)) {
      geoProx = 1.0;
      signals.push('same_geohash_6');
    } else {
      const dist = haversineKm(a.approxGeo.lat, a.approxGeo.lng, b.approxGeo.lat, b.approxGeo.lng);
      geoProx = Math.max(0, 1 - dist / 3.0);
      if (dist <= 1.2) signals.push('within_1.2km');
    }
  } else {
    const locSim = jaccardSimilarity(tokenize(a.localityText), tokenize(b.localityText));
    geoProx = locSim;
    if (locSim >= 0.5) signals.push('similar_locality');
  }

  // Quantity proximity
  const maxQ = Math.max(1, a.requestedQty, b.requestedQty);
  const minQ = Math.max(0, Math.min(a.requestedQty, b.requestedQty));
  const qtyMatch = minQ / maxQ;
  if (qtyMatch >= 0.85) signals.push('similar_quantity');

  // Text similarity across locality + description
  const textSim = jaccardSimilarity(
    tokenize(`${a.localityText} ${a.description}`),
    tokenize(`${b.localityText} ${b.description}`)
  );
  if (textSim >= 0.45) signals.push('overlapping_text');

  const rawScore = 0.3 * geoProx + 0.25 * timeProx + 0.2 * qtyMatch + 0.25 * textSim;
  const similarityScore = Math.round(rawScore * 1000) / 1000;

  return {
    similarityScore,
    matchSignals: signals,
    flagged: similarityScore >= DUPLICATE_THRESHOLD,
  };
}

export function detectDuplicateCandidates(
  candidate: AssistanceRequest,
  existingRequests: AssistanceRequest[],
  nowIso = new Date().toISOString()
): DuplicateReview[] {
  const reviews: DuplicateReview[] = [];
  for (const prev of existingRequests) {
    if (prev.requestId === candidate.requestId) continue;
    if (prev.status === 'withdrawn' || prev.status === 'rejected') continue;
    const result = scoreDuplicatePair(prev, candidate);
    if (result.flagged) {
      reviews.push({
        reviewId: `dup_${prev.requestId}_${candidate.requestId}`.slice(0, 120),
        incidentId: candidate.incidentId,
        primaryRequestId: prev.requestId,
        candidateRequestId: candidate.requestId,
        similarityScore: result.similarityScore,
        matchSignals: result.matchSignals,
        decision: 'pending',
        createdAt: nowIso,
      });
    }
  }
  return reviews.sort((x, y) => y.similarityScore - x.similarityScore);
}
