import "server-only";
import { db, q } from "./db";
import { HOLD_MINUTES, site } from "./config";
import { randomCode } from "./format";
import { checkStatus, isFailure, isSuccess } from "./lipila";
import { MAX_EMAIL_ATTEMPTS, sendSaleAlert, sendTicketEmail } from "./delivery";
import { after } from "next/server";

/**
 * Release tickets held by orders that were never paid. Called on each checkout and by the sweep.
 * Before giving up on an order it asks Lipila once more, so a buyer who approved late
 * (or whose callback never arrived) still gets their tickets.
 */
export async function expireStaleOrders() {
  const stale = await q<{ reference: string }>`
    SELECT reference FROM orders
    WHERE status = 'pending' AND created_at < now() - make_interval(mins => ${HOLD_MINUTES})
    ORDER BY created_at LIMIT 10`;
  await Promise.all(
    stale.map(async ({ reference }) => {
      try {
        const r = await checkStatus(reference);
        if (r && isSuccess(r.status)) {
          await markPaid(reference, r.externalId ?? r.identifier ?? null);
          queueTicketEmail(reference);
          return;
        }
        if (r && isFailure(r.status)) {
          await markFailed(reference, r.message);
          return;
        }
      } catch (err) {
        console.error("[orders] status check before expiry failed", reference, err);
      }
      const rows = await q<{ id: string }>`
        UPDATE orders SET status = 'expired' WHERE reference = ${reference} AND status = 'pending' RETURNING id`;
      if (rows[0]) await releaseItems(rows[0].id);
    })
  );
}

/**
 * After a sale: email the buyer their tickets, and alert the event host and ZedTix admins.
 * Runs after the response has gone out, or straight away outside a request.
 */
export function queueTicketEmail(reference: string) {
  const job = () =>
    Promise.allSettled([sendTicketEmail(reference), sendSaleAlert(reference)]).then(() => undefined);
  try {
    after(job);
  } catch {
    void job();
  }
}

async function releaseItems(orderId: string) {
  await q`
    UPDATE ticket_types t SET reserved = GREATEST(0, t.reserved - i.qty)
    FROM order_items i WHERE i.order_id = ${orderId} AND i.ticket_type_id = t.id`;
}

/**
 * Hold tickets for each line. All-or-nothing: if any line can't be held,
 * every hold made so far is released and null is returned.
 */
export async function reserve(lines: { ticketTypeId: string; qty: number }[]) {
  const held: { ticketTypeId: string; qty: number }[] = [];
  for (const l of lines) {
    const r = await q<{ id: string }>`
      UPDATE ticket_types SET reserved = reserved + ${l.qty}
      WHERE id = ${l.ticketTypeId} AND reserved + ${l.qty} <= quantity
      RETURNING id`;
    if (!r[0]) {
      for (const h of held) {
        await q`UPDATE ticket_types SET reserved = GREATEST(0, reserved - ${h.qty}) WHERE id = ${h.ticketTypeId}`;
      }
      return false;
    }
    held.push(l);
  }
  return true;
}

/**
 * Mark an order paid and issue its tickets (or, for an upgrade, move the tickets to the new type).
 * Idempotent, and safe to run twice at once.
 */
export async function markPaid(reference: string, providerRef?: string | null) {
  type Paid = { id: string; event_id: string; kind: string };
  const rows = await q<Paid>`
    UPDATE orders SET status = 'paid', paid_at = COALESCE(paid_at, now()),
      provider_ref = COALESCE(${providerRef ?? null}, provider_ref)
    WHERE reference = ${reference} AND status IN ('pending', 'expired', 'failed')
    RETURNING id, event_id, kind`;
  const order =
    rows[0] ?? (await q<Paid>`SELECT id, event_id, kind FROM orders WHERE reference = ${reference} AND status = 'paid'`)[0];
  if (!order) return false;
  if (order.kind === "upgrade") await applyUpgrade(order.id);
  else await issueTickets(order.id, order.event_id);
  return true;
}

/**
 * Move the tickets of a paid upgrade to their new type, once. A ticket only moves if it is still
 * the type it was when the upgrade was bought, and the seat it leaves goes back on sale.
 * The upgrade's own hold on the new type (taken at checkout) becomes the ticket's seat.
 */
export async function applyUpgrade(orderId: string) {
  const sql = db();
  await sql.transaction([
    sql`SELECT pg_advisory_xact_lock(hashtext(${orderId}))`,
    sql`
      WITH moved AS (
        UPDATE tickets k SET ticket_type_id = u.to_type_id
        FROM upgrade_items u
        WHERE u.order_id = ${orderId}::uuid AND u.applied_at IS NULL
          AND k.id = u.ticket_id AND k.ticket_type_id = u.from_type_id
        RETURNING u.ticket_id, u.from_type_id
      ), freed AS (
        UPDATE ticket_types t SET reserved = GREATEST(0, t.reserved - c.n)
        FROM (SELECT from_type_id, count(*)::int AS n FROM moved GROUP BY from_type_id) c
        WHERE t.id = c.from_type_id
        RETURNING t.id
      )
      UPDATE upgrade_items SET applied_at = now()
      WHERE order_id = ${orderId}::uuid AND ticket_id IN (SELECT ticket_id FROM moved)`,
  ]);
  const stuck = await q<{ n: number }>`
    SELECT count(*)::int AS n FROM upgrade_items WHERE order_id = ${orderId} AND applied_at IS NULL`;
  if (stuck[0]?.n) console.error(`[orders] upgrade ${orderId}: ${stuck[0].n} ticket(s) could not be moved; refund or fix by hand`);
}

/**
 * Create the tickets for a paid order if it has none yet. One statement inside a per-order lock,
 * so two callers at the same moment can never issue the tickets twice.
 */
