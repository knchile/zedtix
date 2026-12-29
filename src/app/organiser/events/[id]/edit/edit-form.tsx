"use client";

import { useActionState, useState } from "react";
import { updateEvent, type EventFormState } from "../../actions";

export type EditTicket = { id: string; name: string; price: number; quantity: number; reserved: number; has_orders: boolean; on_sale: boolean };

type Props = {
  event: { id: string; title: string; description: string; venue: string; city: string; startsAt: string };
  tickets: EditTicket[];
  live: boolean;
};

export function EditEventForm({ event, tickets, live }: Props) {
  const [state, action, pending] = useActionState<EventFormState, FormData>(updateEvent, {});
  const [newRows, setNewRows] = useState<number[]>([]);
  const [removed, setRemoved] = useState<Set<string>>(new Set());

  function toggleRemove(id: string) {
    setRemoved((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  return (
    <form action={action} className="mt-6 space-y-6">
      <input type="hidden" name="eventId" value={event.id} />
      <section className="card space-y-4 p-5 sm:p-6">
        <div>
          <label className="label" htmlFor="title">Event name</label>
          <input className="input" id="title" name="title" required defaultValue={event.title} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="venue">Venue</label>
            <input className="input" id="venue" name="venue" required defaultValue={event.venue} />
          </div>
          <div>
            <label className="label" htmlFor="city">Town / city</label>
            <input className="input" id="city" name="city" required defaultValue={event.city} />
          </div>
        </div>
        <div>
          <label className="label" htmlFor="startsAt">Date and start time</label>
          <input className="input" id="startsAt" name="startsAt" type="datetime-local" required defaultValue={event.startsAt} />
          {live && <p className="mt-1 text-sm text-zinc-500">If you move the date, let ticket holders know. Their tickets stay valid.</p>}
        </div>
        <div>
          <label className="label" htmlFor="description">About the event</label>
          <textarea className="input min-h-48" id="description" name="description" defaultValue={event.description} />
        </div>
      </section>

      <section className="card p-5 sm:p-6">
        <h2 className="text-lg font-black">Tickets</h2>
        <p className="text-sm text-zinc-600">
          Price in kwacha (0 for free). A new price applies to new orders only. You can&apos;t set a quantity below what&apos;s already sold.
          Sold out? Tick <strong>Stop selling &amp; hide</strong> to take a ticket type off the event page. Tickets already sold stay valid.
        </p>
        <div className="mt-4 space-y-3">
          <div className="grid grid-cols-[1fr_5.5rem_5.5rem] gap-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">
            <span>Name</span><span>Price (K)</span><span>Quantity</span>
          </div>
          {tickets.map((t) => {
            const gone = removed.has(t.id);
            const locked = t.has_orders || t.reserved > 0;
            return (
              <div key={t.id} className={gone ? "opacity-50" : ""}>
                <div className="grid grid-cols-[1fr_5.5rem_5.5rem] gap-2">
                  <input type="hidden" name="ticketId" value={t.id} />
                  <input className="input" name="ticketName" defaultValue={t.name} aria-label="Ticket name" disabled={gone} />
                  <input className="input" name="ticketPrice" type="number" min={0} inputMode="numeric" defaultValue={t.price} aria-label={`Price for ${t.name}`} disabled={gone} />
                  <input className="input" name="ticketQty" type="number" min={Math.max(1, t.reserved)} inputMode="numeric" defaultValue={t.quantity} aria-label={`Quantity for ${t.name}`} disabled={gone} />
                </div>
                <div className="mt-1 flex items-center justify-between text-xs text-zinc-500">
                  <span>{t.reserved > 0 ? `${t.reserved} sold or being paid for` : "None sold yet"}</span>
                  {locked && (
                    <label className="flex items-center gap-1.5 font-semibold text-red-700">
                      <input type="checkbox" name="hideTicket" value={t.id} defaultChecked={!t.on_sale} />
                      Stop selling &amp; hide
                    </label>
                  )}
                  {!locked && (
                    <label className="flex items-center gap-1.5 font-semibold text-red-700">
                      <input type="checkbox" name="removeTicket" value={t.id} checked={gone} onChange={() => toggleRemove(t.id)} />
                      Remove
                    </label>
                  )}
                </div>
                {/* Disabled inputs aren't submitted; keep the row aligned for the server. */}
                {gone && (
                  <>
                    <input type="hidden" name="ticketName" value={t.name} />
                    <input type="hidden" name="ticketPrice" value={t.price} />
                    <input type="hidden" name="ticketQty" value={t.quantity} />
                  </>
                )}
              </div>
            );
          })}
          {newRows.map((k) => (
            <div key={k} className="grid grid-cols-[1fr_5.5rem_5.5rem] gap-2">
              <input type="hidden" name="ticketId" value="" />
              <input className="input" name="ticketName" placeholder="New ticket name" aria-label="New ticket name" />
              <input className="input" name="ticketPrice" type="number" min={0} inputMode="numeric" placeholder="K" aria-label="New ticket price" />
              <input className="input" name="ticketQty" type="number" min={1} inputMode="numeric" placeholder="How many" aria-label="New ticket quantity" />
            </div>
          ))}
        </div>
        {tickets.length + newRows.length < 12 && (
          <button type="button" className="mt-3 text-sm font-bold text-brand-600" onClick={() => setNewRows((r) => [...r, Date.now()])}>
            + Add a ticket type
          </button>
        )}
      </section>

      {state.error && <p role="alert" className="alert-error">{state.error}</p>}
      <button className="btn-primary w-full" disabled={pending}>{pending ? "Saving…" : "Save changes"}</button>
    </form>
  );
}
