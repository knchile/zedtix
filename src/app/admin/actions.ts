"use server";

import { revalidatePath } from "next/cache";
import { q } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { PAYOUT_METHODS } from "@/lib/payouts";
import { sendPayoutReceipt } from "@/lib/payout-receipt";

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

/** Record money paid out to an event's organiser (e.g. after cashing out of Lipila). */
export async function recordPayout(form: FormData) {
  const admin = await requireAdmin();
  const eventId = String(form.get("eventId"));
  if (!UUID.test(eventId)) return;
  const amount = Math.round(Number(form.get("amount")));
  if (!(amount > 0 && amount <= 10_000_000)) return;
  const deducted = Math.max(0, Math.round(Number(form.get("deducted") || 0)) || 0);
  if (deducted > amount) return;
  const method = String(form.get("method") || "");
  if (!(PAYOUT_METHODS as readonly string[]).includes(method)) return;
  const reference = String(form.get("reference") || "").trim().slice(0, 100) || null;
  const note = String(form.get("note") || "").trim().slice(0, 300) || null;
  const day = String(form.get("paidOn") || "");
  // A date picked in the form is a Lusaka calendar day; store it as midday there.
  const paidAt = /^\d{4}-\d{2}-\d{2}$/.test(day) ? new Date(`${day}T12:00:00+02:00`) : new Date();
  if (Number.isNaN(paidAt.getTime()) || paidAt.getTime() > Date.now() + 86_400_000) return;
  const row = (await q<{ id: string }>`
    INSERT INTO payouts (event_id, amount, deducted, method, reference, note, paid_at, recorded_by)
    SELECT id, ${amount}, ${deducted}, ${method}, ${reference}, ${note}, ${paidAt.toISOString()}, ${admin.id} FROM events WHERE id = ${eventId}
    RETURNING id`)[0];
  if (row) await sendPayoutReceipt(row.id);
  refresh();
  revalidatePath(`/organiser/events/${eventId}`);
}

/** Remove a payout recorded by mistake. */
export async function deletePayout(form: FormData) {
  await requireAdmin();
  const id = String(form.get("payoutId"));
  if (!UUID.test(id)) return;
  const row = (await q<{ event_id: string }>`DELETE FROM payouts WHERE id = ${id} RETURNING event_id`)[0];
  refresh();
  if (row) revalidatePath(`/organiser/events/${row.event_id}`);
}

/** Email the receipt for a payout again (to the organiser, with a copy to admins). */
export async function resendPayoutReceipt(form: FormData) {
  await requireAdmin();
  const id = String(form.get("payoutId"));
  if (!UUID.test(id)) return;
  await sendPayoutReceipt(id);
  const row = (await q<{ event_id: string }>`SELECT event_id FROM payouts WHERE id = ${id}`)[0];
  if (row) revalidatePath(`/organiser/events/${row.event_id}`);
}