export async function issueTickets(orderId: string, eventId: string) {
  const items = await q<{ ticket_type_id: string; qty: number }>`
    SELECT ticket_type_id, qty FROM order_items WHERE order_id = ${orderId}`;
  const codes: string[] = [];
  const types: string[] = [];
  for (const it of items) {
    for (let i = 0; i < it.qty; i++) {
      codes.push(randomCode(10));
      types.push(it.ticket_type_id);
    }
  }
  if (codes.length === 0) return;
  const sql = db();
  await sql.transaction([
    sql`SELECT pg_advisory_xact_lock(hashtext(${orderId}))`,
    sql`
      INSERT INTO tickets (code, order_id, event_id, ticket_type_id)
      SELECT x.code, ${orderId}::uuid, ${eventId}::uuid, x.type::uuid
      FROM unnest(${codes}::text[], ${types}::text[]) AS x(code, type)
      WHERE NOT EXISTS (SELECT 1 FROM tickets WHERE order_id = ${orderId}::uuid)`,
  ]);
}

/** Re-hold tickets for an order that is being revived after release. */
async function rehold(orderId: string) {
  await q`
    UPDATE ticket_types t SET reserved = LEAST(t.quantity, t.reserved + i.qty)
    FROM order_items i WHERE i.order_id = ${orderId} AND i.ticket_type_id = t.id`;
}

export async function markFailed(reference: string, message?: string) {
  const rows = await q<{ id: string }>`
    UPDATE orders SET status = 'failed', provider_msg = ${message ?? null}
    WHERE reference = ${reference} AND status = 'pending'
    RETURNING id`;
  if (rows[0]) await releaseItems(rows[0].id);
}

/**
 * Ask Lipila for the latest status of an order and apply it.
 * Never trusts a callback body on its own: every state change is confirmed here.
 */
export async function syncOrder(reference: string) {
  const rows = await q<{ id: string; status: string }>`SELECT id, status FROM orders WHERE reference = ${reference}`;
  const order = rows[0];
  if (!order || order.status === "paid") return order?.status ?? null;

  const r = await checkStatus(reference);
  if (!r) return order.status;
  if (isSuccess(r.status)) {
    if (order.status !== "pending") await rehold(order.id);
    await markPaid(reference, r.externalId ?? r.identifier ?? null);
    queueTicketEmail(reference);
    return "paid";
  }
  if (isFailure(r.status) && order.status === "pending") {
    await markFailed(reference, r.message);
    return "failed";
  }
  return order.status;
}

export function newReference() {
  return `ZT${randomCode(10)}`;
}

export function callbackUrl() {
  return `${site.url}/api/lipila/callback`;
}

/**
 * Safety net, run by the scheduled job: confirms payments whose callback never came,
 * repairs paid orders without tickets, and retries ticket emails that failed.
 */
export async function sweep() {
  const out = { expiredChecked: 0, revived: 0, ticketsRepaired: 0, emailsSent: 0, saleAlertsSent: 0 };
  await expireStaleOrders();

  const expired = await q<{ id: string; reference: string }>`
    SELECT id, reference FROM orders
    WHERE status = 'expired' AND total > 0 AND created_at > now() - interval '24 hours'
    ORDER BY created_at DESC LIMIT 25`;
  for (const o of expired) {
    out.expiredChecked++;
    try {
      const r = await checkStatus(o.reference);
      if (r && isSuccess(r.status)) {
        await rehold(o.id);
        await markPaid(o.reference, r.externalId ?? r.identifier ?? null);
        out.revived++;
      }
    } catch (err) {
      console.error("[sweep] status check failed", o.reference, err);
    }
  }

  const noTickets = await q<{ id: string; event_id: string }>`
    SELECT o.id, o.event_id FROM orders o
    WHERE o.status = 'paid' AND o.kind = 'purchase' AND o.paid_at > now() - interval '7 days'
      AND NOT EXISTS (SELECT 1 FROM tickets k WHERE k.order_id = o.id)
    LIMIT 25`;
  for (const o of noTickets) {
    await issueTickets(o.id, o.event_id);
    out.ticketsRepaired++;
  }

  // Paid upgrades whose tickets were never moved (the process stopped mid-way).
  const unapplied = await q<{ id: string }>`
    SELECT DISTINCT o.id FROM orders o JOIN upgrade_items u ON u.order_id = o.id
    WHERE o.status = 'paid' AND o.kind = 'upgrade' AND u.applied_at IS NULL
      AND o.paid_at > now() - interval '7 days'
    LIMIT 25`;
  for (const o of unapplied) await applyUpgrade(o.id);

  const unsent = await q<{ reference: string }>`
    SELECT reference FROM orders
    WHERE status = 'paid' AND buyer_email IS NOT NULL AND ticket_email_sent_at IS NULL
      AND ticket_email_attempts < ${MAX_EMAIL_ATTEMPTS} AND paid_at > now() - interval '7 days'
    ORDER BY paid_at LIMIT 10`;
  for (const o of unsent) {
    if ((await sendTicketEmail(o.reference)) === "sent") out.emailsSent++;
  }

  // Sale alerts that failed or never ran. Only recent orders, so old sales are never announced late.
  const unalerted = await q<{ reference: string }>`
    SELECT reference FROM orders
    WHERE status = 'paid' AND sale_alert_sent_at IS NULL AND sale_alert_attempts < ${MAX_EMAIL_ATTEMPTS}
      AND paid_at > now() - interval '1 day'
    ORDER BY paid_at LIMIT 10`;
  for (const o of unalerted) {
    if ((await sendSaleAlert(o.reference)) === "sent") out.saleAlertsSent++;
  }
  return out;
}
