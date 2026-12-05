import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { computeBackoffMs, MAX_SYNC_RETRIES } from '../domain/qr';
import type { OfflineOutboxItem, SyncState } from '../domain/types';

interface ReliefGridDbSchema extends DBSchema {
  drafts: {
    key: string;
    value: {
      draftId: string;
      ownerUid: string;
      data: Record<string, unknown>;
      updatedAt: string;
    };
  };
  outbox: {
    key: string;
    value: OfflineOutboxItem;
    indexes: { 'by-owner': string; 'by-state': SyncState };
  };
  mediaBlobs: {
    key: string;
    value: {
      blobId: string;
      ownerUid: string;
      fileName: string;
      mimeType: string;
      sizeBytes: number;
      exifStripped: true;
      blob: Blob;
      createdAt: string;
    };
  };
  cachedPublicData: {
    key: string;
    value: {
      cacheKey: string;
      data: unknown;
      syncedAt: string;
    };
  };
}

const DB_NAME = 'reliefgrid_offline_v1';
const DB_VERSION = 1;

let dbPromise: Promise<IDBPDatabase<ReliefGridDbSchema>> | null = null;

function getDb(): Promise<IDBPDatabase<ReliefGridDbSchema>> {
  if (!dbPromise) {
    dbPromise = openDB<ReliefGridDbSchema>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('drafts')) {
          db.createObjectStore('drafts', { keyPath: 'draftId' });
        }
        if (!db.objectStoreNames.contains('outbox')) {
          const store = db.createObjectStore('outbox', { keyPath: 'opId' });
          store.createIndex('by-owner', 'ownerUid');
          store.createIndex('by-state', 'syncState');
        }
        if (!db.objectStoreNames.contains('mediaBlobs')) {
          db.createObjectStore('mediaBlobs', { keyPath: 'blobId' });
        }
        if (!db.objectStoreNames.contains('cachedPublicData')) {
          db.createObjectStore('cachedPublicData', { keyPath: 'cacheKey' });
        }
      },
    });
  }
  return dbPromise;
}

export async function loadDraft<T extends Record<string, unknown>>(draftId: string, ownerUid: string): Promise<T | null> {
  try {
    const db = await getDb();
    const item = await db.get('drafts', draftId);
    return item?.ownerUid === ownerUid ? (item.data as T) : null;
  } catch {
    return null;
  }
}

export async function saveDraft(draftId: string, ownerUid: string, data: Record<string, unknown>): Promise<void> {
  try {
    const db = await getDb();
    await db.put('drafts', { draftId, ownerUid, data, updatedAt: new Date().toISOString() });
  } catch {
    // Ignore quota errors in restricted browsing contexts
  }
}

export async function clearDraft(draftId: string): Promise<void> {
  try {
    const db = await getDb();
    await db.delete('drafts', draftId);
  } catch {
    // Ignore
  }
}

