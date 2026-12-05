import React, { useEffect, useState } from 'react';
import { AdminApp } from './components/admin/AdminApp';
import { ErrorBoundary } from './components/ErrorBoundary';
import { MapsProvider } from './components/maps/MapsProvider';
import { WorkerApp } from './components/worker/WorkerApp';
import {
  initMobileBackGuard,
  subscribeExitToast,
  syncMobileBackHash,
} from './lib/mobileBackNav';
import type { AppMode } from './types/domain';

function resolveInitialMode(): AppMode {
  if (typeof window !== 'undefined' && window.location.hash === '#admin') {
    return 'admin';
  }
  return 'worker';
}

export default function App() {
  const [mode, setMode] = useState<AppMode>(resolveInitialMode);
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState(false);
  const [showExitToast, setShowExitToast] = useState(false);

  useEffect(() => {
    const cleanupGuard = initMobileBackGuard();
    const unsubToast = subscribeExitToast(setShowExitToast);

    const handleHashChange = () => {
      syncMobileBackHash(window.location.hash);
      if (window.location.hash === '#admin') {
        setMode('admin');
      } else {
        setMode('worker');
      }
    };
    const handleQuotaExceeded = () => {
      setMapsQuotaExceeded(true);
    };

    window.addEventListener('hashchange', handleHashChange);
    window.addEventListener('gmp-quota-exceeded', handleQuotaExceeded);
    return () => {
      cleanupGuard();
      unsubToast();
      window.removeEventListener('hashchange', handleHashChange);
      window.removeEventListener('gmp-quota-exceeded', handleQuotaExceeded);
    };
  }, []);

  const switchMode = (next: AppMode) => {
    setMode(next);
    if (typeof window !== 'undefined') {
      const targetHash = next === 'admin' ? '#admin' : '';
      if (window.location.hash !== targetHash) {
        window.history.replaceState(
          window.history.state,
          '',
          targetHash || window.location.pathname
        );
        syncMobileBackHash(targetHash);
      }
    }
  };

  return (
    <ErrorBoundary>
      <MapsProvider>
        {mapsQuotaExceeded && (
          <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
            <span>
              Google Maps Platform quota reached. If you are the app owner, visit{' '}
              <a
                href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-semibold text-amber-950 hover:text-amber-800"
              >
                maps developer site
              </a>{' '}
              for instructions to update your account.
            </span>
          </div>
        )}
        {mode === 'admin' ? (
          <AdminApp onSwitchToWorker={() => switchMode('worker')} />
        ) : (
          <WorkerApp onSwitchToAdmin={() => switchMode('admin')} />
        )}
        {showExitToast && (
          <div
            role="status"
            aria-live="polite"
            className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[100] px-4 py-2.5 rounded-xl bg-slate-900/95 text-white text-xs sm:text-sm font-medium shadow-lg whitespace-nowrap pointer-events-none"
          >
            뒤로가기를 한 번 더 누르면 종료됩니다
          </div>
        )}
      </MapsProvider>
    </ErrorBoundary>
  );
}
