import "server-only";
import QRCode from "qrcode";
import { q } from "./db";
import { saleAlertEmail, ticketEmail } from "./emails";
import { emailConfigured, sendEmail } from "./mailer";
import { buildTicketsPdf } from "./ticket-pdf";
import { posterBanner } from "./poster";
import { adminEmails, site } from "./config";
import { upgradeOptions } from "./upgrades";

export const MAX_EMAIL_ATTEMPTS = 5;

type OrderRow = {
  id: string;
  reference: string;
  buyer_name: string;
  buyer_email: string | null;
  total: number;
  status: string;
  title: string;
  venue: string;
  city: string;
  starts_at: string;
  image_url: string | null;
  kind: string;
};

export async function loadOrderTickets(reference: string) {
  const order = (await q<OrderRow>`
    SELECT o.id, o.reference, o.buyer_name, o.buyer_email, o.total, o.status, o.kind, e.title, e.venue, e.city, e.starts_at, e.image_url
    FROM orders o JOIN events e ON e.id = o.event_id WHERE o.reference = ${reference}`)[0];
  if (!order) return null;
  // An upgrade's tickets are the ones it moved, wherever they were bought.
  const tickets = order.kind === "upgrade"
    ? await q<{ code: string; type: string }>`
        SELECT k.code, t.name AS type FROM upgrade_items u
        JOIN tickets k ON k.id = u.ticket_id JOIN ticket_types t ON t.id = k.ticket_type_id
        WHERE u.order_id = ${order.id} AND u.applied_at IS NOT NULL ORDER BY k.created_at, k.code`
    : await q<{ code: string; type: string }>`
        SELECT k.code, t.name AS type FROM tickets k JOIN ticket_types t ON t.id = k.ticket_type_id
        WHERE k.order_id = ${order.id} ORDER BY t.sort, k.created_at, k.code`;
  return { order, tickets };
}

export function ticketPdfName(reference: string) {
  return `ZedTix-tickets-${reference}.pdf`;
}

/**
 * Email the buyer their tickets, once. Safe to call from several places at the same time:
 * the order is claimed first, and released again if sending fails so a later call can retry.
 * `force` re-sends even if it was sent before (organiser or buyer asked for it again).
 */
