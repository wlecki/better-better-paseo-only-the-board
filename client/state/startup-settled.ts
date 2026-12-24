/** The longest an idle callback may be held when the thread never idles. */
export const IDLE_TIMEOUT_MS = 500;

interface IdleGlobals {
  requestIdleCallback?: (run: () => void, options?: { timeout: number }) => unknown;
  cancelIdleCallback?: (handle: unknown) => void;
}

/**
 * Runs `run` when the JS thread is idle, which is what RN recommends in place
 * of the deprecated `InteractionManager.runAfterInteractions` (in RN 0.86
 * a stub that only defers to `setImmediate`). Paseo's native runtime and
 * Chromium have `requestIdleCallback`; Safari does not, so a zero timeout
 * stands in there.
 */
export function afterIdle(run: () => void, scope: IdleGlobals = globalThis as IdleGlobals): { cancel(): void } {
  const request = scope.requestIdleCallback;
  const cancelIdle = scope.cancelIdleCallback;
  if (typeof request === "function") {
    const handle = request.call(scope, () => run(), { timeout: IDLE_TIMEOUT_MS });
    return { cancel: () => { if (typeof cancelIdle === "function") cancelIdle.call(scope, handle); } };
  }
  const handle = setTimeout(run, 0);
  return { cancel: () => clearTimeout(handle) };
}

// Opening the board or settings cancels this warm-up and requests the code immediately.
export function afterStartup(run: () => void): () => void {
  let idle: { cancel(): void } | undefined;
  const timer = setTimeout(() => { idle = afterIdle(run); }, 4_000);
  return () => {
    clearTimeout(timer);
    idle?.cancel();
  };
}
