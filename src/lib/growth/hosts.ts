/**
 * Host classification shared by the proxy and the server. No DB access here:
 * the proxy only decides whether a request is for a store domain; the page
 * then looks the host up.
 */

const IP = /^(\d{1,3}\.){3}\d{1,3}$|^\[?[0-9a-f:]+\]?$/i;

export function hostOnly(host: string | null | undefined): string {
  return (host ?? "").toLowerCase().replace(/:\d+$/, "");
}

/** Hosts that serve the builder itself. */
export function appHosts(env: Record<string, string | undefined> = process.env): string[] {
  const list = (env.APP_HOSTS ?? "").split(",").map((h) => h.trim().toLowerCase()).filter(Boolean);
  for (const u of [env.BETTER_AUTH_URL, env.NEXT_PUBLIC_APP_URL]) {
    try {
      if (u) list.push(new URL(u).hostname.toLowerCase());
    } catch {
      /* ignore */
    }
  }
  return list;
}

/**
 * True when the request host is a store's subdomain or custom domain. Without
 * any configured app host we never guess, so a fresh deploy keeps working.
 */
export function isStoreHost(rawHost: string | null | undefined, env: Record<string, string | undefined> = process.env): boolean {
  const host = hostOnly(rawHost);
  const apps = appHosts(env);
  if (!host || apps.length === 0 || apps.includes(host)) return false;
  if (host === "localhost" || IP.test(host) || !host.includes(".")) return false;
  if (host === "healthcheck.railway.app") return false;
  return true;
}