export async function sendTicketEmail(reference: string, opts: { force?: boolean } = {}) {
  if (!emailConfigured()) return "not_configured";

  const claimed = opts.force
    ? await q<{ id: string }>`
        UPDATE orders SET ticket_email_attempts = ticket_email_attempts + 1
        WHERE reference = ${reference} AND status = 'paid' AND buyer_email IS NOT NULL
        RETURNING id`
    : await q<{ id: string }>`
        UPDATE orders SET ticket_email_sent_at = now(), ticket_email_attempts = ticket_email_attempts + 1
        WHERE reference = ${reference} AND status = 'paid' AND buyer_email IS NOT NULL
          AND ticket_email_sent_at IS NULL AND ticket_email_attempts < ${MAX_EMAIL_ATTEMPTS}
        RETURNING id`;
  if (!claimed[0]) return "skipped";

  try {
    const data = await loadOrderTickets(reference);
    if (!data || data.tickets.length === 0) throw new Error("order has no tickets yet");
    const { order, tickets } = data;

    const withCid = tickets.map((t, i) => ({ ...t, cid: `qr${i + 1}@zedtix` }));
    const qrImages = await Promise.all(
      withCid.map(async (t) => ({
        filename: `ticket-${t.code}.png`,
        content: await QRCode.toBuffer(`${site.url}/t/${t.code}`, { type: "png", margin: 1, width: 400, errorCorrectionLevel: "M" }),
        contentType: "image/png",
        cid: t.cid,
      }))
    );
    const banner = await posterBanner(order.image_url);
    const pdf = await buildTicketsPdf(order, tickets, { banner });
    // Point the buyer to the upgrade, priced from the smallest step up.
    let upgrade: { name: string; from: number } | null = null;
    if (order.kind === "purchase") {
      const u = await upgradeOptions(order.id).catch(() => null);
      const top = u?.targets[u.targets.length - 1];
      const below = (u?.tickets ?? []).filter((t) => top && t.price < top.price).map((t) => t.price);
      if (top && below.length) upgrade = { name: top.name, from: top.price - Math.max(...below) };
    }
    const mail = ticketEmail(order, withCid, { bannerCid: banner ? "banner@zedtix" : null, upgrade });
    if (banner) qrImages.unshift({ filename: "event.jpg", content: banner, contentType: "image/jpeg", cid: "banner@zedtix" });

    await sendEmail({
      to: order.buyer_email!,
      subject: mail.subject,
      html: mail.html,
      text: mail.text,
      attachments: [{ filename: ticketPdfName(order.reference), content: pdf, contentType: "application/pdf" }, ...qrImages],
    });
    await q`UPDATE orders SET ticket_email_sent_at = now(), ticket_email_error = NULL WHERE id = ${order.id}`;
    return "sent";
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[email] ticket email for ${reference} failed:`, message);
    if (!opts.force) {
      await q`UPDATE orders SET ticket_email_sent_at = NULL, ticket_email_error = ${message.slice(0, 300)} WHERE reference = ${reference}`;
    } else {
      await q`UPDATE orders SET ticket_email_error = ${message.slice(0, 300)} WHERE reference = ${reference}`;
    }
    return "failed";
  }
}

/**
 * Tell the event host and the ZedTix admins about a paid (or free) order, once.
 * Claimed like the ticket email: released again only if no alert went out, so a later run retries.
 */
export async function sendSaleAlert(reference: string) {
  if (!emailConfigured()) return "not_configured";
  const claimed = await q<{ id: string }>`
    UPDATE orders SET sale_alert_sent_at = now(), sale_alert_attempts = sale_alert_attempts + 1
    WHERE reference = ${reference} AND status = 'paid' AND sale_alert_sent_at IS NULL
      AND sale_alert_attempts < ${MAX_EMAIL_ATTEMPTS}
    RETURNING id`;
  if (!claimed[0]) return "skipped";
  const orderId = claimed[0].id;

  try {
    const o = (await q<{
      reference: string; buyer_name: string; buyer_phone: string; buyer_email: string | null;
      subtotal: number; fee: number; total: number; event_id: string; title: string; starts_at: string;
      organiser: string; organiser_email: string; kind: string;
    }>`
      SELECT o.reference, o.buyer_name, o.buyer_phone, o.buyer_email, o.subtotal, o.fee, o.total, o.kind,
        e.id AS event_id, e.title, e.starts_at, u.name AS organiser, u.email AS organiser_email
      FROM orders o JOIN events e ON e.id = o.event_id JOIN users u ON u.id = e.organiser_id
      WHERE o.id = ${orderId}`)[0];
    const [lines, totals] = await Promise.all([
      q<{ name: string; qty: number; unit_price: number }>`
        SELECT t.name, i.qty, i.unit_price FROM order_items i JOIN ticket_types t ON t.id = i.ticket_type_id
        WHERE i.order_id = ${orderId} ORDER BY t.sort, t.price`,
      q<{ sold: number; capacity: number; revenue: number }>`
        SELECT
          (SELECT count(*) FROM tickets k JOIN ticket_types t ON t.id = k.ticket_type_id WHERE t.event_id = ${o.event_id})::int AS sold,
          (SELECT coalesce(sum(quantity), 0) FROM ticket_types WHERE event_id = ${o.event_id})::int AS capacity,
          (SELECT coalesce(sum(subtotal), 0) FROM orders WHERE event_id = ${o.event_id} AND status = 'paid')::int AS revenue`,
    ]);
    const alert = {
      ...o, eventId: o.event_id, lines,
      soldTotal: totals[0].sold, capacity: totals[0].capacity, revenue: totals[0].revenue,
    };

    const host = o.organiser_email.trim().toLowerCase();
    const admins = adminEmails().filter((a) => a !== host);
    const jobs: Promise<unknown>[] = [];
    const hostMail = saleAlertEmail(alert, "host");
    jobs.push(sendEmail({ to: host, subject: hostMail.subject, html: hostMail.html, text: hostMail.text }));
    if (admins.length) {
      const adminMail = saleAlertEmail(alert, "admin");
      jobs.push(sendEmail({ to: admins.join(", "), subject: adminMail.subject, html: adminMail.html, text: adminMail.text }));
    }
    const results = await Promise.allSettled(jobs);
    const failed = results.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
    for (const f of failed) console.error(`[email] sale alert for ${reference} failed:`, f.reason);
    if (failed.length === results.length) throw failed[0].reason;
    return "sent";
  } catch (err) {
    console.error(`[email] sale alert for ${reference} failed:`, err instanceof Error ? err.message : err);
    await q`UPDATE orders SET sale_alert_sent_at = NULL WHERE id = ${orderId}`;
    return "failed";
  }
}
