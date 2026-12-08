"use server";

import { headers } from "next/headers";
import { refresh } from "next/cache";
import { execute, queryOne } from "@/lib/db";
import { adminWith, DENIED, requirePermission } from "@/lib/auth";
import { logActivity } from "@/lib/activity";
import { clientIpFrom } from "@/lib/client-ip";
import { forgetSiteBlocks } from "@/lib/site-block";
import { isBlockScope, SCOPE_LABEL, type BlockScope } from "@/lib/ip-block-shared";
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
  changed();
}
