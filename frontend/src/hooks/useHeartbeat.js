import { useEffect, useState } from 'react';

const POLL_MS = 10000;
const TIMEOUT_MS = 4000;

/**
 * Polls GET /api/v1/health every 10 seconds with a 4-second timeout.
 * Returns { state: 'checking' | 'up' | 'degraded' | 'down', hostname, latencyMs, statusCode }.
 * Never throws and stops polling on unmount.
 */
export function useHeartbeat() {
  const [status, setStatus] = useState({
    state: 'checking',
    hostname: null,
    latencyMs: null,
    statusCode: null,
  });

  useEffect(() => {
    let cancelled = false;
    let timerId = null;
    let activeController = null;

    async function check() {
      if (cancelled) return;
      const controller = new AbortController();
      activeController = controller;
      const timeoutId = window.setTimeout(() => controller.abort(), TIMEOUT_MS);
      const started = performance.now();

      try {
        const res = await fetch('/api/v1/health', {
          method: 'GET',
          credentials: 'same-origin',
          cache: 'no-store',
          signal: controller.signal,
        });
        window.clearTimeout(timeoutId);
        if (cancelled) return;

        const latencyMs = Math.max(1, Math.round(performance.now() - started));

        if (!res.ok) {
          setStatus({
            state: 'down',
            hostname: null,
            latencyMs: null,
            statusCode: res.status,
          });
          return;
        }

        let json = null;
        try {
          json = await res.json();
        } catch {
          if (!cancelled) {
            setStatus({
              state: 'down',
              hostname: null,
              latencyMs: null,
              statusCode: res.status,
            });
          }
          return;
        }

        if (cancelled) return;

        if (!json?.ok || !json?.data) {
          setStatus({
            state: 'down',
            hostname: null,
            latencyMs: null,
            statusCode: res.status,
          });
          return;
        }

        if (json.data.db_reachable === false) {
          setStatus({
            state: 'degraded',
            hostname: json.data.hostname || null,
            latencyMs,
            statusCode: res.status,
          });
          return;
        }

        setStatus({
          state: 'up',
          hostname: json.data.hostname || 'server',
          latencyMs,
          statusCode: res.status,
        });
      } catch {
        window.clearTimeout(timeoutId);
        if (!cancelled) {
          setStatus({
            state: 'down',
            hostname: null,
            latencyMs: null,
            statusCode: null,
          });
        }
      }
    }

    check();
    timerId = window.setInterval(check, POLL_MS);

    return () => {
      cancelled = true;
      window.clearInterval(timerId);
      if (activeController) activeController.abort();
    };
  }, []);

  return status;
}
