/**
 * Non-destructive client-side display thumbnail cache (separate auxiliary IndexedDB).
 *
 * Guarantees:
 * - NEVER modifies, compresses, overwrites, or deletes any original medical image in `drugImages`.
 * - Stores ONLY small display thumbnails (e.g., 240–360px WebP/JPEG) for fast card/list rendering,
 *   reducing decoded bitmap RAM by ~90–95% while keeping originals untouched for zoom/lightbox/studio.
 * - Lives in a separate cache DB (`pharmacology_thumb_cache_v1`) scoped by active user account
 *   so it never risks migrating or touching the user's primary IndexedDB (`DB_VERSION = 11`).
 * - Limits concurrency (max 2 simultaneous decodes) so scrolling/navigation never janks.
 * - Automatically skips already-tiny images (< 60KB) and animated/vector types (GIF/SVG).
 * - Safe LRU pruning keeps total cached thumbnails bounded.
 */

import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { getActiveStorageScope } from './storageScope';

const THUMB_DB_NAME = 'pharmacology_thumb_cache_v1';
const THUMB_DB_VERSION = 1;
const MIN_BYTES_FOR_THUMB = 60 * 1024; // 60 KB — already tiny images render directly
const MAX_MEM_THUMBS = 220;
const MAX_IDB_THUMBS = 1500;
const MAX_CONCURRENT_GENERATIONS = 2;

interface ThumbCacheEntry {
  cacheKey: string;
  scope: string;
  blob: Blob;
  size: number;
  lastUsed: number;
}

interface ThumbCacheDBSchema extends DBSchema {
  thumbs: {
    key: string;
    value: ThumbCacheEntry;
    indexes: {
      'by-lastUsed': number;
      'by-scope': string;
    };
  };
}

let thumbDbPromise: Promise<IDBPDatabase<ThumbCacheDBSchema> | null> | null = null;
const memThumbCache = new Map<string, Blob>();
const inFlightThumbs = new Map<string, Promise<Blob>>();
let activeGenerations = 0;
const generationQueue: Array<() => void> = [];
let writesSincePrune = 0;

function isIndexedDbAvailable(): boolean {
  return typeof indexedDB !== 'undefined';
}

function getThumbDB(): Promise<IDBPDatabase<ThumbCacheDBSchema> | null> {
  if (!isIndexedDbAvailable()) return Promise.resolve(null);
  if (!thumbDbPromise) {
    thumbDbPromise = openDB<ThumbCacheDBSchema>(THUMB_DB_NAME, THUMB_DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('thumbs')) {
          const store = db.createObjectStore('thumbs', { keyPath: 'cacheKey' });
          store.createIndex('by-lastUsed', 'lastUsed');
          store.createIndex('by-scope', 'scope');
        }
      },
    }).catch(() => null);
  }
  return thumbDbPromise;
}

function setMemThumb(cacheKey: string, blob: Blob): void {
  if (memThumbCache.has(cacheKey)) {
    memThumbCache.delete(cacheKey);
  }
  memThumbCache.set(cacheKey, blob);
  while (memThumbCache.size > MAX_MEM_THUMBS) {
    const oldestKey = memThumbCache.keys().next().value;
    if (oldestKey === undefined) break;
    memThumbCache.delete(oldestKey);
  }
}

function runWithConcurrencyLimit<T>(task: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const execute = () => {
      activeGenerations += 1;
      task()
        .then(resolve, reject)
        .finally(() => {
          activeGenerations = Math.max(0, activeGenerations - 1);
          const next = generationQueue.shift();
          if (next) next();
        });
    };

    if (activeGenerations < MAX_CONCURRENT_GENERATIONS) {
      execute();
    } else {
      generationQueue.push(execute);
    }
  });
}

function shouldBypassThumbnail(blob: Blob): boolean {
  if (!blob || typeof blob.size !== 'number') return true;
  if (blob.size < MIN_BYTES_FOR_THUMB) return true;
  const type = (blob.type || '').toLowerCase();
  if (type === 'image/svg+xml' || type === 'image/gif') return true;
  return false;
}

export function buildThumbnailCacheKey(
  imageId: string,
  originalBlob: Blob,
  maxDimension: number
): string {
  const scope = getActiveStorageScope() || 'local';
  return `${scope}|${imageId}|${originalBlob.size}|${originalBlob.type || 'bin'}|${maxDimension}`;
}

