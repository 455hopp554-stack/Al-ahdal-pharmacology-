import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { createPwaUpdaterController } from './utils/pwaUpdater';
import { installGlobalEnglishAutoCapListeners } from './utils/englishAutoCapDom';

if (typeof document !== 'undefined') {
  installGlobalEnglishAutoCapListeners();
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);

if (typeof window !== 'undefined') {
  (window as Window & { __markPharmaBooted?: () => void }).__markPharmaBooted?.();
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
