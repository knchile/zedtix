"use client";

import { useActionState, useMemo, useState } from "react";
import { createUpgrade, type UpgradeState } from "./actions";

type Ticket = { code: string; typeName: string; price: number; busy: boolean };
type Target = { id: string; name: string; price: number; available: number };

const k = (n: number) => `K${n.toLocaleString()}`;

export function UpgradeForm({ reference, tickets, targets, phone, feePercent }: {
  reference: string; tickets: Ticket[]; targets: Target[]; phone: string; feePercent: number;
}) {
  const [targetId, setTargetId] = useState(targets[targets.length - 1].id);
  const target = targets.find((t) => t.id === targetId) ?? targets[0];
  const eligible = tickets.filter((t) => !t.busy && t.price < target.price);
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [state, action, pending] = useActionState<UpgradeState, FormData>(createUpgrade, {});

  // Every eligible ticket starts ticked; untick to leave one as it is.
  const chosen = eligible.filter((t) => picked[t.code] !== false).slice(0, target.available);
  const subtotal = useMemo(() => chosen.reduce((a, t) => a + target.price - t.price, 0), [chosen, target.price]);
  const fee = Math.ceil((subtotal * feePercent) / 100);
  const busy = tickets.some((t) => t.busy);

  return (
    <section id="upgrade" className="mt-8 overflow-hidden rounded-lg border-2 border-sun-400 bg-white">
      <div className="bg-night-900 px-5 py-4 text-white">
        <p className="eyebrow text-sun-300">Upgrade</p>
        <h2 className="mt-1 font-display text-xl font-extrabold">Want {target.name}? Pay only the difference.</h2>
        <p className="mt-1 text-sm text-white/80">Your tickets keep the same QR codes. They show {target.name} at the door as soon as you&apos;ve paid.</p>
      </div>
      <form action={action} className="space-y-4 p-5">
        <input type="hidden" name="reference" value={reference} />
        <input type="hidden" name="targetId" value={target.id} />

        {targets.length > 1 && (
          <fieldset>
            <legend className="label">Upgrade to</legend>
            <div className="flex flex-wrap gap-2">
              {targets.map((t) => (
                <button key={t.id} type="button" onClick={() => setTargetId(t.id)} aria-pressed={t.id === target.id}
                  className={`rounded-full border px-4 py-2 text-sm font-bold ${t.id === target.id ? "border-night-900 bg-night-900 text-white" : "border-zinc-300"}`}>
                  {t.name} · {k(t.price)}
                </button>
              ))}
            </div>
          </fieldset>
        )}

        {eligible.length === 0 ? (
          <p className="text-sm text-zinc-600">All your tickets are already {target.name} or better.</p>
        ) : (
          <fieldset>
            <legend className="label">Tickets to upgrade</legend>
            <ul className="divide-y divide-zinc-200 rounded-xl border border-zinc-200">
              {eligible.map((t) => {
                const on = chosen.some((c) => c.code === t.code);
                return (
                  <li key={t.code}>
                    <label className="flex cursor-pointer items-center gap-3 p-3.5">
                      <input type="checkbox" name="ticket" value={t.code} checked={on} className="h-5 w-5 accent-brand-600"
                        onChange={(e) => setPicked((p) => ({ ...p, [t.code]: e.target.checked }))} />
                      <span className="flex-1">
                        <span className="block font-mono font-bold tracking-widest">{t.code}</span>
                        <span className="text-sm text-zinc-600">{t.typeName} → {target.name}</span>
                      </span>
                      <span className="font-bold">+{k(target.price - t.price)}</span>
                    </label>
                  </li>
                );
              })}
            </ul>
            {target.available < eligible.length && (
              <p className="mt-2 text-sm font-semibold text-brand-700">Only {target.available} {target.name} left.</p>
            )}
          </fieldset>
        )}
        {busy && <p className="text-sm text-zinc-600">Some tickets have an upgrade waiting for payment approval.</p>}

        {chosen.length > 0 && (
          <>
            <div>
              <label className="label" htmlFor="upgrade-phone">Mobile money number</label>
              <input className="input" id="upgrade-phone" name="phone" required inputMode="tel" autoComplete="tel" defaultValue={phone} />
              <p className="mt-1 text-xs text-zinc-500">Airtel, MTN or Zamtel. You&apos;ll get a prompt on this phone to approve.</p>
            </div>
            <dl className="space-y-1 rounded-xl bg-zinc-50 p-4 text-sm">
              <div className="flex justify-between"><dt>Upgrade ({chosen.length} × {target.name})</dt><dd>{k(subtotal)}</dd></div>
              <div className="flex justify-between"><dt>Booking fee</dt><dd>{k(fee)}</dd></div>
              <div className="flex justify-between border-t border-zinc-200 pt-2 text-base font-black"><dt>Total</dt><dd>{k(subtotal + fee)}</dd></div>
            </dl>
          </>
        )}

        {state.error && <p role="alert" className="alert-error">{state.error}</p>}

        <button type="submit" className="btn-primary w-full" disabled={chosen.length === 0 || pending}>
          {pending ? "Sending payment prompt…" : chosen.length === 0 ? "Choose tickets to upgrade" : `Pay ${k(subtotal + fee)} and upgrade to ${target.name}`}
        </button>
      </form>
    </section>
  );
}
