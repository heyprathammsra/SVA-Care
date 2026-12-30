import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { shouldDeferServiceWorkerReload } from './utils/autoLoginClient.ts';
import './index.css';

// Register silent auto-updating PWA service worker only in top-level production windows
// (never inside sandboxed/preview iframes) and apply updates cleanly without losing unsaved edits.
if (
  import.meta.env.PROD &&
  typeof window !== 'undefined' &&
  'serviceWorker' in navigator
) {
  let isTopLevel = false;
  try {
    isTopLevel = window.top === window.self;
  } catch {
    isTopLevel = false;
  }
  if (isTopLevel) {
    let hadController = Boolean(navigator.serviceWorker.controller);
    let reloadTriggered = false;
    let deferredReloadPending = false;
    let lastUpdateCheckAt = 0;

    const triggerSafeReload = () => {
      if (reloadTriggered) return;
      if (shouldDeferServiceWorkerReload(Boolean(window.__svaHasUnsavedChanges))) {
        deferredReloadPending = true;
        return;
      }
      reloadTriggered = true;
      window.location.reload();
    };

    window.addEventListener('sva:unsaved-clean', () => {
      if (deferredReloadPending) {
        deferredReloadPending = false;
        triggerSafeReload();
      }
    });

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController) {
        hadController = true;
        return;
      }
      triggerSafeReload();
    });

    window.addEventListener('load', () => {
      navigator.serviceWorker
        .register('/sw.js', { scope: '/', updateViaCache: 'none' })
        .then((registration) => {
          lastUpdateCheckAt = Date.now();
          const checkForAppUpdate = () => {
            if (!navigator.onLine) return;
            const now = Date.now();
            if (now - lastUpdateCheckAt < 60_000) return;
            lastUpdateCheckAt = now;
            registration.update().catch(() => {});
          };

          document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') {
              checkForAppUpdate();
            }
          });
          window.addEventListener('online', checkForAppUpdate);
        })
        .catch(() => {
          // Ignore service worker registration errors in restricted contexts
        });
    });
  }
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
