/**
 * Periodic self-ping helper to keep free-tier hosts (e.g. Render) warm
 * by hitting the public /health endpoint before the inactivity sleep window.
 */
export function startKeepAlive(baseUrl: string | undefined, intervalMs: number): () => void {
  if (!baseUrl) {
    return () => undefined;
  }

  const targetUrl = `${baseUrl.replace(/\/+$/, '')}/health`;
  const minutes = Math.round(intervalMs / 60_000);
  console.log(`[Cedar] Keep-alive enabled: pinging ${targetUrl} every ${minutes}m`);

  const ping = async () => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10_000);
    try {
      const res = await fetch(targetUrl, { signal: controller.signal });
      if (!res.ok) {
        console.warn(`[Cedar] Keep-alive ping returned HTTP ${res.status}`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`[Cedar] Keep-alive ping failed: ${msg}`);
    } finally {
      clearTimeout(timeout);
    }
  };

  const timer = setInterval(() => void ping(), intervalMs);
  timer.unref();

  return () => clearInterval(timer);
}
