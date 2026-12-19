import type {
  DrugFieldTranslation,
  DrugTranslationMode,
  SyncSummaryStats,
  SyncedAppSettings,
} from '../types/pharmacology';

import { hasRecentGoogleRedirectPending } from '../firebase/firebaseApp';
import { PHARMACY_CLOUD_SYNC_ENABLED } from './syncPolicy';

export { PHARMACY_CLOUD_SYNC_ENABLED };

export const INITIAL_SYNC_STATS: SyncSummaryStats = {
  state: 'pending',
  isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
  isAuthenticated: false,
  userEmail: null,
  userUid: null,
  emailVerified: false,
  matchesApprovedEmail: false,
  lastSyncAt: null,
  uploadedCount: 0,
  downloadedCount: 0,
  syncedImagesCount: 0,
  pendingCount: 0,
  conflictsCount: 0,
  lastError: null,
  lastErrorCode: null,
  lastErrorPath: null,
  lastErrorOperation: null,
  precheck: null,
};

type SyncModule = typeof import('./cloudSyncService');

let syncModulePromise: Promise<SyncModule> | null = null;
let loadedSyncModule: SyncModule | null = null;

function loadSyncModule(): Promise<SyncModule> {
  if (!syncModulePromise) {
    syncModulePromise = import('./cloudSyncService').then((mod) => {
      loadedSyncModule = mod;
      return mod;
    });
  }
  return syncModulePromise;
}

export function getInitialOrLiveSyncState(): SyncSummaryStats {
  return loadedSyncModule ? loadedSyncModule.getSyncState() : INITIAL_SYNC_STATS;
}

export function subscribeLazyCloudSync(handlers: {
  onStats: (stats: SyncSummaryStats) => void;
  onRemoteDataChanged: () => void;
  onRemoteSettingsChanged: (settings: SyncedAppSettings) => void;
  onScopeChanged?: (nextScope: string, prevScope: string) => void;
}): () => void {
  let disposed = false;
  let unsubs: Array<() => void> = [];
  let idleTimer: ReturnType<typeof setTimeout> | null = null;

  handlers.onStats(getInitialOrLiveSyncState());

  const startSyncEngine = () => {
    if (disposed) return;
    void loadSyncModule()
      .then((mod) => {
        if (disposed) return;
        unsubs = [
          mod.subscribeSyncState(handlers.onStats),
          mod.subscribeRemoteSyncDataChanged(handlers.onRemoteDataChanged),
          mod.subscribeRemoteSettingsChanged(handlers.onRemoteSettingsChanged),
        ];
        if (handlers.onScopeChanged && typeof mod.subscribeSyncScopeChanged === 'function') {
          unsubs.push(mod.subscribeSyncScopeChanged(handlers.onScopeChanged));
        }
        mod.initCloudSync();
      })
      .catch(() => {
        // Keep local-only offline encyclopedia working smoothly even if cloud module fails
      });
  };

  if (typeof window !== 'undefined') {
    // If returning from a Google OAuth redirect, attach getRedirectResult & onAuthStateChanged immediately!
    if (hasRecentGoogleRedirectPending()) {
      startSyncEngine();
      return () => {
        disposed = true;
        unsubs.forEach((fn) => fn());
      };
    }

    const scheduleIdle = () => {
      if (disposed) return;
      if (typeof window.requestIdleCallback === 'function') {
        const idleId = window.requestIdleCallback(startSyncEngine, { timeout: 2200 });
        cancelIdleRef = () => window.cancelIdleCallback?.(idleId);
      } else {
        idleTimer = globalThis.setTimeout(startSyncEngine, 1200);
      }
    };
    let cancelIdleRef: (() => void) | null = null;

    if (document.readyState === 'complete') {
      idleTimer = globalThis.setTimeout(scheduleIdle, 350);
    } else {
      const onLoad = () => {
        if (!disposed) {
          idleTimer = globalThis.setTimeout(scheduleIdle, 350);
        }
      };
      window.addEventListener('load', onLoad, { once: true });
      return () => {
        disposed = true;
        window.removeEventListener('load', onLoad);
        cancelIdleRef?.();
        if (idleTimer !== null) clearTimeout(idleTimer);
        unsubs.forEach((fn) => fn());
      };
    }

    return () => {
      disposed = true;
      cancelIdleRef?.();
      if (idleTimer !== null) clearTimeout(idleTimer);
      unsubs.forEach((fn) => fn());
    };
  }

  startSyncEngine();

  return () => {
    disposed = true;
    unsubs.forEach((fn) => fn());
  };
}

export async function publishPublicDrugFieldTranslationLazy(input: {
  drugId: string;
  fieldKey: string;
  sourceLang: 'en' | 'ar';
  targetLang: 'en' | 'ar';
  originalText: string;
  translatedText: string;
  mode: DrugTranslationMode;
  modelId?: string;
  sourceLabel?: string;
  editedManually?: boolean;
}): Promise<DrugFieldTranslation> {
  const mod = await loadSyncModule();
  return mod.publishPublicDrugFieldTranslation(input);
}

export async function deletePublicDrugFieldTranslationLazy(
  drugId: string,
  fieldKey: string
): Promise<void> {
  const mod = await loadSyncModule();
  return mod.deletePublicDrugFieldTranslation(drugId, fieldKey);
}

export async function pullPublicDrugTranslationsLazy(): Promise<number> {
  const mod = await loadSyncModule();
  return mod.pullPublicDrugTranslations();
}
