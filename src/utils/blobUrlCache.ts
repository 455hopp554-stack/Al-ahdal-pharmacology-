/**
 * Shared LRU Blob ObjectURL cache & shared IntersectionObserver pool.
 * Prevents creating 100s of redundant IntersectionObservers and avoids
 * revoking & re-creating Blob URLs when navigating between views.
 */

const MAX_CACHED_BLOB_URLS = 140;

interface CachedBlobEntry {
  url: string;
  refs: number;
  lastUsed: number;
}

const blobUrlCache = new Map<Blob, CachedBlobEntry>();

function evictOldestUnusedEntries(): void {
  if (blobUrlCache.size <= MAX_CACHED_BLOB_URLS) return;
  const unused: Array<[Blob, CachedBlobEntry]> = [];
  for (const entry of blobUrlCache.entries()) {
    if (entry[1].refs <= 0) {
      unused.push(entry);
    }
  }
  if (unused.length === 0) return;
  unused.sort((a, b) => a[1].lastUsed - b[1].lastUsed);
  const removeCount = Math.max(1, blobUrlCache.size - MAX_CACHED_BLOB_URLS);
  for (let i = 0; i < removeCount && i < unused.length; i++) {
    const [blob, meta] = unused[i];
    blobUrlCache.delete(blob);
    try {
      URL.revokeObjectURL(meta.url);
    } catch {
      // ignore
    }
  }
}

export function acquireBlobObjectUrl(blob: Blob): string {
  const existing = blobUrlCache.get(blob);
  if (existing) {
    existing.refs += 1;
    existing.lastUsed = Date.now();
    // Move to end for O(1) recency tracking
    blobUrlCache.delete(blob);
    blobUrlCache.set(blob, existing);
    return existing.url;
  }

  const url = URL.createObjectURL(blob);
  blobUrlCache.set(blob, {
    url,
    refs: 1,
    lastUsed: Date.now(),
  });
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
      try {
        URL.revokeObjectURL(meta.url);
      } catch {
        // ignore
      }
    }
  }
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
