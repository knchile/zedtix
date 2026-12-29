import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { q } from "@/lib/db";
import { canEditEvent, toCatInput } from "@/lib/event-permissions";
import { EditEventForm, type EditTicket } from "./edit-form";

export const metadata: Metadata = { title: "Edit event", robots: { index: false } };

type Ev = {
  id: string; organiser_id: string; title: string; description: string; venue: string; city: string;
  starts_at: string; status: string; organiser: string;
};

export default async function EditEvent({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const ev = (await q<Ev>`
    SELECT e.id, e.organiser_id, e.title, e.description, e.venue, e.city, e.starts_at, e.status, u.name AS organiser
    FROM events e JOIN users u ON u.id = e.organiser_id WHERE e.id = ${id}`)[0];
  if (!ev || (ev.organiser_id !== user.id && !user.isAdmin)) notFound();
  if (!canEditEvent(user, ev)) redirect(`/organiser/events/${ev.id}`);

  const tickets = await q<EditTicket>`
    SELECT t.id, t.name, t.price, t.quantity, t.reserved, t.on_sale,
      EXISTS (SELECT 1 FROM order_items i WHERE i.ticket_type_id = t.id) AS has_orders
    FROM ticket_types t WHERE t.event_id = ${ev.id} ORDER BY t.sort, t.price`;

  return (
    <div className="mx-auto max-w-2xl px-4 py-8 sm:py-12">
      <Link href={`/organiser/events/${ev.id}`} className="text-sm font-semibold text-zinc-500 hover:text-zinc-800">← Back to event</Link>
      <h1 className="mt-3 text-3xl font-black tracking-tight">Edit event</h1>
      {user.isAdmin && ev.organiser_id !== user.id && (
        <p className="mt-2 rounded-md bg-amber-50 p-3 text-sm text-amber-900">
          You&apos;re editing <strong>{ev.organiser}</strong>&apos;s event as a ZedTix admin.
        </p>
      )}
      <p className="mt-2 text-zinc-600">
        Changes show on the event page straight away. The event link stays the same, so links you&apos;ve already shared keep working.
        To change the poster, use the poster section on the event page.
      </p>
      <EditEventForm
        event={{ id: ev.id, title: ev.title, description: ev.description, venue: ev.venue, city: ev.city, startsAt: toCatInput(ev.starts_at) }}
        tickets={tickets}
        live={ev.status === "published"}
      />
    </div>
  );
}
