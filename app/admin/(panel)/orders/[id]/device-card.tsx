import Link from "next/link";
import { dateTime, money, type OrderStatus } from "@/lib/format";
import { deviceCode, deviceLabel } from "@/lib/device-id";
import type { BlockedDevice } from "@/lib/device-block";
import { blockOrderDevice, setDeviceScope, unblockDevice } from "@/app/actions/ip-block";
import { StatusBadge } from "@/components/admin/ui";

type SameOrder = { id: number; order_no: string; customer_name: string; phone: string; status: string; ip_address: string | null; total: number; created_at: Date; same_id: number };

/** Order page: which device placed the order, other orders from it, and block / unblock buttons. */
export function DeviceCard({ order, blocks, same, canBlock }: {
  order: { id: number; device_id: string | null; device_fp: string | null; user_agent: string | null; phone: string; ip_address: string | null };
  blocks: BlockedDevice[]; same: SameOrder[]; canBlock: boolean;
}) {
  const known = !!(order.device_id || order.device_fp);
  const idBlock = blocks.find((b) => b.kind === "id");
  const fpBlock = blocks.find((b) => b.kind === "fp");
  const phones = new Set(same.map((o) => o.phone).concat(order.phone)).size;
  const ips = new Set(same.map((o) => o.ip_address).concat(order.ip_address).filter(Boolean)).size;
  const cancelled = same.filter((o) => o.status === "cancelled").length;
  const suspicious = same.length > 0 && (phones > 1 || cancelled > 0);
  const btn = "rounded-md px-2 py-1 text-[11px] font-medium ring-1";

  return (
    <section className={`a-card p-5 text-sm ${idBlock || fpBlock ? "ring-2 ring-rose-200" : suspicious ? "ring-2 ring-amber-200" : ""}`}>
      <h2 className="flex flex-wrap items-center gap-2 text-sm font-medium text-slate-900">
        Device
        {idBlock && <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">{idBlock.scope === "site" ? "Site blocked" : "Orders blocked"}</span>}
        {!idBlock && fpBlock && <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">Orders blocked (fingerprint)</span>}
      </h2>
      <p className="mt-1 text-slate-700">{deviceLabel(order.user_agent)}</p>
      {known ? (
        <p className="mt-0.5 font-mono text-[11px] text-slate-500">
          {order.device_id && <span title="Device ID kept in the browser">{deviceCode(order.device_id)}</span>}
          {order.device_id && order.device_fp && " · "}
          {order.device_fp && <span title="Fingerprint of the device's traits">{deviceCode("f" + order.device_fp)}</span>}
        </p>
      ) : (
        <p className="mt-1 text-xs text-slate-500">No device information (order placed before device tracking, or with JavaScript off).</p>
      )}

      {same.length > 0 && (
        <div className={`mt-3 rounded-lg p-3 text-xs ${suspicious ? "bg-amber-50 ring-1 ring-amber-200" : "bg-slate-50"}`}>
          <p className="font-medium text-slate-800">
            {suspicious && "⚠ "}{same.length}{same.length >= 50 ? "+" : ""} other order{same.length === 1 ? "" : "s"} from this device
            {" · "}{phones} phone number{phones === 1 ? "" : "s"} · {ips} IP{ips === 1 ? "" : "s"}{cancelled ? ` · ${cancelled} cancelled` : ""}
          </p>
          <ul className="mt-2 max-h-56 space-y-1.5 overflow-y-auto">
            {same.map((o) => (
              <li key={o.id} className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                <span className="min-w-0">
                  <Link href={`/admin/orders/${o.id}`} className="font-medium text-brand-700 hover:underline">#{o.order_no}</Link>
                  {" "}<span className="text-slate-600">{o.customer_name} · {o.phone}</span>
                  {!o.same_id && <span className="ml-1 text-[10px] text-slate-400" title="Matched by fingerprint only — could be an identical phone">(fingerprint)</span>}
                </span>
                <span className="flex items-center gap-2 text-slate-500">
                  {money(o.total)} · {dateTime(o.created_at)} <StatusBadge status={o.status as OrderStatus} />
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {canBlock && known && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {idBlock || fpBlock ? (
            <>
              {idBlock && (
                <form action={setDeviceScope}>
                  <input type="hidden" name="id" value={idBlock.id} />
                  <input type="hidden" name="scope" value={idBlock.scope === "site" ? "order" : "site"} />
                  <button className={`${btn} text-slate-700 ring-slate-200 hover:bg-slate-50`}>{idBlock.scope === "site" ? "Orders only" : "Block whole site"}</button>
                </form>
              )}
              <form action={unblockDevice}>
                <input type="hidden" name="order" value={order.id} />
                <button className={`${btn} text-emerald-700 ring-emerald-200 hover:bg-emerald-50`}>Unblock device</button>
              </form>
            </>
          ) : (
            <>
              <form action={blockOrderDevice}>
                <input type="hidden" name="id" value={order.id} />
                <input type="hidden" name="scope" value="order" />
                <button className={`${btn} text-amber-700 ring-amber-200 hover:bg-amber-50`} title="This device can browse but can't order, whatever IP or number it uses">Block device orders</button>
              </form>
              {order.device_id && (
                <form action={blockOrderDevice}>
                  <input type="hidden" name="id" value={order.id} />
                  <input type="hidden" name="scope" value="site" />
                  <button className={`${btn} text-rose-700 ring-rose-200 hover:bg-rose-50`} title="No page of the site opens on this device">Block device (whole site)</button>
                </form>
              )}
            </>
          )}
          <Link href="/admin/ip-block?view=devices" className="text-[11px] text-brand-700 hover:underline">Blocked devices →</Link>
        </div>
      )}
    </section>
  );
}
