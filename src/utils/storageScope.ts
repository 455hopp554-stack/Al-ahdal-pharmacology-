export const VALID_SCOPE_UID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

export const ACTIVE_SCOPE_STORAGE_KEY = 'pharmacology_active_scope_v1';
export const LEGACY_MIGRATION_STATE_KEY_PREFIX = 'pharmacology_legacy_migrated_v1_';
export const PRE_MIGRATION_BACKUP_KEY_PREFIX = 'pharmacology_pre_migration_backup_v1_';

export const BASE_MAIN_DB_NAME = 'pharmacology_encyclopedia_db';
export const BASE_RICH_IMAGE_VAULT_DB_NAME = 'pharmacology_rich_images_v1';
export const BASE_SESSION_DRAFTS_DB_NAME = 'pharmacology_session_drafts_db';

export type StorageScopeChangeListener = (nextScope: string, prevScope: string) => void;

const scopeListeners = new Set<StorageScopeChangeListener>();
let inMemoryScope: string | null = null;

export function normalizeStorageScope(rawScope?: string | null): string {
  if (!rawScope || typeof rawScope !== 'string') return 'guest';
  const trimmed = rawScope.trim();
  if (!trimmed || trimmed === 'guest') return 'guest';
  return VALID_SCOPE_UID_RE.test(trimmed) ? trimmed : 'guest';
}

export function isAuthenticatedStorageScope(scope?: string | null): boolean {
  const normalized = normalizeStorageScope(scope);
  return normalized !== 'guest';
}

export function getActiveStorageScope(): string {
  if (inMemoryScope !== null) return inMemoryScope;
  if (typeof window !== 'undefined') {
    try {
      const saved = window.localStorage.getItem(ACTIVE_SCOPE_STORAGE_KEY);
      inMemoryScope = normalizeStorageScope(saved);
      return inMemoryScope;
    } catch {
      // Fallback to guest when localStorage is restricted
    }
  }
  inMemoryScope = 'guest';
  return inMemoryScope;
}

export function setActiveStorageScope(rawNextScope: string | null | undefined): string {
  const prevScope = getActiveStorageScope();
  const nextScope = normalizeStorageScope(rawNextScope);
  inMemoryScope = nextScope;

  if (typeof window !== 'undefined') {
    try {
      if (nextScope === 'guest') {
        window.localStorage.setItem(ACTIVE_SCOPE_STORAGE_KEY, 'guest');
      } else {
        window.localStorage.setItem(ACTIVE_SCOPE_STORAGE_KEY, nextScope);
      }
    } catch {
      // Ignore storage quota errors
    }
  }

  if (prevScope !== nextScope) {
    scopeListeners.forEach((fn) => {
      try {
        fn(nextScope, prevScope);
      } catch {
        // Keep listeners isolated
      }
    });
  }
  return nextScope;
}

export function subscribeStorageScopeChange(listener: StorageScopeChangeListener): () => void {
  scopeListeners.add(listener);
  return () => {
    scopeListeners.delete(listener);
  };
}

/**
 * Returns the IndexedDB database name strictly isolated for the given account scope.
 * - 'guest' preserves legacy base DB names so existing pre-isolation data is NEVER lost or deleted.
 * - Authenticated UID gets `${baseName}_${uid}`.
 */
export function getScopedDbName(baseName: string, explicitScope?: string | null): string {
  const scope = explicitScope !== undefined ? normalizeStorageScope(explicitScope) : getActiveStorageScope();
  if (scope === 'guest') return baseName;
  return `${baseName}_${scope}`;
}

/**
 * Returns a localStorage key isolated per account scope.
 * - 'guest' preserves legacy key names for backwards compatibility.
 * - Authenticated UID gets `${baseKey}__${uid}`.
 */
export function getScopedLocalStorageKey(baseKey: string, explicitScope?: string | null): string {
  const scope = explicitScope !== undefined ? normalizeStorageScope(explicitScope) : getActiveStorageScope();
  if (scope === 'guest') return baseKey;
  return `${baseKey}__${scope}`;
}

export function hasLegacyMigrationDecisionForUid(uid: string): boolean {
  if (!uid || !VALID_SCOPE_UID_RE.test(uid) || typeof window === 'undefined') return false;
  try {
    return Boolean(window.localStorage.getItem(`${LEGACY_MIGRATION_STATE_KEY_PREFIX}${uid}`));
  } catch {
    return false;
  }
}

export function markLegacyMigrationDecisionForUid(
  uid: string,
  status: 'migrated' | 'skipped'
): void {
  if (!uid || !VALID_SCOPE_UID_RE.test(uid) || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      `${LEGACY_MIGRATION_STATE_KEY_PREFIX}${uid}`,
      JSON.stringify({ status, at: new Date().toISOString() })
    );
  } catch {
    // Ignore storage errors
  }
}
