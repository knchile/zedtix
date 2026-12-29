import { q } from "@/lib/db";

export const PAYOUT_METHODS = ["Airtel Money", "MTN MoMo", "Zamtel Kwacha", "Bank transfer", "Cash"] as const;

export type Payout = { id: string; amount: number; method: string; reference: string | null; note: string | null; paid_at: string };

/** What the organiser has earned (ticket money, fees excluded), what has been paid out, and what is left. */
export async function payoutSummary(eventId: string) {
  const [[sums], payouts] = await Promise.all([
    q<{ earned: number; paid: number }>`
      SELECT
        COALESCE((SELECT sum(subtotal) FROM orders WHERE event_id = ${eventId} AND status = 'paid'), 0)::int AS earned,
        COALESCE((SELECT sum(amount) FROM payouts WHERE event_id = ${eventId}), 0)::int AS paid`,
    q<Payout>`SELECT id, amount, method, reference, note, paid_at FROM payouts WHERE event_id = ${eventId} ORDER BY paid_at, created_at`,
  ]);
  return { earned: sums.earned, paid: sums.paid, balance: sums.earned - sums.paid, payouts };
}
