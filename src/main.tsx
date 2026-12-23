import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { DoubleConfirmDeleteProvider } from './components/DoubleConfirmDeleteProvider.tsx';
import { createPwaUpdaterController } from './utils/pwaUpdater';
import { installGlobalEnglishAutoCapListeners } from './utils/englishAutoCapDom';

if (typeof document !== 'undefined') {
  installGlobalEnglishAutoCapListeners();
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <DoubleConfirmDeleteProvider>
      <App />
    </DoubleConfirmDeleteProvider>
  </ErrorBoundary>
);

if (typeof window !== 'undefined') {
  (window as Window & { __markPharmaBooted?: () => void }).__markPharmaBooted?.();
  if (import.meta.env.DEV) {
    const win = window as Window & {
      __PHARMA_VITE_REACT_HASH?: string;
      __pharmaForceRefresh?: () => void;
    };
    try {
      const entries = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
      const reactRes = entries.find((e) =>
        e.name.includes('/node_modules/.vite/deps/react-dom_client.js')
      );
      const match = reactRes?.name.match(/[?&]v=([a-f0-9]+)/);
      if (match?.[1]) {
        win.__PHARMA_VITE_REACT_HASH = match[1];
      }
    } catch {
      // ignore performance API restrictions
    }
    if (!win.__PHARMA_VITE_REACT_HASH && navigator.onLine !== false) {
      void fetch('/__pharma_vite_hash', { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((d: { browserHash?: string } | null) => {
          if (d?.browserHash && !win.__PHARMA_VITE_REACT_HASH) {
            win.__PHARMA_VITE_REACT_HASH = d.browserHash;
          }
        })
        .catch(() => {});
    }
    document.addEventListener('visibilitychange', () => {
      if (
        document.visibilityState !== 'visible' ||
        navigator.onLine === false ||
        !win.__PHARMA_VITE_REACT_HASH
      ) {
        return;
      }
      void fetch('/__pharma_vite_hash', {
        cache: 'no-store',
        signal: AbortSignal.timeout(1500),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((d: { browserHash?: string } | null) => {
          if (
            d?.browserHash &&
            win.__PHARMA_VITE_REACT_HASH &&
            d.browserHash !== win.__PHARMA_VITE_REACT_HASH
          ) {
            const key = 'pharma_vite_hash_reload_at';
            const prev = Number(sessionStorage.getItem(key) || '0');
            if (!prev || Date.now() - prev > 15000) {
              sessionStorage.setItem(key, String(Date.now()));
              if (typeof win.__pharmaForceRefresh === 'function') {
                win.__pharmaForceRefresh();
              } else {
                window.location.reload();
              }
            }
          }
        })
        .catch(() => {});
    });
  }
}

// Register Service Worker immediately in both dev preview and production so full App Shell & chunks cache right away
const initOfflinePwaSupport = () => {
  void import('virtual:pwa-register')
    .then(({ registerSW }) => {
      const pwaUpdater = createPwaUpdaterController();
      registerSW({
        immediate: true,
        onNeedReload() {
          pwaUpdater.handleNeedReload();
        },
        onNeedRefresh() {
          pwaUpdater.handleNeedReload();
        },
        onRegisteredSW(_swUrl, registration) {
          pwaUpdater.attachRegistration(registration);
        },
        onRegisterError() {
          // Ignore registration errors in restricted preview frames
        },
      });
    })
    .catch(() => {
      // Ignore PWA setup failures in unsupported contexts
    });

  if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
    navigator.storage.persist().catch(() => {});
  }
};

if (typeof window !== 'undefined') {
  initOfflinePwaSupport();
}
