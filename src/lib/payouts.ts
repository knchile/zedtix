import { q } from "@/lib/db";

/** Mobile-money processing charges withheld from organiser payouts, in percent of the ticket money. */
export const PAYOUT_FEE_PERCENT = Number(process.env.PAYOUT_FEE_PERCENT ?? 5);

/** Split a balance into what to send and what to withhold for processing fees. */
export function splitPayout(balance: number) {
  const deducted = Math.round((balance * PAYOUT_FEE_PERCENT) / 100);
  return { send: balance - deducted, deducted };
}

export const PAYOUT_METHODS = ["Airtel Money", "MTN MoMo", "Zamtel Kwacha", "Bank transfer", "Cash"] as const;

export type Payout = { id: string; amount: number; deducted: number; receipt_sent_at: string | null; method: string; reference: string | null; note: string | null; paid_at: string };

/** What the organiser has earned (ticket money, fees excluded), what has been paid out, and what is left. */
export async function payoutSummary(eventId: string) {
  const [[sums], payouts] = await Promise.all([
    q<{ earned: number; paid: number; deducted: number }>`
      SELECT
        COALESCE((SELECT sum(subtotal) FROM orders WHERE event_id = ${eventId} AND status = 'paid'), 0)::int AS earned,
        COALESCE((SELECT sum(amount) FROM payouts WHERE event_id = ${eventId}), 0)::int AS paid,
        COALESCE((SELECT sum(deducted) FROM payouts WHERE event_id = ${eventId}), 0)::int AS deducted`,
    q<Payout>`SELECT id, amount, deducted, receipt_sent_at, method, reference, note, paid_at FROM payouts WHERE event_id = ${eventId} ORDER BY paid_at, created_at`,
  ]);
  return { earned: sums.earned, paid: sums.paid, deducted: sums.deducted, balance: sums.earned - sums.paid - sums.deducted, payouts };
}
