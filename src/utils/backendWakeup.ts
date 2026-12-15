import { getBackendHealthUrl } from '@/config/api';

const KEEP_ALIVE_INTERVAL_MS = 10 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 70 * 1000;
const MAX_RETRIES = 3;
const RETRY_DELAY_MS = 5 * 1000;

let inFlightWakeUp: Promise<boolean> | null = null;
let lastHealthyAt = 0;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

/**
 * Silently ping the backend /api/health endpoint with cold-start retries.
 * Deduplicates concurrent wake-up calls, never aborts on component remount, and never throws.
 */
export function wakeUpBackend(): Promise<boolean> {
  if (inFlightWakeUp) {
    return inFlightWakeUp;
  }

  inFlightWakeUp = (async () => {
    const healthUrl = getBackendHealthUrl();
    console.log('⚡ Waking up backend service:', healthUrl);

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      const attemptController = new AbortController();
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
          console.log('✅ Backend service is active:', healthUrl);
          return true;
        }

        if (attempt < MAX_RETRIES) {
          console.warn(
            `⏳ Backend still waking up (attempt ${attempt + 1}/${MAX_RETRIES + 1}, status ${response.status}), retrying in 5s...`
          );
        }
      } catch (error) {
        if (attempt < MAX_RETRIES) {
          console.warn(
            `⏳ Backend still waking up (attempt ${attempt + 1}/${MAX_RETRIES + 1}), retrying in 5s...`
          );
        } else {
          console.warn('⚠️ Backend wake-up attempts exhausted:', error);
        }
      } finally {
        window.clearTimeout(timeoutId);
      }

      if (attempt < MAX_RETRIES) {
        await sleep(RETRY_DELAY_MS);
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
  void wakeUpBackend();

  const intervalId = window.setInterval(() => {
    if (document.visibilityState === 'visible') {
      void wakeUpBackend();
    }
  }, KEEP_ALIVE_INTERVAL_MS);

  const handleVisibilityChange = () => {
    if (
      document.visibilityState === 'visible' &&
      Date.now() - lastHealthyAt >= KEEP_ALIVE_INTERVAL_MS
    ) {
      void wakeUpBackend();
    }
  };

  document.addEventListener('visibilitychange', handleVisibilityChange);

  return () => {
    window.clearInterval(intervalId);
    document.removeEventListener('visibilitychange', handleVisibilityChange);
  };
}
