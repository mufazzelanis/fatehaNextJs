import { parseDevice } from "@/lib/device";

/** Device identification (device ID + fingerprint) shared by the browser tag, the proxy and the order actions (client-safe). */
export const DEVICE_COOKIE = "fb_did";
export const DEVICE_FP_COOKIE = "fb_dfp";
export const DEVICE_STORE_KEY = "fb_did";

/** Device ID: "d" + 24 random base-36 chars. Fingerprint: 32 hex chars. Anything else from a cookie is ignored. */
export const DEVICE_ID_RE = /^d[a-z0-9]{24}$/;
export const DEVICE_FP_RE = /^[a-f0-9]{32}$/;

export const cleanDeviceId = (v: string | null | undefined) => (v && DEVICE_ID_RE.test(v) ? v : null);
export const cleanDeviceFp = (v: string | null | undefined) => (v && DEVICE_FP_RE.test(v) ? v : null);

/** Short code an admin can read/compare, e.g. "D-4F7K-2M9Q". */
export const deviceCode = (v: string) => `${v.startsWith("d") ? "D" : "F"}-${v.slice(1, 5).toUpperCase()}-${v.slice(5, 9).toUpperCase()}`;

/** Human label from a user agent: "SM-A515F · Android 13 · Chrome" (the model only when the browser still sends it). */
export function deviceLabel(ua: string | null | undefined): string {
  const d = parseDevice(ua);
  if (!d) return "Unknown device";
  const model = ua ? /Android[^;)]*;\s*(?:wv\)\s*)?([^;)]+?)(?:\s+Build\/[^;)]*)?\)/.exec(ua)?.[1]?.trim() : "";
  const parts = [model && model !== "K" && !/^Linux/.test(model) ? model : "", d.os, d.browser];
  return parts.filter(Boolean).join(" · ").slice(0, 120) || "Unknown device";
}
