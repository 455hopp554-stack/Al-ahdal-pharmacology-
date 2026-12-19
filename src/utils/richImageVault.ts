import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import {
  BASE_RICH_IMAGE_VAULT_DB_NAME,
  getActiveStorageScope,
  getScopedDbName,
  getScopedLocalStorageKey,
  subscribeStorageScopeChange,
} from './storageScope';

export type SupportedRichImageMime = 'image/jpeg' | 'image/png' | 'image/webp';

export interface RichImageOriginalRecord {
  id: string;
  blob: Blob;
  mimeType: SupportedRichImageMime;
  width: number;
  height: number;
  sizeBytes: number;
  fileName?: string;
  ownerUid?: string;
  createdAt: number;
}

interface RichImageVaultSchema extends DBSchema {
  originals: {
    key: string;
    value: RichImageOriginalRecord;
  };
}

const VAULT_DB_VERSION = 1;
const ORIGINALS_STORE = 'originals';

export const SAFE_RICH_IMAGE_ORIG_ID_RE = /^rtimg-[a-z0-9_-]{6,64}$/i;

let activeVaultDbName: string | null = null;
let vaultDbPromise: Promise<IDBPDatabase<RichImageVaultSchema>> | null = null;

export function getCurrentRichImageVaultDbName(): string {
  return getScopedDbName(BASE_RICH_IMAGE_VAULT_DB_NAME);
}

export function resetRichImageVaultForScope(): void {
  const prev = vaultDbPromise;
  vaultDbPromise = null;
  activeVaultDbName = null;
  if (prev) {
    void prev
      .then((db) => {
        db.close();
      })
      .catch(() => {
        // Ignore close errors
      });
  }
}

subscribeStorageScopeChange(() => {
  resetRichImageVaultForScope();
});

export function isValidRichImageOrigId(rawId?: string | null): boolean {
  if (!rawId || typeof rawId !== 'string') return false;
  return SAFE_RICH_IMAGE_ORIG_ID_RE.test(rawId.trim());
}

export function createRichImageOrigId(): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : Math.random().toString(36).slice(2, 12);
  return `rtimg-${Date.now().toString(36)}-${rand}`;
}

function getVaultDb(explicitScope?: string): Promise<IDBPDatabase<RichImageVaultSchema>> | null {
  if (typeof indexedDB === 'undefined') return null;
  const targetDbName = getScopedDbName(BASE_RICH_IMAGE_VAULT_DB_NAME, explicitScope);

  if (explicitScope !== undefined && explicitScope !== getActiveStorageScope()) {
    return openDB<RichImageVaultSchema>(targetDbName, VAULT_DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(ORIGINALS_STORE)) {
          db.createObjectStore(ORIGINALS_STORE, { keyPath: 'id' });
        }
      },
    });
  }

  if (activeVaultDbName !== targetDbName) {
    resetRichImageVaultForScope();
  }
  if (!vaultDbPromise) {
    activeVaultDbName = targetDbName;
    vaultDbPromise = openDB<RichImageVaultSchema>(targetDbName, VAULT_DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(ORIGINALS_STORE)) {
          db.createObjectStore(ORIGINALS_STORE, { keyPath: 'id' });
        }
      },
    }).catch((err) => {
      vaultDbPromise = null;
      activeVaultDbName = null;
      throw err;
    });
  }
  return vaultDbPromise;
}

/**
 * Persists the untouched original full-resolution Blob locally in the active user's scoped IndexedDB vault.
 */
