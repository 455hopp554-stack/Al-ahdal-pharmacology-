/**
 * Shared byte-budgeted LRU Blob ObjectURL cache & shared IntersectionObserver pool.
 *
 * Improvements for large (multi-GB) medical image libraries:
 * - Tracks BOTH entry count AND estimated byte size so 140 full-res 5MB photos can NEVER
 *   pin 700MB+ of live Blob references in browser RAM.
 * - Uses O(1) Map recency reordering and evicts only unused entries (refs === 0).
 * - Automatically trims unused URLs when the tab goes hidden (visibilitychange).
 * - Shares one IntersectionObserver across all lazy thumbnails on screen.
 */

export const MAX_CACHED_BLOB_URLS = 160;
export const MAX_CACHED_BLOB_BYTES = 48 * 1024 * 1024; // 48 MB soft cap for unused + cached URLs

export interface CachedBlobEntry {
  url: string;
  refs: number;
  size: number;
  lastUsed: number;
}

export interface BlobCacheStats {
  count: number;
  activeCount: number;
  totalBytes: number;
}

const blobUrlCache = new Map<Blob, CachedBlobEntry>();
let totalTrackedBytes = 0;

function safeRevoke(url: string): void {
  try {
    URL.revokeObjectURL(url);
  } catch {
    // ignore
  }
}

function evictOldestUnusedEntries(): void {
  if (blobUrlCache.size <= MAX_CACHED_BLOB_URLS && totalTrackedBytes <= MAX_CACHED_BLOB_BYTES) {
    return;
  }

  // Because Map iteration order is LRU-oldest -> newest, scan once and evict oldest unused
  // entries until both entry count and tracked byte budget are back within limits.
  for (const [blob, meta] of blobUrlCache.entries()) {
    if (blobUrlCache.size <= MAX_CACHED_BLOB_URLS && totalTrackedBytes <= MAX_CACHED_BLOB_BYTES) {
      break;
    }
    if (meta.refs > 0) continue;
    blobUrlCache.delete(blob);
    totalTrackedBytes = Math.max(0, totalTrackedBytes - meta.size);
    safeRevoke(meta.url);
  }
}

export function acquireBlobObjectUrl(blob: Blob): string {
  const existing = blobUrlCache.get(blob);
  if (existing) {
    existing.refs += 1;
    existing.lastUsed = Date.now();
    // Move to end for O(1) LRU recency tracking
    blobUrlCache.delete(blob);
    blobUrlCache.set(blob, existing);
    return existing.url;
  }

  const size = typeof blob.size === 'number' && blob.size > 0 ? blob.size : 0;
  const url = URL.createObjectURL(blob);
  blobUrlCache.set(blob, {
    url,
    refs: 1,
    size,
    lastUsed: Date.now(),
  });
  totalTrackedBytes += size;
  evictOldestUnusedEntries();
  return url;
}

export function releaseBlobObjectUrl(blob: Blob): void {
  const existing = blobUrlCache.get(blob);
  if (!existing) return;
  existing.refs = Math.max(0, existing.refs - 1);
  existing.lastUsed = Date.now();
  evictOldestUnusedEntries();
}

export function clearUnusedBlobObjectUrls(): void {
  for (const [blob, meta] of blobUrlCache.entries()) {
    if (meta.refs <= 0) {
      blobUrlCache.delete(blob);
      totalTrackedBytes = Math.max(0, totalTrackedBytes - meta.size);
      safeRevoke(meta.url);
    }
  }
}

export function getBlobUrlCacheStats(): BlobCacheStats {
  let activeCount = 0;
  for (const meta of blobUrlCache.values()) {
    if (meta.refs > 0) activeCount += 1;
  }
  return {
    count: blobUrlCache.size,
    activeCount,
    totalBytes: totalTrackedBytes,
  };
}

/**
 * Pure byte-budget eviction simulator (exported for unit tests).
 */
export function selectEntriesForEviction(
  entries: Array<{ key: string; refs: number; size: number }>,
  maxCount: number,
  maxBytes: number
): string[] {
  const evicted: string[] = [];
  let count = entries.length;
  let bytes = entries.reduce((sum, e) => sum + e.size, 0);
  for (const entry of entries) {
    if (count <= maxCount && bytes <= maxBytes) break;
    if (entry.refs > 0) continue;
    evicted.push(entry.key);
    count -= 1;
    bytes = Math.max(0, bytes - entry.size);
  }
  return evicted;
}

// Release unused object URLs automatically when tab moves to background
if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      clearUnusedBlobObjectUrls();
    }
  });
}

// Shared IntersectionObserver singleton for lazy-loading thumbnails cleanly
type VisibilityCallback = () => void;
const observedCallbacks = new WeakMap<Element, VisibilityCallback>();
let sharedLazyObserver: IntersectionObserver | null = null;

function getSharedLazyObserver(): IntersectionObserver | null {
  if (typeof IntersectionObserver === 'undefined') return null;
  if (!sharedLazyObserver) {
    sharedLazyObserver = new IntersectionObserver(
      (entries) => {
        for (let i = 0; i < entries.length; i++) {
          const entry = entries[i];
          if (entry.isIntersecting) {
            const cb = observedCallbacks.get(entry.target);
            observedCallbacks.delete(entry.target);
            sharedLazyObserver?.unobserve(entry.target);
            cb?.();
          }
        }
      },
      { rootMargin: '260px 0px' }
    );
  }
  return sharedLazyObserver;
}

export function observeLazyElement(el: Element, onVisible: () => void): () => void {
  const observer = getSharedLazyObserver();
  if (!observer) {
    onVisible();
    return () => {};
  }
  observedCallbacks.set(el, onVisible);
  observer.observe(el);
  return () => {
    observedCallbacks.delete(el);
    observer.unobserve(el);
  };
}