async function renderThumbnailBlob(originalBlob: Blob, maxDimension: number): Promise<Blob | null> {
  if (typeof document === 'undefined' || typeof createImageBitmap !== 'function') {
    return null;
  }

  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(originalBlob);
    const srcW = bitmap.width;
    const srcH = bitmap.height;
    if (!srcW || !srcH) return null;

    // Already smaller than or equal to target thumbnail box
    const maxSide = Math.max(srcW, srcH);
    if (maxSide <= maxDimension) {
      return null;
    }

    const scale = maxDimension / maxSide;
    const dstW = Math.max(1, Math.round(srcW * scale));
    const dstH = Math.max(1, Math.round(srcH * scale));

    // Prefer OffscreenCanvas when available for lower main-thread overhead
    if (typeof OffscreenCanvas !== 'undefined') {
      const off = new OffscreenCanvas(dstW, dstH);
      const ctx = off.getContext('2d');
      if (ctx) {
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(bitmap, 0, 0, dstW, dstH);
        const webpBlob = await off.convertToBlob({ type: 'image/webp', quality: 0.78 }).catch(() => null);
        if (webpBlob && webpBlob.size > 0 && webpBlob.size < originalBlob.size) {
          return webpBlob;
        }
        const jpegBlob = await off.convertToBlob({ type: 'image/jpeg', quality: 0.8 }).catch(() => null);
        if (jpegBlob && jpegBlob.size > 0 && jpegBlob.size < originalBlob.size) {
          return jpegBlob;
        }
      }
    }

    // Fallback to standard HTMLCanvasElement
    const canvas = document.createElement('canvas');
    canvas.width = dstW;
    canvas.height = dstH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, dstW, dstH);

    const encoded = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(
        (res) => resolve(res),
        'image/webp',
        0.78
      );
    });
    if (encoded && encoded.size > 0 && encoded.size < originalBlob.size) {
      return encoded;
    }
    const jpegFallback = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(
        (res) => resolve(res),
        'image/jpeg',
        0.8
      );
    });
    if (jpegFallback && jpegFallback.size > 0 && jpegFallback.size < originalBlob.size) {
      return jpegFallback;
    }
    return null;
  } catch {
    return null;
  } finally {
    if (bitmap) {
      try {
        bitmap.close();
      } catch {
        // ignore
      }
    }
  }
}

async function pruneOldThumbnailsIfNeeded(): Promise<void> {
  const db = await getThumbDB();
  if (!db) return;
  try {
    const count = await db.count('thumbs');
    if (count <= MAX_IDB_THUMBS) return;
    const excess = count - MAX_IDB_THUMBS;
    const tx = db.transaction('thumbs', 'readwrite');
    let cursor = await tx.objectStore('thumbs').index('by-lastUsed').openCursor();
    let deleted = 0;
    while (cursor && deleted < excess) {
      await cursor.delete();
      deleted += 1;
      cursor = await cursor.continue();
    }
    await tx.done;
  } catch {
    // Non-critical cache cleanup
  }
}

/**
 * Returns a cached lightweight thumbnail Blob for card/list display, generating it lazily
 * in the background on a throttled queue. Never mutates or deletes `originalBlob`.
 */
export function getOrCreateThumbnailBlob(
  imageId: string,
  originalBlob: Blob,
  maxDimension = 320
): Promise<Blob> {
  if (!imageId || shouldBypassThumbnail(originalBlob)) {
    return Promise.resolve(originalBlob);
  }

  const cacheKey = buildThumbnailCacheKey(imageId, originalBlob, maxDimension);
  const memHit = memThumbCache.get(cacheKey);
  if (memHit) {
    setMemThumb(cacheKey, memHit); // refresh LRU
    return Promise.resolve(memHit);
  }

  const existingPromise = inFlightThumbs.get(cacheKey);
  if (existingPromise) return existingPromise;

  const task = runWithConcurrencyLimit(async () => {
    const db = await getThumbDB();
    if (db) {
      try {
        const hit = await db.get('thumbs', cacheKey);
        if (hit?.blob && hit.blob.size > 0) {
          setMemThumb(cacheKey, hit.blob);
          // Touch LRU timestamp lazily without blocking return
          void db.put('thumbs', { ...hit, lastUsed: Date.now() }).catch(() => {});
          return hit.blob;
        }
      } catch {
        // Fallback to generating fresh thumbnail
      }
    }

    const generated = await renderThumbnailBlob(originalBlob, maxDimension);
    const result = generated || originalBlob;
    if (generated) {
      setMemThumb(cacheKey, generated);
      if (db) {
        const scope = getActiveStorageScope() || 'local';
        void db
          .put('thumbs', {
            cacheKey,
            scope,
            blob: generated,
            size: generated.size,
            lastUsed: Date.now(),
          })
          .then(() => {
            writesSincePrune += 1;
            if (writesSincePrune >= 50) {
              writesSincePrune = 0;
              void pruneOldThumbnailsIfNeeded();
            }
          })
          .catch(() => {});
      }
    }
    return result;
  }).finally(() => {
    inFlightThumbs.delete(cacheKey);
  });

  inFlightThumbs.set(cacheKey, task);
  return task;
}

export function clearMemoryThumbnailCache(): void {
  memThumbCache.clear();
}
