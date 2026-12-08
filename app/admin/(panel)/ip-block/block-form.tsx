"use client";

import { useActionState, useState } from "react";
import { blockIp } from "@/app/actions/ip-block";
import { initialState } from "@/lib/action-state";
import { BLOCK_DAYS, BLOCK_SCOPES, SCOPE_HELP, type BlockScope } from "@/lib/ip-block-shared";
import { FormAlert, SubmitButton } from "@/components/form-bits";

const SCOPE_TITLE: Record<BlockScope, string> = { order: "Block orders only", site: "Block the whole site" };

/** Admin → IP Block: add an IP (what to block + how long). */
export function BlockIpForm({ myIp }: { myIp: string | null }) {
  const [state, action] = useActionState(blockIp, initialState);
  const [scope, setScope] = useState<BlockScope>("order");
  const [days, setDays] = useState<number>(7);
  const [ip, setIp] = useState("");
  return (
    <form action={action} className="space-y-4">
      <label className="block">
        <span className="a-label">IP address</span>
        <input name="ip" value={ip} onChange={(e) => setIp(e.target.value.trim())} placeholder="e.g. 103.88.12.40" className="a-input font-mono" required autoComplete="off" />
        {state.fieldErrors?.ip && <span className="mt-1 block text-xs text-rose-600">{state.fieldErrors.ip}</span>}
        {myIp && ip === myIp && <span className="mt-1 block text-xs font-medium text-amber-700">⚠ This is your own IP right now.</span>}
      </label>

      <fieldset>
        <legend className="a-label">What to block</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {BLOCK_SCOPES.map((s) => (
            <label key={s} className={`cursor-pointer rounded-lg border p-3 text-sm transition ${scope === s ? (s === "site" ? "border-rose-400 bg-rose-50 ring-1 ring-rose-300" : "border-brand-400 bg-brand-50 ring-1 ring-brand-300") : "border-slate-200 hover:bg-slate-50"}`}>
              <input type="radio" name="scope" value={s} checked={scope === s} onChange={() => setScope(s)} className="sr-only" />
              <span className="font-medium text-slate-900">{s === "site" ? "⛔ " : "🛒 "}{SCOPE_TITLE[s]}</span>
              <span className="mt-0.5 block text-xs text-slate-600">{SCOPE_HELP[s]}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className="a-label">For how long</legend>
        <input type="hidden" name="days" value={days} />
        <div className="flex flex-wrap gap-2">
          {BLOCK_DAYS.map((d) => (
            <button key={d.days} type="button" onClick={() => setDays(d.days)}
              className={`rounded-full px-3 py-1 text-xs font-medium ring-1 transition ${days === d.days ? "bg-slate-900 text-white ring-slate-900" : "bg-white text-slate-700 ring-slate-200 hover:bg-slate-50"}`}>
              {d.label}
            </button>
          ))}
        </div>
        {scope === "site" && days === 0 && (
          <p className="mt-2 text-xs text-amber-700">Mobile-data IPs are shared by many people and change often — a permanent whole-site block can shut out real customers. Prefer 7 or 30 days unless it&apos;s a fixed Wi-Fi/broadband IP.</p>
        )}
      </fieldset>

      <label className="block">
        <span className="a-label">Reason (optional)</span>
        <input name="reason" placeholder="e.g. fake orders, abusive calls" className="a-input font-sans" maxLength={300} />
      </label>

      <FormAlert error={state.error} message={state.message} />
      <SubmitButton className={`a-btn w-full ${scope === "site" ? "bg-rose-600 hover:bg-rose-700" : ""}`}>
        {scope === "site" ? "Block whole site" : "Block orders"}
      </SubmitButton>
    </form>
  );
}
