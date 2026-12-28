"use client";

import { useActionState, useState } from "react";
import { createEvent, type EventFormState } from "../actions";
import { PosterUpload } from "@/components/poster-upload";

type Row = { key: number };

export function EventForm({ uploads, trusted }: { uploads: boolean; trusted: boolean }) {
  const [state, action, pending] = useActionState<EventFormState, FormData>(createEvent, {});
  const [rows, setRows] = useState<Row[]>([{ key: 0 }, { key: 1 }]);
  const [imageUrl, setImageUrl] = useState("");
  const [uploading, setUploading] = useState(false);

  return (
    <form action={action} className="mt-6 space-y-6">
      <section className="card space-y-4 p-5 sm:p-6">
        <div>
          <label className="label" htmlFor="title">Event name</label>
          <input className="input" id="title" name="title" required placeholder="e.g. Lusaka Jazz Night" />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="venue">Venue</label>
            <input className="input" id="venue" name="venue" required placeholder="e.g. Mulungushi Conference Centre" />
          </div>
          <div>
            <label className="label" htmlFor="city">Town / city</label>
            <input className="input" id="city" name="city" required defaultValue="Lusaka" />
          </div>
        </div>
        <div>
          <label className="label" htmlFor="startsAt">Date and start time</label>
          <input className="input" id="startsAt" name="startsAt" type="datetime-local" required />
        </div>
        <div>
          <label className="label" htmlFor="description">About the event</label>
          <textarea className="input min-h-32" id="description" name="description" placeholder="Line-up, dress code, what's included…" />
        </div>
        <div>
          <span className="label">Event poster</span>
          <p className="mb-2 text-sm text-zinc-500">Required. Buyers see it on your event page and on every ticket.</p>
          <PosterUpload uploads={uploads} onChange={setImageUrl} onBusy={setUploading} />
        </div>
      </section>

      <section className="card p-5 sm:p-6">
        <h2 className="text-lg font-black">Tickets</h2>
        <p className="text-sm text-zinc-600">Price in kwacha. Type 0 for a free ticket. Buyers pay the booking fee on top of paid tickets.</p>
        <div className="mt-4 space-y-3">
          {rows.map((r, i) => (
            <div key={r.key} className="grid grid-cols-[1fr_6rem_6rem] gap-2">
              <input className="input" name="ticketName" placeholder={i === 0 ? "Ordinary" : i === 1 ? "VIP" : "Ticket name"} aria-label="Ticket name" />
              <input className="input" name="ticketPrice" type="number" min={0} inputMode="numeric" placeholder="K price" aria-label="Price in kwacha" />
              <input className="input" name="ticketQty" type="number" min={1} inputMode="numeric" placeholder="How many" aria-label="Number available" />
            </div>
          ))}
        </div>
        {rows.length < 8 && (
          <button type="button" className="mt-3 text-sm font-bold text-brand-600" onClick={() => setRows((rs) => [...rs, { key: Date.now() }])}>
            + Add another ticket type
          </button>
        )}
      </section>

      <div>
        <label className="flex items-center gap-3 text-base font-semibold">
          <input type="checkbox" name="publish" defaultChecked className="h-5 w-5 accent-brand-600" />
          {trusted ? "Put tickets on sale now" : "Send for review and put on sale once approved"}
        </label>
        {!trusted && (
          <p className="mt-1.5 pl-8 text-sm text-zinc-600">
            To keep buyers safe, ZedTix checks every new organiser&apos;s first event, usually within 24 hours. After that your events go live straight away.
          </p>
        )}
      </div>

      {state.error && <p role="alert" className="alert-error">{state.error}</p>}
      {!imageUrl && <p className="text-sm font-semibold text-zinc-600">Add your event poster above to create the event.</p>}
      <button className="btn-primary w-full" disabled={pending || uploading || !imageUrl}>
        {pending ? "Creating…" : "Create event"}
      </button>
    </form>
  );
}
