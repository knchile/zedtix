"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { q } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { randomCode, slugify } from "@/lib/format";
import { canEditEvent } from "@/lib/event-permissions";

export type EventFormState = { error?: string; ok?: boolean };

const POSTER_REQUIRED = "Add your event poster. Buyers see it on your event page and on every ticket.";

const schema = z.object({
  title: z.string().trim().min(3, "Give your event a title").max(120),
  description: z.string().trim().max(5000).default(""),
  venue: z.string().trim().min(2, "Enter the venue").max(120),
  city: z.string().trim().min(2, "Enter the town or city").max(60),
  startsAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Choose the date and start time"),
  imageUrl: z.string().trim().min(1, POSTER_REQUIRED).pipe(z.url("The poster link must be a web address")),
});

export async function createEvent(_p: EventFormState, form: FormData): Promise<EventFormState> {
  const user = await requireUser();
  const parsed = schema.safeParse({
    title: form.get("title"),
    description: form.get("description") ?? "",
    venue: form.get("venue"),
    city: form.get("city"),
    startsAt: form.get("startsAt"),
    imageUrl: form.get("imageUrl") ?? "",
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const d = parsed.data;

  // Times are entered in Zambian time (CAT, UTC+2, no daylight saving).
  const startsAt = new Date(`${d.startsAt}:00+02:00`);
  if (startsAt.getTime() < Date.now()) return { error: "The event date must be in the future." };

  const names = form.getAll("ticketName").map(String);
  const rawPrices = form.getAll("ticketPrice").map((v) => String(v).trim());
  const prices = rawPrices.map(Number);
  const qtys = form.getAll("ticketQty").map(Number);
  const tickets = names
    .map((name, i) => ({ name: name.trim(), price: rawPrices[i] === "" ? NaN : Math.round(prices[i]), quantity: Math.round(qtys[i]) }))
    .filter((t) => t.name);
  if (tickets.length === 0) return { error: "Add at least one ticket type, for example Ordinary or VIP." };
  for (const t of tickets) {
    if (!(t.price >= 0)) return { error: `Set a price for "${t.name}". Type 0 for a free ticket.` };
    if (!(t.quantity >= 1)) return { error: `Set how many "${t.name}" tickets are available.` };
  }

  const slug = `${slugify(d.title) || "event"}-${randomCode(4).toLowerCase()}`;
  // Events from organisers we have not approved yet wait for an admin before going on sale.
  const status = form.get("publish") !== "on" ? "draft" : user.trusted ? "published" : "pending";
  const ev = (await q<{ id: string }>`
    INSERT INTO events (organiser_id, slug, title, description, venue, city, starts_at, image_url, status, submitted_at)
    VALUES (${user.id}, ${slug}, ${d.title}, ${d.description}, ${d.venue}, ${d.city}, ${startsAt.toISOString()},
            ${d.imageUrl}, ${status}, ${status === "draft" ? null : new Date().toISOString()})
    RETURNING id`)[0];
  for (const [i, t] of tickets.entries()) {
    await q`INSERT INTO ticket_types (event_id, name, price, quantity, sort) VALUES (${ev.id}, ${t.name}, ${t.price}, ${t.quantity}, ${i})`;
  }
  revalidatePath("/");
  redirect(`/organiser/events/${ev.id}`);
}

async function ownEvent(eventId: string) {
  const user = await requireUser();
  if (!/^[0-9a-f-]{36}$/.test(eventId)) redirect("/organiser");
  const ev = (await q<{ id: string; organiser_id: string; slug: string; status: string; image_url: string | null }>`
    SELECT id, organiser_id, slug, status, image_url FROM events WHERE id = ${eventId}`)[0];
  if (!ev || (ev.organiser_id !== user.id && !user.isAdmin)) redirect("/organiser");
  return { ev, user };
}

/**
 * publish=1 puts the event on sale, or sends it for review if the organiser is not approved yet.
 * An event an admin took down or turned away always goes back to review, even for approved organisers.
 * publish=0 stops sales or withdraws it from review (back to draft).
 */
export async function setPublished(form: FormData) {
  const { ev, user } = await ownEvent(String(form.get("eventId")));
  if (form.get("publish") === "1") {
    if (ev.status === "published" || ev.status === "pending") return;
    // No event goes on sale (or into review) without a poster.
    if (!ev.image_url) redirect(`/organiser/events/${ev.id}?poster=required`);
    const direct = user.isAdmin || (user.trusted && ev.status !== "rejected");
    if (direct) {
      await q`UPDATE events SET status = 'published', submitted_at = now(), review_note = NULL WHERE id = ${ev.id}`;
    } else {
      await q`UPDATE events SET status = 'pending', submitted_at = now(), review_note = NULL WHERE id = ${ev.id}`;
    }
  } else {
    if (ev.status === "rejected") return; // keep the admin's note visible until they resubmit
    await q`UPDATE events SET status = 'draft' WHERE id = ${ev.id}`;
  }
  revalidatePath(`/organiser/events/${ev.id}`);
  revalidatePath(`/events/${ev.slug}`);
  revalidatePath("/organiser");
  revalidatePath("/admin");
  revalidatePath("/");
}

/** Organiser (or admin) sets or changes an event's poster. */
export async function updatePoster(_p: EventFormState, form: FormData): Promise<EventFormState> {
  const { ev } = await ownEvent(String(form.get("eventId")));
  const parsed = z.string().trim().min(1, POSTER_REQUIRED).pipe(z.url("The poster link must be a web address")).safeParse(form.get("imageUrl") ?? "");
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  await q`UPDATE events SET image_url = ${parsed.data} WHERE id = ${ev.id}`;
  revalidatePath(`/organiser/events/${ev.id}`);
  revalidatePath(`/events/${ev.slug}`);
  revalidatePath("/");
  return { ok: true };
}

export async function addTickets(form: FormData) {
  const { ev } = await ownEvent(String(form.get("eventId")));
  const typeId = String(form.get("ticketTypeId"));
  const extra = Math.round(Number(form.get("extra")));
  if (!(extra >= 1 && extra <= 100000)) return;
  await q`UPDATE ticket_types SET quantity = quantity + ${extra} WHERE id = ${typeId} AND event_id = ${ev.id}`;
  revalidatePath(`/organiser/events/${ev.id}`);
}

export async function gateLookup(form: FormData) {
  const code = String(form.get("code") || "").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  if (code) redirect(`/t/${code}`);
}

/** Organiser (or admin) re-sends a buyer's ticket email. */
export async function resendTicketEmail(form: FormData) {
  const user = await requireUser();
  const reference = String(form.get("reference") || "");
  if (!/^ZT[A-Z0-9]{10}$/.test(reference)) return;
  const row = (await q<{ event_id: string; organiser_id: string }>`
    SELECT o.event_id, e.organiser_id FROM orders o JOIN events e ON e.id = o.event_id
    WHERE o.reference = ${reference} AND o.status = 'paid'`)[0];
  if (!row || (row.organiser_id !== user.id && !user.isAdmin)) return;
  const { sendTicketEmail } = await import("@/lib/delivery");
  await sendTicketEmail(reference, { force: true });
  revalidatePath(`/organiser/events/${row.event_id}`);
}

const editSchema = schema.omit({ imageUrl: true });

/**
 * Edit an event's details and ticket types (admins, or organisers as canEditEvent allows).
 * The slug never changes, so links already shared keep working. Ticket rules: a type's quantity
 * can't drop below what is sold or held for pending payments, and a type that has any orders
 * can't be removed. Price changes apply to new orders only; existing orders keep what they paid.
 */
export async function updateEvent(_p: EventFormState, form: FormData): Promise<EventFormState> {
  const { ev, user } = await ownEvent(String(form.get("eventId")));
  if (!canEditEvent(user, ev)) {
    return { error: "This event is on sale. Contact ZedTix on WhatsApp to change it." };
  }
  const parsed = editSchema.safeParse({
    title: form.get("title"),
    description: form.get("description") ?? "",
    venue: form.get("venue"),
    city: form.get("city"),
    startsAt: form.get("startsAt"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const d = parsed.data;

  const current = (await q<{ starts_at: string }>`SELECT starts_at FROM events WHERE id = ${ev.id}`)[0];
  const startsAt = new Date(`${d.startsAt}:00+02:00`);
  const dateChanged = Math.abs(startsAt.getTime() - new Date(current.starts_at).getTime()) >= 60_000;
  if (dateChanged && startsAt.getTime() < Date.now() && !user.isAdmin) {
    return { error: "The new date must be in the future." };
  }

  const existing = await q<{ id: string; name: string; reserved: number; orders: number }>`
    SELECT t.id, t.name, t.reserved,
      (SELECT count(*) FROM order_items i WHERE i.ticket_type_id = t.id)::int AS orders
    FROM ticket_types t WHERE t.event_id = ${ev.id}`;
  const byId = new Map(existing.map((t) => [t.id, t]));

  const ids = form.getAll("ticketId").map(String);
  const names = form.getAll("ticketName").map((v) => String(v).trim());
  const rawPrices = form.getAll("ticketPrice").map((v) => String(v).trim());
  const qtys = form.getAll("ticketQty").map((v) => Math.round(Number(v)));
  const removeIds = new Set(form.getAll("removeTicket").map(String));
  const hideIds = new Set(form.getAll("hideTicket").map(String));

  type Line = { id: string | null; name: string; price: number; quantity: number; onSale: boolean };
  const keep: Line[] = [];
  for (let i = 0; i < names.length; i++) {
    const id = ids[i] || null;
    if (id && !byId.has(id)) return { error: "Please reload the page and try again." };
    if (id && removeIds.has(id)) continue;
    if (!names[i]) {
      if (id) return { error: "Every ticket type needs a name." };
      continue; // empty new row
    }
    const price = rawPrices[i] === "" ? NaN : Math.round(Number(rawPrices[i]));
    if (!(price >= 0)) return { error: `Set a price for "${names[i]}". Type 0 for a free ticket.` };
    if (!(qtys[i] >= 1 && qtys[i] <= 100000)) return { error: `Set how many "${names[i]}" tickets are available.` };
    const held = id ? byId.get(id)!.reserved : 0;
    if (qtys[i] < held) {
      return { error: `"${names[i]}" already has ${held} tickets sold or being paid for, so it can't go below ${held}.` };
    }
    keep.push({ id, name: names[i], price, quantity: qtys[i], onSale: !(id && hideIds.has(id)) });
  }
  for (const id of removeIds) {
    const t = byId.get(id);
    if (t && (t.orders > 0 || t.reserved > 0)) {
      return { error: `"${t.name}" already has orders, so it can't be removed. Set its quantity to what's sold instead.` };
    }
  }
  if (keep.length === 0) return { error: "Keep at least one ticket type." };
  if (!keep.some((t) => t.onSale)) return { error: "Keep at least one ticket type on sale." };
  if (keep.length > 12) return { error: "Up to 12 ticket types per event." };

  await q`
    UPDATE events SET title = ${d.title}, description = ${d.description}, venue = ${d.venue}, city = ${d.city},
      starts_at = ${startsAt.toISOString()}
    WHERE id = ${ev.id}`;
  for (const id of removeIds) {
    if (byId.has(id)) await q`DELETE FROM ticket_types WHERE id = ${id} AND event_id = ${ev.id} AND reserved = 0`;
  }
  for (const [i, t] of keep.entries()) {
    if (t.id) {
      await q`
        UPDATE ticket_types SET name = ${t.name}, price = ${t.price}, quantity = ${t.quantity}, sort = ${i}, on_sale = ${t.onSale}
        WHERE id = ${t.id} AND event_id = ${ev.id} AND reserved <= ${t.quantity}`;
    } else {
      await q`INSERT INTO ticket_types (event_id, name, price, quantity, sort) VALUES (${ev.id}, ${t.name}, ${t.price}, ${t.quantity}, ${i})`;
    }
  }

  revalidatePath(`/organiser/events/${ev.id}`);
  revalidatePath(`/events/${ev.slug}`);
  revalidatePath("/organiser");
  revalidatePath("/admin");
  revalidatePath("/");
  redirect(`/organiser/events/${ev.id}?saved=1`);
}
