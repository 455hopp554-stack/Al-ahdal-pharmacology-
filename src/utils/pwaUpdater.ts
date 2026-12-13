export type PwaUpdateStatus = 'idle' | 'downloading' | 'applying' | 'ready';

export interface PwaUpdateState {
  status: PwaUpdateStatus;
  message: string;
}

type Listener = (state: PwaUpdateState) => void;

const RELOAD_COOLDOWN_KEY = 'pharmacology_sw_reloaded_at';
const RELOAD_COOLDOWN_MS = 10_000;
const VISIBILITY_CHECK_COOLDOWN_MS = 15_000;
const PERIODIC_UPDATE_INTERVAL_MS = 15 * 60 * 1000; // 15 minutes

let currentState: PwaUpdateState = { status: 'idle', message: '' };
const listeners = new Set<Listener>();
let autoReloadPaused = false;
let beforeReloadHook: (() => void) | null = null;
let activeReloadRequester: ((immediate?: boolean) => void) | null = null;
let pendingPausedReload = false;

function setUpdateState(next: PwaUpdateState) {
  currentState = next;
  for (const listener of listeners) {
    listener(currentState);
  }
}

export function getPwaUpdateState(): PwaUpdateState {
  return currentState;
}

export function subscribePwaUpdateState(listener: Listener): () => void {
  listeners.add(listener);
  listener(currentState);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Pause automatic SW reloads while the user is actively working on forms,
 * viewing specific records, or switching between external apps so they are never
 * bounced back to the start screen mid-task.
 */
export function setPwaAutoReloadPaused(paused: boolean): void {
  autoReloadPaused = paused;
  if (!paused && pendingPausedReload && activeReloadRequester) {
    pendingPausedReload = false;
    activeReloadRequester(false);
  }
}

export function setPwaBeforeReloadHook(hook: (() => void) | null): void {
  beforeReloadHook = hook;
}

export function applyDeferredPwaUpdate(): void {
  pendingPausedReload = false;
  if (activeReloadRequester) {
    activeReloadRequester(true);
  } else if (typeof window !== 'undefined') {
    try {
      beforeReloadHook?.();
    } catch {
      // Ignore hook errors
    }
    window.location.reload();
  }
}

export interface PwaUpdaterController {
  handleNeedReload: () => void;
  attachRegistration: (registration: ServiceWorkerRegistration | undefined) => void;
  checkForUpdates: (force?: boolean) => Promise<boolean>;
  dispose: () => void;
}

export interface PwaUpdaterOptions {
  reloadFn?: () => void;
  nowFn?: () => number;
  checkIntervalMs?: number;
  visibilityCooldownMs?: number;
  reloadDelayMs?: number;
}

/**
 * Coordinates safe, single-reload PWA auto-updates on Android & Desktop:
 * - Periodic checks + startup check + foreground (visibilitychange / focus) + online checks
 * - Safe registration.update() wrapper with concurrency & cooldown protection
 * - controllerchange + onNeedReload coordination with strict single-reload guard
 * - Defers reload while user is active on forms/modals/sub-views
 * - Never touches IndexedDB or localStorage user data
 */
export function createPwaUpdaterController(options: PwaUpdaterOptions = {}): PwaUpdaterController {
  const reloadFn = options.reloadFn ?? (() => window.location.reload());
  const nowFn = options.nowFn ?? (() => Date.now());
  const checkIntervalMs = options.checkIntervalMs ?? PERIODIC_UPDATE_INTERVAL_MS;
  const visibilityCooldownMs = options.visibilityCooldownMs ?? VISIBILITY_CHECK_COOLDOWN_MS;
  const reloadDelayMs = options.reloadDelayMs ?? 600;

  let activeRegistration: ServiceWorkerRegistration | undefined;
  let inFlightCheck: Promise<boolean> | null = null;
  let lastCheckAt = 0;
  let reloadTriggered = false;
  let updateDetected = false;
  let disposed = false;
  let intervalId: ReturnType<typeof setInterval> | null = null;
  let startupCheckTimerId: ReturnType<typeof setTimeout> | null = null;
  let reloadTimerId: ReturnType<typeof setTimeout> | null = null;
  let activationFallbackTimerId: ReturnType<typeof setTimeout> | null = null;
  let pendingSkipWaitingReload = false;
  let isDevServiceWorker = false;

  const hadInitialController =
    typeof navigator !== 'undefined' &&
    'serviceWorker' in navigator &&
    Boolean(navigator.serviceWorker.controller);

  const attachedRegistrations = new WeakSet<ServiceWorkerRegistration>();
  const attachedWorkers = new WeakSet<ServiceWorker>();

  const canSafelyReload = (): boolean => {
    if (disposed || reloadTriggered) return false;
    try {
      if (typeof sessionStorage !== 'undefined') {
        const prevRaw = sessionStorage.getItem(RELOAD_COOLDOWN_KEY);
        if (prevRaw) {
          const elapsed = nowFn() - Number(prevRaw);
          if (Number.isFinite(elapsed) && elapsed >= 0 && elapsed < RELOAD_COOLDOWN_MS) {
            return false;
          }
        }
      }
    } catch {
      // Ignore restricted storage environments
    }
    return true;
  };

  const executeReloadWithHook = () => {
    if (activationFallbackTimerId !== null) {
      clearTimeout(activationFallbackTimerId);
      activationFallbackTimerId = null;
    }
    try {
      beforeReloadHook?.();
    } catch {
      // Ignore flush hook errors
    }
    reloadFn();
  };

  const triggerSingleSafeReload = (forceImmediate = false) => {
    if (!forceImmediate && typeof navigator !== 'undefined' && navigator.onLine === false) {
      // Offline: do not force-reload an already working page automatically
      if (activeRegistration?.waiting) {
        pendingPausedReload = true;
        setUpdateState({
          status: 'ready',
          message: 'تم تجهيز التحديث محلياً — يمكنك تطبيقه الآن أو عند إعادة الفتح',
        });
      }
      return;
    }

    if (!forceImmediate && autoReloadPaused) {
      pendingPausedReload = true;
      setUpdateState({
        status: 'ready',
        message: 'يتوفر تحديث جديد — اضغط للتطبيق دون فقدان مكانك',
      });
      return;
    }

    if (!canSafelyReload()) return;
    reloadTriggered = true;
    pendingPausedReload = false;

    try {
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.setItem(RELOAD_COOLDOWN_KEY, String(nowFn()));
      }
    } catch {
      // Ignore storage errors
    }

    setUpdateState({
      status: 'applying',
      message: 'تم تنزيل التحديث الجديد — جاري تطبيقه بأمان...',
    });

    const waitingWorker = activeRegistration?.waiting;
    if (waitingWorker && !isDevServiceWorker) {
      // Activate the fully precached waiting SW now; controllerchange will perform the single reload
      pendingSkipWaitingReload = true;
      waitingWorker.postMessage({ type: 'SKIP_WAITING' });
      activationFallbackTimerId = setTimeout(() => {
        if (!disposed && pendingSkipWaitingReload) {
          pendingSkipWaitingReload = false;
          executeReloadWithHook();
        }
      }, 1500);
      return;
    }

    if (forceImmediate || reloadDelayMs <= 0) {
      executeReloadWithHook();
      return;
    }

    reloadTimerId = setTimeout(() => {
      if (!disposed) {
        executeReloadWithHook();
      }
    }, reloadDelayMs);
  };

  activeReloadRequester = triggerSingleSafeReload;

  const trackWorker = (worker: ServiceWorker | null | undefined, isInitialInstall: boolean) => {
    if (!worker || attachedWorkers.has(worker)) return;
    attachedWorkers.add(worker);

    const handleWorkerState = () => {
      if (disposed) return;
      if (worker.state === 'installing') {
        if (!isInitialInstall) {
          updateDetected = true;
          setUpdateState({
            status: 'downloading',
            message: 'تم اكتشاف تحديث جديد — جاري تنزيل التحديث...',
          });
        }
      } else if (worker.state === 'installed') {
        if (!isInitialInstall && (hadInitialController || updateDetected)) {
          updateDetected = true;
          triggerSingleSafeReload(false);
        }
      } else if (worker.state === 'activated') {
        if (!isDevServiceWorker && !isInitialInstall && (hadInitialController || updateDetected)) {
          triggerSingleSafeReload(false);
        }
      }
    };

    handleWorkerState();
    worker.addEventListener('statechange', handleWorkerState);
  };

  const onUpdateFound = () => {
    if (!activeRegistration || disposed) return;
    const isInitialInstall = !hadInitialController && !activeRegistration.active;
    if (!isInitialInstall) {
      updateDetected = true;
      setUpdateState({
        status: 'downloading',
        message: 'تم اكتشاف تحديث جديد — جاري تنزيل التحديث...',
      });
    }
    trackWorker(activeRegistration.installing, isInitialInstall);
  };

  const checkForUpdates = async (force = false): Promise<boolean> => {
    if (disposed || !activeRegistration) return false;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
    if (activeRegistration.installing) return false;

    const now = nowFn();
    if (!force && lastCheckAt > 0 && now - lastCheckAt < visibilityCooldownMs) {
      return false;
    }

    if (inFlightCheck) {
      return inFlightCheck;
    }

    lastCheckAt = now;
    inFlightCheck = (async () => {
      try {
        await activeRegistration?.update();
        return true;
      } catch {
        // Offline or transient Cloud Run / network error — fail silently without interrupting user
        return false;
      } finally {
        inFlightCheck = null;
      }
    })();

    return inFlightCheck;
  };

  const onVisibilityChange = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      void checkForUpdates(false);
    }
  };

  const onWindowFocus = () => {
    void checkForUpdates(false);
  };

  const onOnline = () => {
    void checkForUpdates(true);
  };

  const onControllerChange = () => {
    if (isDevServiceWorker) {
      return;
    }
    if (pendingSkipWaitingReload) {
      pendingSkipWaitingReload = false;
      executeReloadWithHook();
      return;
    }
    if (!hadInitialController && !updateDetected) {
      // First-ever SW claim on clean install; keep user session intact without forcing reload
      return;
    }
    triggerSingleSafeReload();
  };

  let listenersBound = false;
  const bindGlobalListeners = () => {
    if (listenersBound || disposed) return;
    listenersBound = true;

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibilityChange);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('focus', onWindowFocus);
      window.addEventListener('online', onOnline);
    }
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);
    }

    intervalId = setInterval(() => {
      void checkForUpdates(true);
    }, checkIntervalMs);
  };

  const attachRegistration = (registration: ServiceWorkerRegistration | undefined) => {
    if (disposed || !registration) return;
    activeRegistration = registration;

    const swScriptUrl =
      registration.active?.scriptURL ||
      registration.waiting?.scriptURL ||
      registration.installing?.scriptURL ||
      '';
    isDevServiceWorker = swScriptUrl.includes('dev-sw.js');

    if (!attachedRegistrations.has(registration)) {
      attachedRegistrations.add(registration);
      registration.addEventListener('updatefound', onUpdateFound);
    }

    if (registration.installing) {
      const isInitialInstall = !hadInitialController && !registration.active;
      if (!isInitialInstall) {
        updateDetected = true;
      }
      trackWorker(registration.installing, isInitialInstall);
    }
    if (registration.waiting && !isDevServiceWorker) {
      updateDetected = true;
      triggerSingleSafeReload(false);
    }

    bindGlobalListeners();
    if (!isDevServiceWorker && startupCheckTimerId === null) {
      startupCheckTimerId = setTimeout(() => {
        startupCheckTimerId = null;
        void checkForUpdates(true);
      }, 5000);
    }
  };

  const dispose = () => {
    disposed = true;
    if (activeReloadRequester === triggerSingleSafeReload) {
      activeReloadRequester = null;
    }
    if (intervalId !== null) {
      clearInterval(intervalId);
      intervalId = null;
    }
    if (startupCheckTimerId !== null) {
      clearTimeout(startupCheckTimerId);
      startupCheckTimerId = null;
    }
    if (reloadTimerId !== null) {
      clearTimeout(reloadTimerId);
      reloadTimerId = null;
    }
    if (activationFallbackTimerId !== null) {
      clearTimeout(activationFallbackTimerId);
      activationFallbackTimerId = null;
    }
    if (activeRegistration) {
      activeRegistration.removeEventListener('updatefound', onUpdateFound);
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('focus', onWindowFocus);
      window.removeEventListener('online', onOnline);
    }
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
    }
  };

  return {
    handleNeedReload: () => {
      updateDetected = true;
      triggerSingleSafeReload();
    },
    attachRegistration,
    checkForUpdates,
    dispose,
  };
}
