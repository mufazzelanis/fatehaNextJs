import Link from "next/link";
import { Suspense } from "react";
import { headers } from "next/headers";
import { requirePermission } from "@/lib/auth";
import { clientIpFrom } from "@/lib/client-ip";
import { dateTime } from "@/lib/format";
import { blockedIpStats, listBlockedIps } from "@/lib/ip-block";
import { SCOPE_LABEL } from "@/lib/ip-block-shared";
import { clearExpiredIps, setIpScope, unblockIp } from "@/app/actions/ip-block";
import { PageHeader, PanelSkeleton } from "@/components/admin/ui";
import { BlockIpForm } from "./block-form";
import { DevicesView, groupDevices } from "./devices-view";
import { listBlockedDevices } from "@/lib/device-block";

export const metadata = { title: "IP & Device Block" };

export default function IpBlockRoute(props: PageProps<"/admin/ip-block">) {
  return (
    <Suspense fallback={<PanelSkeleton rows={8} />}>
      <IpBlock {...props} />
    </Suspense>
  );
}

const FILTERS = [
  { key: "", label: "All" },
  { key: "site", label: "Whole site" },
  { key: "order", label: "Orders only" },
] as const;

async function IpBlock({ searchParams }: PageProps<"/admin/ip-block">) {
  await requirePermission("customers.block");
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 64) : "";
  const scope = typeof sp.scope === "string" && ["site", "order"].includes(sp.scope) ? sp.scope : "";
  const devicesView = sp.view === "devices";
  const [list, stats, h, devices] = await Promise.all([
    devicesView ? Promise.resolve([]) : listBlockedIps({ q, scope }), blockedIpStats(), headers(), listBlockedDevices(devicesView ? q : ""),
  ]);
  const myIp = clientIpFrom(h);
  const href = (p: Record<string, string>) => {
    const s = new URLSearchParams(Object.entries({ q, scope, ...p }).filter(([, v]) => v));
    return `/admin/ip-block${s.size ? `?${s}` : ""}`;
  };

  return (
    <>
      <PageHeader title="IP & Device Block" description="Stop an IP address or a device from ordering, or from opening the site at all (also when they come from a Facebook ad)." />

      <div className="mb-5 flex gap-1 border-b border-slate-200 text-sm font-medium">
        {[
          { key: "", label: "IP addresses", count: stats.total },
          { key: "devices", label: "Devices", count: groupDevices(devices).length },
        ].map((t) => (
          <Link key={t.key} href={t.key ? "/admin/ip-block?view=devices" : "/admin/ip-block"}
            className={`-mb-px flex items-center gap-2 border-b-2 px-4 py-2 ${(t.key === "devices") === devicesView ? "border-brand-600 text-slate-900" : "border-transparent text-slate-500 hover:text-slate-800"}`}>
            {t.label}<span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">{t.count}</span>
          </Link>
        ))}
      </div>

      {devicesView ? <DevicesView devices={devices} q={q} /> : <>

      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: "Blocked IPs", value: stats.total, tone: "text-slate-900" },
          { label: "Whole site", value: stats.site, tone: "text-rose-700" },
          { label: "Orders only", value: stats.orders, tone: "text-amber-700" },
          { label: "Refused visits", value: stats.hits, tone: "text-slate-900" },
        ].map((s) => (
          <div key={s.label} className="a-card p-4">
            <p className="text-xs text-slate-500">{s.label}</p>
            <p className={`mt-1 text-2xl font-semibold tabular-nums ${s.tone}`}>{s.value.toLocaleString("en-US")}</p>
          </div>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-[22rem_1fr]">
        <div className="space-y-4">
          <section className="a-card p-5">
            <h2 className="mb-4 font-medium text-slate-900">Block an IP</h2>
            <BlockIpForm myIp={myIp} />
          </section>
          <section className="a-card space-y-2 p-5 text-xs leading-relaxed text-slate-600">
            <h2 className="text-sm font-medium text-slate-900">Good to know</h2>
            <p>• Find a customer&apos;s IP on their order page (Technical box) — you can block it right there.</p>
            <p>• <b>Orders only</b>: they can browse but can&apos;t place an order on the shop or any landing page.</p>
            <p>• <b>Whole site</b>: every page (shop, landing, combo, reviews, guides) shows “not available”. Facebook still shows them your ads — that is Facebook&apos;s side — but clicking leads nowhere.</p>
            <p>• Mobile-data IPs (Grameenphone, Robi, Banglalink…) are shared and change, so keep whole-site blocks short there.</p>
            <p>• The admin panel is never blocked, so you can&apos;t lock yourself out.</p>
            {myIp && <p className="pt-1 text-slate-500">Your IP now: <span className="font-mono text-slate-800">{myIp}</span></p>}
            <p className="pt-1"><Link href="/admin/settings" className="text-brand-700 hover:underline">Automatic block after a cancelled order → General Settings</Link></p>
          </section>
        </div>

        <section className="a-card min-w-0 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex gap-1 rounded-lg bg-slate-100 p-1 text-xs font-medium">
              {FILTERS.map((f) => (
                <Link key={f.key} href={href({ scope: f.key })}
                  className={`rounded-md px-3 py-1.5 ${scope === f.key ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"}`}>
                  {f.label}
                </Link>
              ))}
            </div>
            <form className="flex gap-2" action="/admin/ip-block">
              {scope && <input type="hidden" name="scope" value={scope} />}
              <input name="q" defaultValue={q} placeholder="Search IP or reason" className="a-input w-44 font-sans" />
              <button className="a-btn">Search</button>
            </form>
          </div>

          <ul className="mt-4 divide-y divide-slate-100">
            {list.length === 0 && <li className="py-8 text-center text-sm text-slate-400">{q || scope ? "No blocked IP matches." : "No blocked IPs."}</li>}
            {list.map((b) => {
              const site = b.scope === "site";
              return (
                <li key={b.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-medium text-slate-900">{b.ip}</span>
                      <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${site ? "bg-rose-100 text-rose-700" : "bg-amber-100 text-amber-800"}`}>
                        {site ? "⛔ Whole site" : "🛒 Orders only"}
                      </span>
                      {b.source !== "manual" && <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-600" title={b.source === "device" ? "Added because a blocked device used this IP" : "Added when an order was cancelled"}>{b.source === "device" ? "From device" : "Auto"}</span>}
                      {myIp === b.ip && <span className="rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-sky-700">Your IP</span>}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {b.order_id ? <Link href={`/admin/orders/${b.order_id}`} className="text-brand-700 hover:underline">{b.reason || "From an order"}</Link> : b.reason || "No reason given"}
                      {" · "}{b.expires_at ? `until ${dateTime(b.expires_at)}` : "permanent"}
                      {" · "}added {dateTime(b.created_at)}
                    </p>
                    {site && (
                      <p className="mt-0.5 text-xs text-slate-500">
                        {b.hits ? <>Refused <b className="text-slate-700">{b.hits.toLocaleString("en-US")}</b> visit{b.hits === 1 ? "" : "s"}{b.last_hit_at && <> · last {dateTime(b.last_hit_at)}</>}</> : "No visits since blocked"}
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <form action={setIpScope}>
                      <input type="hidden" name="ip" value={b.ip} />
                      <input type="hidden" name="scope" value={site ? "order" : "site"} />
                      <button className="rounded-md px-2 py-1 text-xs font-medium text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50" title={`Change to: ${SCOPE_LABEL[site ? "order" : "site"]}`}>
                        {site ? "Orders only" : "Block whole site"}
                      </button>
                    </form>
                    <form action={unblockIp}>
                      <input type="hidden" name="ip" value={b.ip} />
                      <button className="rounded-md px-2 py-1 text-xs font-medium text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-50">Unblock</button>
                    </form>
                  </div>
                </li>
              );
            })}
          </ul>
          {list.length >= 500 && <p className="mt-2 text-xs text-slate-400">Showing the newest 500 — search to find others.</p>}
          {stats.expired > 0 && (
            <form action={clearExpiredIps} className="mt-4 flex items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-500">
              <span>{stats.expired} block{stats.expired === 1 ? " has" : "s have"} run out (no longer applied).</span>
              <button className="rounded-md px-2 py-1 font-medium text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50">Clear them</button>
            </form>
          )}
        </section>
      </div>
      </>}
    </>
  );
}
