import { NextResponse, type NextRequest } from "next/server";
import { jwtVerify } from "jose";
import { clientIpFrom } from "@/lib/client-ip";
import { isDeviceSiteBlocked, isSiteBlocked, recordSiteBlockHit } from "@/lib/site-block";
import { cleanDeviceId, DEVICE_COOKIE } from "@/lib/device-id";

// Optimistic redirects only — every page and action re-verifies the session against the database.
const key = new TextEncoder().encode(process.env.SESSION_SECRET ?? "");

async function hasSession(request: NextRequest, cookie: string, role: string) {
  const token = request.cookies.get(cookie)?.value;
  if (!token) return false;
  try {
    const { payload } = await jwtVerify(token, key, { algorithms: ["HS256"] });
    return payload.role === role;
  } catch {
    return false;
  }
}

export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  // Admin → IP Block: a "whole site" block refuses every public page. The admin panel always stays open,
  // so an admin can never lock themselves out.
  if (!pathname.startsWith("/admin")) {
    const ip = clientIpFrom(request.headers);
    if (ip && (await isSiteBlocked(ip))) {
      recordSiteBlockHit(ip);
      return blockedResponse();
    }
    // Same for a blocked device, whatever IP it comes from now.
    const device = cleanDeviceId(request.cookies.get(DEVICE_COOKIE)?.value);
    if (device && (await isDeviceSiteBlocked(device))) {
      recordSiteBlockHit(device, "device");
      return blockedResponse();
    }
  }

  if (pathname.startsWith("/admin")) {
    const loggedIn = await hasSession(request, "fb_admin_session", "admin");
    // The login page itself checks the database: a token for a disabled/deleted account must not bounce back to /admin.
    // Sign-in, code, forgot-password and reset pages are public.
    if (pathname === "/admin/login" || pathname.startsWith("/admin/login/")) return NextResponse.next();
    if (!loggedIn) {
      const url = new URL("/admin/login", request.url);
      url.searchParams.set("next", pathname + search);
      return NextResponse.redirect(url);
    }
  }

  if (pathname.startsWith("/account")) {
    const loggedIn = await hasSession(request, "fb_user_session", "customer");
    const isAuthPage = ["/account/login", "/account/register", "/account/forgot", "/account/verify"].includes(pathname);
    if (isAuthPage) return NextResponse.next();
    if (!loggedIn) {
      const url = new URL("/account/login", request.url);
      url.searchParams.set("next", pathname);
      return NextResponse.redirect(url);
    }
  }

  return NextResponse.next();
}

const BLOCKED_HTML = `<!DOCTYPE html><html lang="bn"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>সাইটটি উপলব্ধ নয়</title></head>
<body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f8fafc;font-family:system-ui,-apple-system,sans-serif;color:#334155">
<div style="max-width:26rem;margin:1.5rem;padding:2rem;background:#fff;border-radius:1rem;box-shadow:0 1px 3px rgba(0,0,0,.08);text-align:center">
<div style="font-size:2.5rem">🔒</div>
<h1 style="font-size:1.25rem;margin:.75rem 0 .5rem;color:#0f172a">এই মুহূর্তে সাইটটি আপনার জন্য উপলব্ধ নয়</h1>
<p style="margin:0;font-size:.95rem;line-height:1.6">This site is not available from your network right now.</p>
</div></body></html>`;

function blockedResponse() {
  return new NextResponse(BLOCKED_HTML, {
    status: 403,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" },
  });
}

export const config = {
  // Every page except build assets, uploaded media and static files. The review upload API is skipped so large
  // videos aren't buffered by the proxy — that route checks the block itself.
  matcher: ["/((?!_next/static|_next/image|media/|api/reviews|favicon\\.ico|.*\\.(?:png|jpg|jpeg|gif|webp|svg|ico|txt|xml|webmanifest)$).*)"],
};
