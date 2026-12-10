import "server-only";
import { cookies } from "next/headers";
import { execute, query, queryOne } from "@/lib/db";
import { isIpBlocked } from "@/lib/ip-block";
import { cleanDeviceFp, cleanDeviceId, deviceCode, DEVICE_COOKIE, DEVICE_FP_COOKIE } from "@/lib/device-id";

const ACTIVE = "(expires_at IS NULL OR expires_at > NOW())";
/** A blocked device that shows up on a new IP gets that IP blocked from ordering for this long. */
const FOLLOW_IP_DAYS = 7;

/** The device ID and fingerprint this request's browser sent (validated; null when missing). */
export async function requestDevice() {
  const jar = await cookies();
  return { id: cleanDeviceId(jar.get(DEVICE_COOKIE)?.value), fp: cleanDeviceFp(jar.get(DEVICE_FP_COOKIE)?.value) };
}

/**
 * May this visitor place an order? Checks the IP block list and the device block list (any scope — a whole-site
 * block includes orders). A match on the device ID also blocks the IP it is using now, so switching back to a
 * cleared browser on the same connection doesn't help.
 */
export async function orderBlocked(ip: string | null, device: { id: string | null; fp: string | null }): Promise<boolean> {
  if (await isIpBlocked(ip)) return true;
  const keys: [string, string][] = [];
  if (device.id) keys.push(["id", device.id]);
  if (device.fp) keys.push(["fp", device.fp]);
  if (!keys.length) return false;
  const hit = await queryOne<{ id: number; kind: string; value: string; order_id: number | null }>(
    `SELECT id, kind, value, order_id FROM blocked_devices WHERE ${ACTIVE} AND (${keys.map(() => "(kind = ? AND value = ?)").join(" OR ")})
     ORDER BY kind = 'id' DESC LIMIT 1`,
    keys.flat(),
  );
  if (!hit) return false;
  await execute("UPDATE blocked_devices SET hits = hits + 1, last_hit_at = NOW() WHERE id = ?", [hit.id]);
  if (hit.kind === "id" && ip) {
    // INSERT IGNORE: an existing block on this IP (manual or automatic) is left as it is.
    await execute(
      `INSERT IGNORE INTO blocked_ips (ip, reason, source, order_id, scope, expires_at) VALUES (?, ?, 'device', ?, 'order', NOW() + INTERVAL ? DAY)`,
      [ip, `Blocked device ${deviceCode(hit.value)} tried to order from this IP`, hit.order_id, FOLLOW_IP_DAYS],
    );
  }
  return true;
}

export type BlockedDevice = {
  id: number; kind: "id" | "fp"; value: string; scope: "order" | "site"; label: string | null; reason: string | null;
  order_id: number | null; order_no: string | null; hits: number; last_hit_at: Date | null; expires_at: Date | null; created_at: Date;
};

export async function listBlockedDevices(q = "") {
  const where = ["(d.expires_at IS NULL OR d.expires_at > NOW())"];
  const params: string[] = [];
  if (q) { where.push("(d.label LIKE ? OR d.reason LIKE ? OR o.order_no LIKE ? OR o.phone LIKE ?)"); params.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`); }
  return query<BlockedDevice>(
    `SELECT d.*, o.order_no FROM blocked_devices d LEFT JOIN orders o ON o.id = d.order_id
     WHERE ${where.join(" AND ")} ORDER BY d.id DESC LIMIT 500`, params);
}

/** Active blocks on an order's device (by ID and/or fingerprint). */
export async function deviceBlocksFor(deviceId: string | null, fp: string | null) {
  const keys: [string, string][] = [];
  if (deviceId) keys.push(["id", deviceId]);
  if (fp) keys.push(["fp", fp]);
  if (!keys.length) return [];
  return query<BlockedDevice>(
    `SELECT *, NULL AS order_no FROM blocked_devices WHERE ${ACTIVE} AND (${keys.map(() => "(kind = ? AND value = ?)").join(" OR ")})`, keys.flat());
}

/** Other orders from the same device (same device ID, or same fingerprint). */
export async function ordersFromDevice(orderId: number, deviceId: string | null, fp: string | null) {
  if (!deviceId && !fp) return [];
  return query<{ id: number; order_no: string; customer_name: string; phone: string; status: string; ip_address: string | null; total: number; created_at: Date; same_id: number }>(
    `SELECT id, order_no, customer_name, phone, status, ip_address, total, created_at, (? IS NOT NULL AND device_id = ?) AS same_id
     FROM orders WHERE id <> ? AND (${[deviceId && "device_id = ?", fp && "device_fp = ?"].filter(Boolean).join(" OR ")})
     ORDER BY id DESC LIMIT 50`,
    [deviceId, deviceId, orderId, ...[deviceId, fp].filter((v): v is string => !!v)],
  );
}
