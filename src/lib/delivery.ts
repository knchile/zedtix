import "server-only";
import QRCode from "qrcode";
import { q } from "./db";
import { ticketEmail } from "./emails";
import { emailConfigured, sendEmail } from "./mailer";
import { buildTicketsPdf } from "./ticket-pdf";
import { posterBanner } from "./poster";
import { site } from "./config";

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
};

export async function loadOrderTickets(reference: string) {
  const order = (await q<OrderRow>`
    SELECT o.id, o.reference, o.buyer_name, o.buyer_email, o.total, o.status, e.title, e.venue, e.city, e.starts_at, e.image_url
    FROM orders o JOIN events e ON e.id = o.event_id WHERE o.reference = ${reference}`)[0];
  if (!order) return null;
  const tickets = await q<{ code: string; type: string }>`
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
    const mail = ticketEmail(order, withCid, { bannerCid: banner ? "banner@zedtix" : null });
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
