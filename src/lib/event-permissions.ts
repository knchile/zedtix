import type { User } from "./auth";

/**
 * Who may edit an event's details and tickets.
 * Admins: any event, any time. Organisers: their own drafts, events in review and turned-away events,
 * and their live events only once an admin trusts them. That stops an approved event being swapped
 * for something else without a fresh review.
 */
export function canEditEvent(user: User, ev: { organiser_id: string; status: string }) {
  if (user.isAdmin) return true;
  if (ev.organiser_id !== user.id) return false;
  return ev.status !== "published" || user.trusted;
}

/** "2026-12-29T16:00" in Zambian time (CAT, UTC+2), for a datetime-local input. */
export function toCatInput(iso: string | Date) {
  return new Date(new Date(iso).getTime() + 2 * 3600 * 1000).toISOString().slice(0, 16);
}
