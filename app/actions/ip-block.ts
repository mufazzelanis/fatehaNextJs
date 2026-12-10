"use server";

import { headers } from "next/headers";
import { refresh } from "next/cache";
import { execute, queryOne } from "@/lib/db";
import { adminWith, DENIED, requirePermission } from "@/lib/auth";
import { logActivity } from "@/lib/activity";
import { clientIpFrom } from "@/lib/client-ip";
import { forgetSiteBlocks } from "@/lib/site-block";
import { isBlockScope, SCOPE_LABEL, type BlockScope } from "@/lib/ip-block-shared";
import { deviceCode, deviceLabel } from "@/lib/device-id";
import type { ActionState } from "@/lib/action-state";

const IP_RE = /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)$|^(?=.*:)[0-9a-fA-F:.]{2,45}$/;
const actorOf = (a: { id: number; name: string }) => ({ id: a.id, name: a.name });
const forTime = (days: number) => (days ? ` for ${days} day(s)` : " permanently");

function changed() {
  forgetSiteBlocks();
  refresh();
}

/** Admin → IP Block: block an IP by hand. A manual block is never overwritten by an automatic one. */
export async function blockIp(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const admin = await adminWith("customers.block");
  if (!admin) return DENIED;
  const ip = String(formData.get("ip") ?? "").trim();
  const reason = String(formData.get("reason") ?? "").trim().slice(0, 300) || null;
  const days = Math.min(Math.max(Math.round(Number(formData.get("days")) || 0), 0), 3650);
  const scope = String(formData.get("scope") ?? "order");
  if (!IP_RE.test(ip)) return { error: "Enter a valid IP address, e.g. 103.88.12.40", fieldErrors: { ip: "Not a valid IP address" } };
  if (!isBlockScope(scope)) return { error: "Choose what to block" };
  const mine = clientIpFrom(await headers());
  await execute(
    `INSERT INTO blocked_ips (ip, reason, source, order_id, scope, expires_at) VALUES (?, ?, 'manual', NULL, ?, ${days ? "NOW() + INTERVAL ? DAY" : "NULL"})
     ON DUPLICATE KEY UPDATE reason = VALUES(reason), source = 'manual', scope = VALUES(scope), expires_at = VALUES(expires_at), created_at = NOW()`,
    days ? [ip, reason, scope, days] : [ip, reason, scope],
  );
  await logActivity({
    actor: actorOf(admin), action: "ip.blocked", module: "customers", entityType: "ip", entityId: ip,
    description: `Blocked IP ${ip} (${SCOPE_LABEL[scope]})${forTime(days)}${reason ? ` — ${reason}` : ""}`,
  });
  changed();
  return {
    ok: true,
    message: ip === mine
      ? `${ip} blocked — note: this is your own IP. The admin panel stays open, but you won't see the shop from this network.`
      : `${ip} blocked (${SCOPE_LABEL[scope]})`,
  };
}

/** Block buttons on an order page: blocks the IP the order came from, permanently. */
export async function blockOrderIp(formData: FormData) {
  const admin = await requirePermission("customers.block");
  const scope = String(formData.get("scope") ?? "order");
  if (!isBlockScope(scope)) return;
  const order = await queryOne<{ id: number; order_no: string; ip_address: string | null }>(
    "SELECT id, order_no, ip_address FROM orders WHERE id = ?", [Number(formData.get("id"))]);
  if (!order?.ip_address) return;
  await execute(
    `INSERT INTO blocked_ips (ip, reason, source, order_id, scope, expires_at) VALUES (?, ?, 'manual', ?, ?, NULL)
     ON DUPLICATE KEY UPDATE reason = VALUES(reason), source = 'manual', order_id = VALUES(order_id), scope = VALUES(scope), expires_at = NULL`,
    [order.ip_address, `Blocked from order #${order.order_no}`, order.id, scope],
  );
  await logActivity({
    actor: actorOf(admin), action: "ip.blocked", module: "orders", entityType: "order", entityId: order.id,
    description: `Blocked IP ${order.ip_address} of order #${order.order_no} (${SCOPE_LABEL[scope]})`,
  });
  changed();
}

/** Switch an existing block between "orders only" and "whole site". The block becomes manual, so it isn't lifted automatically. */
export async function setIpScope(formData: FormData) {
  const admin = await requirePermission("customers.block");
  const ip = String(formData.get("ip") ?? "").trim();
  const scope = String(formData.get("scope") ?? "") as BlockScope;
  if (!IP_RE.test(ip) || !isBlockScope(scope)) return;
  await execute("UPDATE blocked_ips SET scope = ?, source = 'manual' WHERE ip = ?", [scope, ip]);
  await logActivity({ actor: actorOf(admin), action: "ip.blocked", module: "customers", entityType: "ip", entityId: ip, description: `IP ${ip} now: ${SCOPE_LABEL[scope]}` });
  changed();
}