export async function listOutboxItems(ownerUid?: string): Promise<OfflineOutboxItem[]> {
  try {
    const db = await getDb();
    const all = ownerUid
      ? await db.getAllFromIndex('outbox', 'by-owner', ownerUid)
      : await db.getAll('outbox');
    return all.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch {
    return [];
  }
}

export async function upsertOutboxItem(item: OfflineOutboxItem): Promise<void> {
  const db = await getDb();
  await db.put('outbox', item);
}

export async function deleteOutboxItem(opId: string): Promise<void> {
  try {
    const db = await getDb();
    await db.delete('outbox', opId);
  } catch {
    // Ignore
  }
}

export function scheduleNextRetry(item: OfflineOutboxItem, errorMessage: string): OfflineOutboxItem {
  const nextCount = item.retryCount + 1;
  const nowIso = new Date().toISOString();
  if (nextCount >= MAX_SYNC_RETRIES) {
    return {
      ...item,
      retryCount: nextCount,
      syncState: 'requires_manual_intervention',
      nextRetryAt: null,
      lastError: errorMessage,
      updatedAt: nowIso,
    };
  }
  const delay = computeBackoffMs(nextCount, Math.random());
  return {
    ...item,
    retryCount: nextCount,
    syncState: 'pending_sync',
    nextRetryAt: Date.now() + delay,
    lastError: errorMessage,
    updatedAt: nowIso,
  };
}

export async function cachePublicSnapshot(cacheKey: string, data: unknown): Promise<void> {
  try {
    const db = await getDb();
    await db.put('cachedPublicData', { cacheKey, data, syncedAt: new Date().toISOString() });
  } catch {
    // Ignore
  }
}

export async function readPublicSnapshot<T>(cacheKey: string): Promise<{ data: T; syncedAt: string } | null> {
  try {
    const db = await getDb();
    const row = await db.get('cachedPublicData', cacheKey);
    return row ? { data: row.data as T, syncedAt: row.syncedAt } : null;
  } catch {
    return null;
  }
}

/**
 * OFF-001 Security rule: Wipes user-owned private drafts, outbox entries, and media blobs
 * on sign-out, and requests Service Worker purge of runtime API caches.
 */
export async function purgePrivateOfflineData(ownerUid: string): Promise<void> {
  try {
    const db = await getDb();
    const drafts = await db.getAll('drafts');
    for (const d of drafts) {
      if (d.ownerUid === ownerUid) await db.delete('drafts', d.draftId);
    }
    const items = await db.getAllFromIndex('outbox', 'by-owner', ownerUid);
    for (const it of items) {
      await db.delete('outbox', it.opId);
    }
    const blobs = await db.getAll('mediaBlobs');
    for (const b of blobs) {
      if (b.ownerUid === ownerUid) await db.delete('mediaBlobs', b.blobId);
    }
  } catch {
    // Ignore
  }
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    navigator.serviceWorker.controller?.postMessage({ type: 'PURGE_PRIVATE_CACHES' });
  }
}

export interface StrippedImageResult {
  blobId: string;
  fileName: string;
  mimeType: string;
  originalBytes: number;
  compressedBytes: number;
  width: number;
  height: number;
  previewUrl: string;
  exifStripped: true;
}

export async function readPrivateMedia(blobId: string, ownerUid: string): Promise<Blob | null> {
  const record = await (await getDb()).get('mediaBlobs', blobId);
  return record?.ownerUid === ownerUid ? record.blob : null;
}

export async function deletePrivateMedia(blobId: string, ownerUid: string): Promise<void> {
  const db = await getDb();
  const record = await db.get('mediaBlobs', blobId);
  if (record?.ownerUid === ownerUid) await db.delete('mediaBlobs', blobId);
}

/**
 * Strips ALL EXIF metadata (including embedded GPS coordinates & camera fingerprints)
 * by re-encoding the image through an offscreen HTMLCanvasElement (max 1280px, JPEG/WebP).
 */
export async function stripExifAndCompressImage(
  file: File,
  ownerUid: string,
  maxDimension = 1280,
  quality = 0.8
): Promise<StrippedImageResult> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode selected image.'));
      el.src = objectUrl;
    });

    const scale = Math.min(1, maxDimension / Math.max(img.width, img.height));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas context unavailable for EXIF stripping.');
    ctx.drawImage(img, 0, 0, width, height);

    const mimeType = 'image/jpeg';
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Image compression failed.'))),
        mimeType,
        quality
      );
    });

    const blobId = `img_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const cleanName = `${file.name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40)}_clean.jpg`;

    try {
      const db = await getDb();
      await db.put('mediaBlobs', {
        blobId,
        ownerUid,
        fileName: cleanName,
        mimeType,
        sizeBytes: blob.size,
        exifStripped: true,
        blob,
        createdAt: new Date().toISOString(),
      });
    } catch {
      // Proceed with preview even if IDB quota restricted
    }

    return {
      blobId,
      fileName: cleanName,
      mimeType,
      originalBytes: file.size,
      compressedBytes: blob.size,
      width,
      height,
      previewUrl: URL.createObjectURL(blob),
      exifStripped: true,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
