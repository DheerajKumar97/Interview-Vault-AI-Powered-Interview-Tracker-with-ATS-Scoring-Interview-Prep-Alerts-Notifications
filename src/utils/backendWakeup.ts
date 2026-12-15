import { getBackendHealthUrl } from '@/config/api';

const KEEP_ALIVE_INTERVAL_MS = 10 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 70 * 1000;
const MAX_RETRIES = 3;
const RETRY_DELAY_MS = 5 * 1000;

let inFlightWakeUp: Promise<boolean> | null = null;
let lastHealthyAt = 0;

function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.resolve();
  }

  return new Promise((resolve) => {
    const timer = window.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);

    const onAbort = () => {
      window.clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      resolve();
    };

    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Silently ping the backend /api/health endpoint with cold-start retries.
 * Deduplicates concurrent wake-up calls and never throws.
 */
export function wakeUpBackend(externalSignal?: AbortSignal): Promise<boolean> {
  if (externalSignal?.aborted) {
    return Promise.resolve(false);
  }

  if (inFlightWakeUp) {
    return inFlightWakeUp;
  }

  inFlightWakeUp = (async () => {
    const healthUrl = getBackendHealthUrl();

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      if (externalSignal?.aborted) {
        return false;
      }

      const attemptController = new AbortController();
      const onExternalAbort = () => attemptController.abort();
      externalSignal?.addEventListener('abort', onExternalAbort, { once: true });

      const timeoutId = window.setTimeout(() => {
        attemptController.abort();
      }, REQUEST_TIMEOUT_MS);

      try {
        const response = await fetch(healthUrl, {
          method: 'GET',
          cache: 'no-store',
          credentials: 'omit',
          signal: attemptController.signal,
        });

        if (response.ok) {
          lastHealthyAt = Date.now();
          return true;
        }

        console.debug(`Backend wake-up returned status ${response.status} (attempt ${attempt + 1})`);
      } catch (error) {
        if (externalSignal?.aborted) {
          return false;
        }
        console.debug(`Backend wake-up attempt ${attempt + 1} failed:`, error);
      } finally {
        window.clearTimeout(timeoutId);
        externalSignal?.removeEventListener('abort', onExternalAbort);
      }

      if (attempt < MAX_RETRIES && !externalSignal?.aborted) {
        await sleepWithAbort(RETRY_DELAY_MS, externalSignal);
      }
    }

    return false;
  })().finally(() => {
    inFlightWakeUp = null;
  });

  return inFlightWakeUp;
}

/**
 * Wake the backend immediately on mount and keep it awake every 10 minutes
 * only while the browser tab is visible.
 */
export function startBackendKeepAlive(): () => void {
  const lifecycleController = new AbortController();

  void wakeUpBackend(lifecycleController.signal);

  const intervalId = window.setInterval(() => {
    if (document.visibilityState === 'visible') {
      void wakeUpBackend(lifecycleController.signal);
    }
  }, KEEP_ALIVE_INTERVAL_MS);

  const handleVisibilityChange = () => {
    if (
      document.visibilityState === 'visible' &&
      Date.now() - lastHealthyAt >= KEEP_ALIVE_INTERVAL_MS
    ) {
      void wakeUpBackend(lifecycleController.signal);
    }
  };

  document.addEventListener('visibilitychange', handleVisibilityChange);

  return () => {
    lifecycleController.abort();
    window.clearInterval(intervalId);
    document.removeEventListener('visibilitychange', handleVisibilityChange);
  };
}
