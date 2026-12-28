"use client";

import { useActionState, useState } from "react";
import { updatePoster, type EventFormState } from "../actions";
import { PosterUpload } from "@/components/poster-upload";

export function PosterForm({ eventId, uploads, current, required }: { eventId: string; uploads: boolean; current: string | null; required: boolean }) {
  const [state, action, pending] = useActionState<EventFormState, FormData>(updatePoster, {});
  const [url, setUrl] = useState(current ?? "");
  const [busy, setBusy] = useState(false);
  const changed = url !== (current ?? "");

  return (
    <section id="poster" className={`card mt-6 p-5 ${required ? "ring-2 ring-amber-400" : ""}`}>
      <h2 className="font-black">Event poster</h2>
      <p className="mt-1 text-sm text-zinc-600">
        {current
          ? "Buyers see this on your event page and on every ticket."
          : "Add your poster to put this event on sale. Buyers see it on your event page and on every ticket."}
      </p>
      {required && !current && (
        <p role="alert" className="alert-error mt-3">Add a poster first, then tap Put on sale.</p>
      )}
      <form action={action} className="mt-3 space-y-3">
        <input type="hidden" name="eventId" value={eventId} />
        <PosterUpload uploads={uploads} initialUrl={current ?? ""} onChange={setUrl} onBusy={setBusy} />
        {state.error && <p role="alert" className="alert-error">{state.error}</p>}
        {state.ok && !changed && <p className="text-sm font-semibold text-green-700">Poster saved.</p>}
        {changed && url && (
          <button className="btn-primary" disabled={pending || busy}>{pending ? "Saving…" : "Save poster"}</button>
        )}
      </form>
    </section>
  );
}
