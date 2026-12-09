"use server";

import { revalidatePath } from "next/cache";
import { q } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";

const UUID = /^[0-9a-f-]{36}$/;

function refresh(slug?: string) {
  revalidatePath("/admin");
  revalidatePath("/organiser");
  revalidatePath("/");
  if (slug) revalidatePath(`/events/${slug}`);
}

/** Put an event on sale. With trust=1 the organiser can publish future events without review. */
export async function approveEvent(form: FormData) {
  await requireAdmin();
  const id = String(form.get("eventId"));
  if (!UUID.test(id)) return;
  const ev = (await q<{ slug: string; organiser_id: string }>`
    UPDATE events SET status = 'published', reviewed_at = now(), review_note = NULL
    WHERE id = ${id} AND status IN ('pending', 'rejected')
    RETURNING slug, organiser_id`)[0];
  if (!ev) return;
  if (form.get("trust") === "1") {
    await q`UPDATE users SET approved_at = now() WHERE id = ${ev.organiser_id} AND approved_at IS NULL`;
  }
  refresh(ev.slug);
}

/**
 * Turn away a pending event, or take down a live one. Tickets already sold stay valid at the door;
 * only new sales stop. The note is shown to the organiser on their event page.
 */
export async function rejectEvent(form: FormData) {
  await requireAdmin();
  const id = String(form.get("eventId"));
  if (!UUID.test(id)) return;
  const note = String(form.get("note") || "").trim().slice(0, 500) || "This event did not pass our review.";
  const ev = (await q<{ slug: string }>`
    UPDATE events SET status = 'rejected', reviewed_at = now(), review_note = ${note}
    WHERE id = ${id} AND status IN ('pending', 'published')
    RETURNING slug`)[0];
  if (ev) refresh(ev.slug);
}

/** Approve (trust=1) or remove approval from (trust=0) an organiser. */
export async function setOrganiserTrust(form: FormData) {
  await requireAdmin();
  const id = String(form.get("userId"));
  if (!UUID.test(id)) return;
  if (form.get("trust") === "1") {
    await q`UPDATE users SET approved_at = now() WHERE id = ${id} AND approved_at IS NULL`;
  } else {
    await q`UPDATE users SET approved_at = NULL WHERE id = ${id}`;
  }
  refresh();
}
