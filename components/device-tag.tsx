"use client";

import { useEffect } from "react";
import { DEVICE_COOKIE, DEVICE_FP_COOKIE, DEVICE_ID_RE, DEVICE_FP_RE, DEVICE_STORE_KEY } from "@/lib/device-id";

/**
 * Gives this browser a device ID and a fingerprint so an admin can block a device that keeps changing its IP.
 * The ID is kept in three places (cookie, localStorage, IndexedDB): clearing one restores it from another.
 * Both go to the server as cookies, so orders and the proxy can read them. Nothing here is sent anywhere else.
 */
const YEAR = 400 * 86_400;
const setCookie = (k: string, v: string) => {
  document.cookie = `${k}=${v}; path=/; max-age=${YEAR}; samesite=lax${location.protocol === "https:" ? "; secure" : ""}`;
};
const getCookie = (k: string) => document.cookie.split("; ").find((c) => c.startsWith(k + "="))?.slice(k.length + 1) ?? null;

function idb<T>(run: (store: IDBObjectStore) => IDBRequest<T>, mode: IDBTransactionMode): Promise<T | null> {
  return new Promise((resolve) => {
    try {
      const open = indexedDB.open("fb_device", 1);
      open.onupgradeneeded = () => open.result.createObjectStore("kv");
      open.onerror = () => resolve(null);
      open.onsuccess = () => {
        try {
          const req = run(open.result.transaction("kv", mode).objectStore("kv"));
          req.onsuccess = () => { resolve(req.result ?? null); open.result.close(); };
          req.onerror = () => { resolve(null); open.result.close(); };
        } catch { resolve(null); }
      };
    } catch { resolve(null); }
  });
}

function newId() {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return "d" + Array.from(bytes, (b) => (b % 36).toString(36)).join("");
}

function canvasPrint() {
  try {
    const c = document.createElement("canvas");
    c.width = 240; c.height = 60;
    const g = c.getContext("2d");
    if (!g) return "";
    g.textBaseline = "top"; g.font = "16px Arial"; g.fillStyle = "#f60"; g.fillRect(100, 1, 62, 20);
    g.fillStyle = "#069"; g.fillText("FatehaBD ১২৩ Ωж", 2, 15);
    g.fillStyle = "rgba(102,204,0,0.7)"; g.fillText("FatehaBD ১২৩ Ωж", 4, 17);
    return c.toDataURL();
  } catch { return ""; }
}

function gpu() {
  try {
    const gl = document.createElement("canvas").getContext("webgl") as WebGLRenderingContext | null;
    if (!gl) return "";
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    return ext ? `${gl.getParameter(ext.UNMASKED_VENDOR_WEBGL)}|${gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)}` : String(gl.getParameter(gl.RENDERER));
  } catch { return ""; }
}

/** Traits that stay the same when cookies are cleared or in incognito (not the browser version — it updates). */
async function fingerprint() {
  const n = navigator as Navigator & { deviceMemory?: number };
  const s = screen;
  const traits = [
    n.platform, n.hardwareConcurrency, n.deviceMemory ?? "", n.maxTouchPoints, n.languages?.join(",") ?? n.language,
    `${Math.min(s.width, s.height)}x${Math.max(s.width, s.height)}`, s.colorDepth, devicePixelRatio,
    Intl.DateTimeFormat().resolvedOptions().timeZone, gpu(), canvasPrint(),
  ].join("~");
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(traits));
  return Array.from(new Uint8Array(hash).slice(0, 16), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function DeviceTag() {
  useEffect(() => {
    (async () => {
      const fromCookie = getCookie(DEVICE_COOKIE);
      let fromLocal: string | null = null;
      try { fromLocal = localStorage.getItem(DEVICE_STORE_KEY); } catch {}
      const fromIdb = await idb<string>((s) => s.get("id"), "readonly");
      const id = [fromCookie, fromLocal, fromIdb].find((v) => v && DEVICE_ID_RE.test(v)) ?? newId();

      if (fromLocal !== id) try { localStorage.setItem(DEVICE_STORE_KEY, id); } catch {}
      if (fromIdb !== id) await idb((s) => s.put(id, "id"), "readwrite");
      if (fromCookie !== id) setCookie(DEVICE_COOKIE, id);

      if (window.isSecureContext && crypto.subtle) {
        const fp = await fingerprint().catch(() => "");
        if (DEVICE_FP_RE.test(fp) && getCookie(DEVICE_FP_COOKIE) !== fp) setCookie(DEVICE_FP_COOKIE, fp);
      }

      // The cookie had been cleared but the ID came back from storage: if that device is blocked, show the block page now.
      if (fromCookie !== id && (fromLocal === id || fromIdb === id)) {
        const r = await fetch(location.href, { method: "HEAD", cache: "no-store" }).catch(() => null);
        if (r?.status === 403) location.reload();
      }
    })();
  }, []);
  return null;
}
