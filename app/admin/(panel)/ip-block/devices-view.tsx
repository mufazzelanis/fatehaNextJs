import Link from "next/link";
import { dateTime } from "@/lib/format";
import { deviceCode } from "@/lib/device-id";
import type { BlockedDevice } from "@/lib/device-block";
import { setDeviceScope, unblockDevice } from "@/app/actions/ip-block";

/** One blocked device = its ID entry and/or fingerprint entry, blocked together from the same order. */
export function groupDevices(devices: BlockedDevice[]) {
  const groups = new Map<string, { id?: BlockedDevice; fp?: BlockedDevice }>();
  for (const d of devices) {
    const key = d.order_id ? `o${d.order_id}` : `d${d.id}`;
    const g = groups.get(key) ?? {};
    g[d.kind] = d;
    groups.set(key, g);
  }
  return [...groups.values()];
}

export function DevicesView({ devices, q }: { devices: BlockedDevice[]; q: string }) {
  const groups = groupDevices(devices);
  const btn = "rounded-md px-2 py-1 text-xs font-medium ring-1";
  return (
    <div className="grid gap-6 lg:grid-cols-[22rem_1fr]">
      <section className="a-card h-fit space-y-2 p-5 text-xs leading-relaxed text-slate-600">
        <h2 className="text-sm font-medium text-slate-900">How to block a device</h2>
        <p>1. Open a fake order (Orders → the order).</p>
        <p>2. In the <b>Device</b> box you&apos;ll see the phone/browser and every other order it placed — even with other numbers or IPs.</p>
        <p>3. Press <b>Block device orders</b> (can browse, can&apos;t order) or <b>Block device (whole site)</b>.</p>
        <h3 className="pt-2 text-sm font-medium text-slate-900">Good to know</h3>
        <p>• A device is recognised by an ID saved in its browser and by a fingerprint of the phone. Changing IP, mobile data ↔ Wi-Fi or phone number doesn&apos;t help them.</p>
        <p>• If a blocked device tries to order from a new IP, that IP is blocked from ordering too for 7 days (shown as “From device” under IP addresses).</p>
        <p>• The fingerprint can match another phone of the exact same model, so it only ever blocks <b>orders</b>, for 90 days — never the whole site.</p>
        <p>• Another browser or another phone counts as a new device.</p>
      </section>

      <section className="a-card min-w-0 p-5">
        <form className="flex justify-end gap-2" action="/admin/ip-block">
          <input type="hidden" name="view" value="devices" />
          <input name="q" defaultValue={q} placeholder="Search device, order no., phone" className="a-input w-56 font-sans" />
          <button className="a-btn">Search</button>
        </form>
        <ul className="mt-4 divide-y divide-slate-100">
          {groups.length === 0 && <li className="py-8 text-center text-sm text-slate-400">{q ? "No blocked device matches." : "No blocked devices yet — block one from an order page."}</li>}
          {groups.map(({ id, fp }) => {
            const main = (id ?? fp)!;
            const site = id?.scope === "site";
            const hits = (id?.hits ?? 0) + (fp?.hits ?? 0);
            const last = [id?.last_hit_at, fp?.last_hit_at].filter(Boolean).sort((a, b) => +new Date(b!) - +new Date(a!))[0];
            return (
              <li key={main.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-slate-900">{main.label || "Unknown device"}</span>
                    <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${site ? "bg-rose-100 text-rose-700" : "bg-amber-100 text-amber-800"}`}>
                      {site ? "⛔ Whole site" : "🛒 Orders only"}
                    </span>
                  </p>
                  <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                    {id && deviceCode(id.value)}{id && fp && " · "}{fp && <>{deviceCode("f" + fp.value)} <span className="font-sans">(fingerprint, orders only{fp.expires_at ? ` until ${dateTime(fp.expires_at)}` : ""})</span></>}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {main.order_id ? <Link href={`/admin/orders/${main.order_id}`} className="text-brand-700 hover:underline">{main.reason || `Order #${main.order_no}`}</Link> : main.reason || "—"}
                    {" · "}added {dateTime(main.created_at)}
                    {" · "}{hits ? <>refused <b className="text-slate-700">{hits}</b> time{hits === 1 ? "" : "s"}{last && <>, last {dateTime(last)}</>}</> : "not seen since"}
                  </p>
                </div>
                <div className="flex shrink-0 gap-2">
                  {id && (
                    <form action={setDeviceScope}>
                      <input type="hidden" name="id" value={id.id} />
                      <input type="hidden" name="scope" value={site ? "order" : "site"} />
                      <button className={`${btn} text-slate-700 ring-slate-200 hover:bg-slate-50`}>{site ? "Orders only" : "Block whole site"}</button>
                    </form>
                  )}
                  {main.order_id ? (
                    <form action={unblockDevice}>
                      <input type="hidden" name="order" value={main.order_id} />
                      <button className={`${btn} text-emerald-700 ring-emerald-200 hover:bg-emerald-50`}>Unblock</button>
                    </form>
                  ) : (
                    [id, fp].filter(Boolean).map((d) => (
                      <form key={d!.id} action={unblockDevice}>
                        <input type="hidden" name="id" value={d!.id} />
                        <button className={`${btn} text-emerald-700 ring-emerald-200 hover:bg-emerald-50`}>Unblock</button>
                      </form>
                    ))
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