export async function saveRichImageOriginal(
  record: RichImageOriginalRecord,
  explicitScope?: string
): Promise<boolean> {
  if (!isValidRichImageOrigId(record.id) || !record.blob || record.blob.size === 0) {
    return false;
  }
  const scope = explicitScope ?? getActiveStorageScope();
  const dbP = getVaultDb(explicitScope);
  if (!dbP) return false;
  try {
    const db = await dbP;
    const enriched: RichImageOriginalRecord = {
      ...record,
      ownerUid: scope !== 'guest' ? scope : record.ownerUid,
    };
    await db.put(ORIGINALS_STORE, enriched);
    if (explicitScope !== undefined && explicitScope !== getActiveStorageScope()) {
      db.close();
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Lazily retrieves a single original full-resolution Blob by ID from the active user's scoped vault.
 */
export async function getRichImageOriginal(
  rawId?: string | null,
  explicitScope?: string
): Promise<RichImageOriginalRecord | null> {
  if (!isValidRichImageOrigId(rawId)) return null;
  const dbP = getVaultDb(explicitScope);
  if (!dbP) return null;
  try {
    const db = await dbP;
    const found = await db.get(ORIGINALS_STORE, rawId!.trim());
    if (explicitScope !== undefined && explicitScope !== getActiveStorageScope()) {
      db.close();
    }
    return found && found.blob ? found : null;
  } catch {
    return null;
  }
}

export async function listAllRichImageOriginals(
  explicitScope?: string
): Promise<RichImageOriginalRecord[]> {
  const dbP = getVaultDb(explicitScope);
  if (!dbP) return [];
  try {
    const db = await dbP;
    const all = await db.getAll(ORIGINALS_STORE);
    if (explicitScope !== undefined && explicitScope !== getActiveStorageScope()) {
      db.close();
    }
    return all.filter((r) => Boolean(r?.blob) && isValidRichImageOrigId(r.id));
  } catch {
    return [];
  }
}

export async function putRichImageOriginalsBatch(
  records: RichImageOriginalRecord[],
  explicitScope?: string
): Promise<number> {
  const valid = records.filter((r) => isValidRichImageOrigId(r?.id) && Boolean(r?.blob) && r.blob.size > 0);
  if (valid.length === 0) return 0;
  const dbP = getVaultDb(explicitScope);
  if (!dbP) return 0;
  const scope = explicitScope ?? getActiveStorageScope();
  try {
    const db = await dbP;
    const tx = db.transaction(ORIGINALS_STORE, 'readwrite');
    let count = 0;
    for (const r of valid) {
      await tx.store.put({
        ...r,
        ownerUid: scope !== 'guest' ? scope : r.ownerUid,
      });
      count++;
    }
    await tx.done;
    if (explicitScope !== undefined && explicitScope !== getActiveStorageScope()) {
      db.close();
    }
    return count;
  } catch {
    return 0;
  }
}

export async function clearRichImageVault(explicitScope?: string): Promise<void> {
  const dbP = getVaultDb(explicitScope);
  if (!dbP) return;
  try {
    const db = await dbP;
    await db.clear(ORIGINALS_STORE);
    if (explicitScope !== undefined && explicitScope !== getActiveStorageScope()) {
      db.close();
    }
  } catch {
    // Ignore
  }
}

/**
 * Safely reads the legacy un-scoped vault database (read-only) for migration without deleting or modifying it.
 */
export async function readLegacyRichImageOriginals(): Promise<RichImageOriginalRecord[]> {
  if (typeof indexedDB === 'undefined') return [];
  try {
    if (typeof indexedDB.databases === 'function') {
      const list = await indexedDB.databases();
      const exists = list.some((info) => info?.name === BASE_RICH_IMAGE_VAULT_DB_NAME);
      if (!exists) return [];
    }
    const db = await openDB<RichImageVaultSchema>(BASE_RICH_IMAGE_VAULT_DB_NAME, undefined);
    if (!db.objectStoreNames.contains(ORIGINALS_STORE)) {
      db.close();
      return [];
    }
    const all = await db.getAll(ORIGINALS_STORE);
    db.close();
    return all.filter((r) => Boolean(r?.blob) && isValidRichImageOrigId(r.id));
  } catch {
    return [];
  }
}

const DELETED_RICH_IMAGE_IDS_BASE_KEY = 'pharmacology_rich_image_deleted_ids_v1';

export function recordPendingRichImageDeletion(rawId: string, explicitScope?: string): void {
  if (!isValidRichImageOrigId(rawId) || typeof window === 'undefined') return;
  try {
    const key = getScopedLocalStorageKey(DELETED_RICH_IMAGE_IDS_BASE_KEY, explicitScope);
    const prevRaw = window.localStorage.getItem(key);
    const prev: string[] = prevRaw ? JSON.parse(prevRaw) : [];
    const next = Array.from(new Set([...(Array.isArray(prev) ? prev : []), rawId.trim()]));
    window.localStorage.setItem(key, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
}

export function getPendingRichImageDeletions(explicitScope?: string): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const key = getScopedLocalStorageKey(DELETED_RICH_IMAGE_IDS_BASE_KEY, explicitScope);
    const raw = window.localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === 'string' && isValidRichImageOrigId(id))
      : [];
  } catch {
    return [];
  }
}

export function clearPendingRichImageDeletion(rawId: string, explicitScope?: string): void {
  if (!isValidRichImageOrigId(rawId) || typeof window === 'undefined') return;
  try {
    const key = getScopedLocalStorageKey(DELETED_RICH_IMAGE_IDS_BASE_KEY, explicitScope);
    const next = getPendingRichImageDeletions(explicitScope).filter((id) => id !== rawId.trim());
    window.localStorage.setItem(key, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
}

/**
 * Deletes a single original image from the active/explicit user's vault and records
 * a soft-delete tombstone ID so cloud sync marks only that specific image `deleted: true`
 * (never performs bulk deletion and never touches exported backups).
 */
export async function deleteRichImageOriginal(
  rawId?: string | null,
  explicitScope?: string
): Promise<boolean> {
  if (!isValidRichImageOrigId(rawId)) return false;
  const id = rawId!.trim();
  const dbP = getVaultDb(explicitScope);
  if (!dbP) return false;
  try {
    const db = await dbP;
    await db.delete(ORIGINALS_STORE, id);
    if (explicitScope !== undefined && explicitScope !== getActiveStorageScope()) {
      db.close();
    }
    recordPendingRichImageDeletion(id, explicitScope);
    return true;
  } catch {
    return false;
  }
}
