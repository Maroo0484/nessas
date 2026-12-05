import { useEffect, useRef } from 'react';

interface BackHandlerEntry {
  id: number;
  priority: number;
  onBack: () => boolean;
}

type ExitToastListener = (visible: boolean) => void;

let nextHandlerId = 1;
const handlers: BackHandlerEntry[] = [];
const toastListeners = new Set<ExitToastListener>();

let guardInitialized = false;
let hasActivatedGuard = false;
let isExiting = false;
let lastExitPromptAt = 0;
let exitToastTimer: number | null = null;
let lastKnownHash = '';

const EXIT_DOUBLE_PRESS_WINDOW_MS = 2000;
const MAX_GUARD_DEPTH = 15;

interface GuardState {
  __nessBase?: boolean;
  __nessGuard?: boolean;
  __activated?: boolean;
  __depth?: number;
}

function getCurrentGuardState(): GuardState | null {
  if (typeof window === 'undefined') return null;
  const raw = window.history.state;
  return raw && typeof raw === 'object' ? (raw as GuardState) : null;
}

function getCurrentDepth(): number {
  const state = getCurrentGuardState();
  return typeof state?.__depth === 'number' ? state.__depth : 0;
}

function notifyToast(visible: boolean) {
  toastListeners.forEach((listener) => listener(visible));
}

function showExitToast() {
  if (exitToastTimer !== null) {
    window.clearTimeout(exitToastTimer);
  }
  notifyToast(true);
  exitToastTimer = window.setTimeout(() => {
    notifyToast(false);
    exitToastTimer = null;
  }, EXIT_DOUBLE_PRESS_WINDOW_MS);
}

function clearExitToast() {
  if (exitToastTimer !== null) {
    window.clearTimeout(exitToastTimer);
    exitToastTimer = null;
  }
  notifyToast(false);
}

function pushGuardEntry(activated: boolean, nextDepth?: number) {
  if (typeof window === 'undefined') return;
  const depth = Math.min(
    MAX_GUARD_DEPTH,
    Math.max(1, nextDepth ?? getCurrentDepth() + 1)
  );
  window.history.pushState(
    {
      __nessGuard: true,
      __activated: activated,
      __depth: depth,
    } satisfies GuardState,
    '',
    window.location.href
  );
}

/**
 * Explicitly pushes a user-activated history entry when navigating forward
 * inside the SPA (e.g. entering a site, sub-screen, or modal) so consecutive
 * hardware back presses on Android Chrome never trigger Back Button Intervention.
 */
export function pushMobileBackPoint() {
  if (typeof window === 'undefined' || !guardInitialized || isExiting) return;
  const depth = getCurrentDepth();
  if (depth < MAX_GUARD_DEPTH) {
    hasActivatedGuard = true;
    pushGuardEntry(true, depth + 1);
  }
}

export function subscribeExitToast(listener: ExitToastListener): () => void {
  toastListeners.add(listener);
  return () => {
    toastListeners.delete(listener);
  };
}

/**
 * Initializes the browser history guard so mobile hardware/gesture back presses
 * step backward through open modals and in-app screens instead of closing the app.
 */
export function initMobileBackGuard(): () => void {
  if (typeof window === 'undefined') return () => {};
  if (guardInitialized) return () => {};

  guardInitialized = true;
  lastKnownHash = window.location.hash;

  // Set base marker (depth 0) and initial sentinel guard state (depth 1)
  const currentState = getCurrentGuardState();
  if (!currentState?.__nessGuard) {
    window.history.replaceState(
      { ...(currentState ?? {}), __nessBase: true, __depth: 0 },
      '',
      window.location.href
    );
    pushGuardEntry(false, 1);
  }

  // Push a user-activated guard entry on first user interaction so mobile
  // Chrome recognizes our sentinel even before any deeper screen navigation.
  const ensureActivatedGuard = () => {
    if (hasActivatedGuard) return;
    hasActivatedGuard = true;
    const state = getCurrentGuardState();
    if (!state?.__activated) {
      pushGuardEntry(true, Math.max(1, getCurrentDepth() + 1));
    }
  };

  const handlePopState = () => {
    // Preserve intentional #admin <-> worker hash navigation
    if (window.location.hash !== lastKnownHash) {
      lastKnownHash = window.location.hash;
      return;
    }

    const state = getCurrentGuardState();

    // If user confirmed double-back exit, step cleanly past all sentinel entries
    if (isExiting) {
      if (state?.__nessGuard || state?.__nessBase) {
        window.history.back();
      } else {
        isExiting = false;
      }
      return;
    }

    // Run registered handlers in descending priority (ties broken by LIFO order)
    const ordered = [...handlers].sort((a, b) => {
      if (b.priority !== a.priority) return b.priority - a.priority;
      return b.id - a.id;
    });

    for (const entry of ordered) {
      try {
        if (entry.onBack()) {
          lastExitPromptAt = 0;
          clearExitToast();
          // Ensure at least one guard frame remains ahead of __nessBase
          if (!state?.__nessGuard || getCurrentDepth() <= 0) {
            pushGuardEntry(true, 1);
          }
          return;
        }
      } catch {
        // Continue to next handler if one fails
      }
    }

    // Root screen reached: require double-back within 2 seconds to exit
    const now = Date.now();
    if (now - lastExitPromptAt < EXIT_DOUBLE_PRESS_WINDOW_MS) {
      clearExitToast();
      lastExitPromptAt = 0;
      isExiting = true;
      window.history.back();
      return;
    }

    lastExitPromptAt = now;
    showExitToast();
    pushGuardEntry(true, Math.max(1, getCurrentDepth() + 1));
  };

  window.addEventListener('pointerdown', ensureActivatedGuard, {
    capture: true,
    passive: true,
  });
  window.addEventListener('keydown', ensureActivatedGuard, {
    capture: true,
    passive: true,
  });
  window.addEventListener('popstate', handlePopState);

  return () => {
    window.removeEventListener('pointerdown', ensureActivatedGuard, true);
    window.removeEventListener('keydown', ensureActivatedGuard, true);
    window.removeEventListener('popstate', handlePopState);
    clearExitToast();
    guardInitialized = false;
    hasActivatedGuard = false;
    isExiting = false;
  };
}

export function syncMobileBackHash(hash: string) {
  lastKnownHash = hash;
}

/**
 * Registers a LIFO back-button handler while `enabled` is true and pushes a
 * history guard frame when modal/nested views open.
 * Priority conventions:
 * - 10: screen navigation (sub-view -> site-menu -> site-select)
 * - 20: primary modals (notice modal, report/order form, document preview)
 * - 30: nested child modals (item editor, signature pad, photo zoom)
 */
export function useBackHandler(
  enabled: boolean,
  onBack: () => boolean | void,
  priority: number = 20
) {
  const callbackRef = useRef(onBack);
  callbackRef.current = onBack;

  useEffect(() => {
    if (!enabled) return;

    // Push a guard point when a modal/overlay opens so consecutive back presses work smoothly
    if (priority >= 20) {
      pushMobileBackPoint();
    }

    const entry: BackHandlerEntry = {
      id: nextHandlerId++,
      priority,
      onBack: () => {
        const result = callbackRef.current();
        return result !== false;
      },
    };
    handlers.push(entry);

    return () => {
      const idx = handlers.findIndex((item) => item.id === entry.id);
      if (idx !== -1) {
        handlers.splice(idx, 1);
      }
    };
  }, [enabled, priority]);
}
