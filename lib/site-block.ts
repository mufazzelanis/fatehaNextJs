import { execute, query } from "@/lib/db";

/**
 * Site-wide IP blocks, checked by the proxy on every public request. The list is kept in memory and re-read
 * every few seconds, so a page view costs a Set lookup, not a database query. Admin changes call
 * `forgetSiteBlocks()` so they apply on the next request.
 * If the database can't be reached the site stays open (fail-open) — a block list must never take the shop down.
 */
const TTL_MS = 15_000;
const HIT_FLUSH_MS = 60_000;

type State = { ips: Set<string>; loadedAt: number; loading: Promise<void> | null; hits: Map<string, { n: number; flushedAt: number }> };
const g = globalThis as unknown as { __siteBlock?: State };
const state: State = (g.__siteBlock ??= { ips: new Set(), loadedAt: 0, loading: null, hits: new Map() });

async function load() {
  try {
    const rows = await query<{ ip: string }>(
      "SELECT ip FROM blocked_ips WHERE scope = 'site' AND (expires_at IS NULL OR expires_at > NOW())");
    state.ips = new Set(rows.map((r) => r.ip));
  } catch {
    // keep the last good list
  }
  state.loadedAt = Date.now();
}

/** True when this IP may not open any public page. */
export async function isSiteBlocked(ip: string | null): Promise<boolean> {
  if (!ip) return false;
  if (Date.now() - state.loadedAt > TTL_MS) {
    state.loading ??= load().finally(() => { state.loading = null; });
    await state.loading;
  }
  return state.ips.has(ip);
}

/** Counts a refused visit (written to the database at most once a minute per IP). */
export function recordSiteBlockHit(ip: string) {
  const now = Date.now();
  const h = state.hits.get(ip) ?? { n: 0, flushedAt: 0 };
  h.n++;
  state.hits.set(ip, h);
  if (now - h.flushedAt < HIT_FLUSH_MS) return;
  const n = h.n;
  h.n = 0;
  h.flushedAt = now;
  execute("UPDATE blocked_ips SET hits = hits + ?, last_hit_at = NOW() WHERE ip = ?", [n, ip]).catch(() => {});
  if (state.hits.size > 5000) state.hits.clear();
}

/** Call after any change to blocked_ips so the proxy re-reads the list on its next request. */
export function forgetSiteBlocks() {
  state.loadedAt = 0;
}