export async function unblockIp(formData: FormData) {
  const admin = await requirePermission("customers.block");
  const ip = String(formData.get("ip") ?? "").trim();
  if (!IP_RE.test(ip)) return;
  await execute("DELETE FROM blocked_ips WHERE ip = ?", [ip]);
  await logActivity({ actor: actorOf(admin), action: "ip.unblocked", module: "customers", entityType: "ip", entityId: ip, description: `Unblocked IP ${ip}` });
  changed();
}

/** Remove every block that has already run out (they no longer apply; this just tidies the list). */
export async function clearExpiredIps() {
  await requirePermission("customers.block");
  await execute("DELETE FROM blocked_ips WHERE expires_at IS NOT NULL AND expires_at <= NOW()");
  await execute("DELETE FROM blocked_devices WHERE expires_at IS NOT NULL AND expires_at <= NOW()");
  changed();
}

/**
 * "Block device" on an order page. The device ID is blocked with the chosen scope; the fingerprint (which identical
 * phones can share) only ever blocks orders, and only for 90 days.
 */
export async function blockOrderDevice(formData: FormData) {
  const admin = await requirePermission("customers.block");
  const scope = String(formData.get("scope") ?? "order");
  if (!isBlockScope(scope)) return;
  const order = await queryOne<{ id: number; order_no: string; device_id: string | null; device_fp: string | null; user_agent: string | null }>(
    "SELECT id, order_no, device_id, device_fp, user_agent FROM orders WHERE id = ?", [Number(formData.get("id"))]);
  if (!order || (!order.device_id && !order.device_fp)) return;
  const label = deviceLabel(order.user_agent);
  const reason = `Blocked from order #${order.order_no}`;
  if (order.device_id) {
    await execute(
      `INSERT INTO blocked_devices (kind, value, scope, label, reason, order_id, expires_at) VALUES ('id', ?, ?, ?, ?, ?, NULL)
       ON DUPLICATE KEY UPDATE scope = VALUES(scope), label = VALUES(label), reason = VALUES(reason), order_id = VALUES(order_id), expires_at = NULL`,
      [order.device_id, scope, label, reason, order.id],
    );
  }
  if (order.device_fp) {
    await execute(
      `INSERT INTO blocked_devices (kind, value, scope, label, reason, order_id, expires_at) VALUES ('fp', ?, 'order', ?, ?, ?, NOW() + INTERVAL 90 DAY)
       ON DUPLICATE KEY UPDATE label = VALUES(label), reason = VALUES(reason), order_id = VALUES(order_id), expires_at = VALUES(expires_at)`,
      [order.device_fp, label, reason, order.id],
    );
  }
  await logActivity({
    actor: actorOf(admin), action: "device.blocked", module: "orders", entityType: "order", entityId: order.id,
    description: `Blocked the device of order #${order.order_no} (${label}, ${SCOPE_LABEL[scope]})`,
  });
  changed();
}

/** Switch a blocked device ID between "orders only" and "whole site" (fingerprints stay orders-only). */
export async function setDeviceScope(formData: FormData) {
  const admin = await requirePermission("customers.block");
  const id = Number(formData.get("id"));
  const scope = String(formData.get("scope") ?? "");
  if (!id || !isBlockScope(scope)) return;
  const row = await queryOne<{ value: string }>("SELECT value FROM blocked_devices WHERE id = ? AND kind = 'id'", [id]);
  if (!row) return;
  await execute("UPDATE blocked_devices SET scope = ? WHERE id = ?", [scope, id]);
  await logActivity({ actor: actorOf(admin), action: "device.blocked", module: "customers", entityType: "device", entityId: id, description: `Device ${deviceCode(row.value)} now: ${SCOPE_LABEL[scope]}` });
  changed();
}

/** Unblock one device entry, or (with `order`) everything blocked for that order's device. */
export async function unblockDevice(formData: FormData) {
  const admin = await requirePermission("customers.block");
  const orderId = Number(formData.get("order"));
  if (orderId) {
    const o = await queryOne<{ order_no: string; device_id: string | null; device_fp: string | null }>("SELECT order_no, device_id, device_fp FROM orders WHERE id = ?", [orderId]);
    if (!o) return;
    await execute("DELETE FROM blocked_devices WHERE (kind = 'id' AND value = ?) OR (kind = 'fp' AND value = ?)", [o.device_id ?? "", o.device_fp ?? ""]);
    await logActivity({ actor: actorOf(admin), action: "device.unblocked", module: "orders", entityType: "order", entityId: orderId, description: `Unblocked the device of order #${o.order_no}` });
  } else {
    const id = Number(formData.get("id"));
    const row = await queryOne<{ value: string }>("SELECT value FROM blocked_devices WHERE id = ?", [id]);
    if (!row) return;
    await execute("DELETE FROM blocked_devices WHERE id = ?", [id]);
    await logActivity({ actor: actorOf(admin), action: "device.unblocked", module: "customers", entityType: "device", entityId: id, description: `Unblocked device ${deviceCode(row.value)}` });
  }
  changed();
}
