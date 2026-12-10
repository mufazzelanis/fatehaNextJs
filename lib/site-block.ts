import { execute, query } from "@/lib/db";

/**
 * Whole-site blocks (IP addresses and device IDs), checked by the proxy on every public request. The lists are kept
 * in memory and re-read every few seconds, so a page view costs a Set lookup, not a database query. Admin changes
 * call `forgetSiteBlocks()` so they apply on the next request.
 * If the database can't be reached the site stays open (fail-open) — a block list must never take the shop down.
 */
const TTL_MS = 15_000;
const HIT_FLUSH_MS = 60_000;

type State = {
  ips: Set<string>; devices: Set<string>; loadedAt: number; loading: Promise<void> | null;
  hits: Map<string, { n: number; flushedAt: number }>;
};
const g = globalThis as unknown as { __siteBlock?: State };
const state: State = (g.__siteBlock ??= { ips: new Set(), devices: new Set(), loadedAt: 0, loading: null, hits: new Map() });
state.devices ??= new Set();

async function load() {
  try {
    const [ips, devices] = await Promise.all([
      query<{ ip: string }>("SELECT ip FROM blocked_ips WHERE scope = 'site' AND (expires_at IS NULL OR expires_at > NOW())"),
      query<{ value: string }>("SELECT value FROM blocked_devices WHERE kind = 'id' AND scope = 'site' AND (expires_at IS NULL OR expires_at > NOW())"),
    ]);
    state.ips = new Set(ips.map((r) => r.ip));
    state.devices = new Set(devices.map((r) => r.value));
  } catch {
    // keep the last good lists
  }
  state.loadedAt = Date.now();
}

async function fresh() {
  if (Date.now() - state.loadedAt > TTL_MS) {
    state.loading ??= load().finally(() => { state.loading = null; });
    await state.loading;
  }
}

/** True when this IP may not open any public page. */
export async function isSiteBlocked(ip: string | null): Promise<boolean> {
  if (!ip) return false;
  await fresh();
  return state.ips.has(ip);
}

/** True when this device ID may not open any public page. */
export async function isDeviceSiteBlocked(deviceId: string | null): Promise<boolean> {
  if (!deviceId) return false;
  await fresh();
  return state.devices.has(deviceId);
}

/** Counts a refused visit (written to the database at most once a minute per IP / device). */
export function recordSiteBlockHit(key: string, kind: "ip" | "device" = "ip") {
  const now = Date.now();
  const mapKey = kind + ":" + key;
  const h = state.hits.get(mapKey) ?? { n: 0, flushedAt: 0 };
  h.n++;
  state.hits.set(mapKey, h);
  if (now - h.flushedAt < HIT_FLUSH_MS) return;
  const n = h.n;
  h.n = 0;
  h.flushedAt = now;
  const sql = kind === "ip"
    ? "UPDATE blocked_ips SET hits = hits + ?, last_hit_at = NOW() WHERE ip = ?"
    : "UPDATE blocked_devices SET hits = hits + ?, last_hit_at = NOW() WHERE kind = 'id' AND value = ?";
  execute(sql, [n, key]).catch(() => {});
  if (state.hits.size > 5000) state.hits.clear();
}

/** Call after any change to blocked_ips / blocked_devices so the proxy re-reads the lists on its next request. */
export function forgetSiteBlocks() {
  state.loadedAt = 0;
}
