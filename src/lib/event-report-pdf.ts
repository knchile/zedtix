import "server-only";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, rgb, type PDFFont, type PDFPage, type RGB } from "pdf-lib";
import { q } from "./db";
import { LOGO_WHITE_PNG_BASE64 } from "./brand-assets";
import { FONT_BODY, FONT_BODY_BOLD, FONT_DISPLAY, FONT_MONO } from "./ticket-fonts";
import { payoutSummary, PAYOUT_FEE_PERCENT, type Payout } from "./payouts";
import { site } from "./config";

type ReportEvent = { id: string; title: string; venue: string; city: string; starts_at: string; organiser: string; organiser_email: string; organiser_phone: string };
type SaleLine = { name: string; price: number; qty: number; amount: number };
type TypeLine = { name: string; price: number; quantity: number; tickets: number; checked_in: number };

export type EventReport = {
  event: ReportEvent;
  sales: SaleLine[];
  upgrades: { qty: number; amount: number };
  types: TypeLine[];
  orders: number;
  earned: number;
  paid: number;
  deducted: number;
  balance: number;
  payouts: Payout[];
};

/** Everything the organiser report shows, straight from the sales records. */
export async function loadEventReport(eventId: string): Promise<EventReport | null> {
  const event = (await q<ReportEvent>`
    SELECT e.id, e.title, e.venue, e.city, e.starts_at, u.name AS organiser, u.email AS organiser_email, u.phone AS organiser_phone
    FROM events e JOIN users u ON u.id = e.organiser_id WHERE e.id = ${eventId}`)[0];
  if (!event) return null;
  const [sales, [upgrades], types, [counts], money] = await Promise.all([
    // Tickets as bought, at the price paid (a later price change doesn't rewrite history).
    q<SaleLine>`
      SELECT t.name, i.unit_price AS price, sum(i.qty)::int AS qty, sum(i.qty * i.unit_price)::int AS amount
      FROM order_items i JOIN orders o ON o.id = i.order_id JOIN ticket_types t ON t.id = i.ticket_type_id
      WHERE o.event_id = ${eventId} AND o.status = 'paid' AND o.kind = 'purchase'
      GROUP BY t.name, t.sort, i.unit_price ORDER BY t.sort, i.unit_price`,
    q<{ qty: number; amount: number }>`
      SELECT COALESCE(sum(i.qty), 0)::int AS qty, COALESCE(sum(o.subtotal), 0)::int AS amount
      FROM orders o LEFT JOIN order_items i ON i.order_id = o.id
      WHERE o.event_id = ${eventId} AND o.status = 'paid' AND o.kind = 'upgrade'`,
    // Tickets as they stand now (after upgrades), with door check-ins.
    q<TypeLine>`
      SELECT t.name, t.price, t.quantity,
        (SELECT count(*) FROM tickets k WHERE k.ticket_type_id = t.id)::int AS tickets,
        (SELECT count(*) FROM tickets k WHERE k.ticket_type_id = t.id AND k.checked_in_at IS NOT NULL)::int AS checked_in
      FROM ticket_types t WHERE t.event_id = ${eventId} ORDER BY t.sort, t.price`,
    q<{ orders: number }>`SELECT count(*)::int AS orders FROM orders WHERE event_id = ${eventId} AND status = 'paid' AND kind = 'purchase'`,
    payoutSummary(eventId),
  ]);
  return { event, sales, upgrades, types, orders: counts.orders, ...money };
}

const hex = (h: string) => rgb(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255);
const NIGHT = hex("#0b3b24");
const RED = hex("#de2010");
const BLACK = hex("#0a0d0b");
const ORANGE = hex("#ef7d00");
const GREEN = hex("#1e9a00");
const BRAND = hex("#15803d");
const INK = hex("#18181b");
const MUTED = hex("#71717a");
const LINE = hex("#e4e4e7");
const TINT = hex("#f4f6f4");
const WHITE = rgb(1, 1, 1);
const TZ = "Africa/Lusaka";

const k = (n: number) => `K${n.toLocaleString("en-ZM")}`;
const day = (d: string | Date) => new Date(d).toLocaleDateString("en-GB", { timeZone: TZ, day: "numeric", month: "short", year: "numeric" });
const when = (d: string) => new Date(d).toLocaleString("en-GB", { timeZone: TZ, weekday: "short", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** The fonts cover Latin only: swap typographic marks and drop what they can't draw (emoji etc.). */
function clean(s: string) {
  return s
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7E\xA0-\xFF\u2013\u2014\u2022]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function fit(text: string, font: PDFFont, size: number, max: number) {
  let t = clean(text);
  if (font.widthOfTextAtSize(t, size) <= max) return t;
  while (t.length > 1 && font.widthOfTextAtSize(`${t}...`, size) > max) t = t.slice(0, -1);
  return `${t.trimEnd()}...`;
}

/** A4 sales and settlement report for one event, on ZedTix letterhead. */
export async function buildEventReportPdf(r: EventReport): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  pdf.setTitle(clean(`Event report: ${r.event.title}`));
  pdf.setAuthor("ZedTix");
  pdf.setCreator("ZedTix");
  const display = await pdf.embedFont(Buffer.from(FONT_DISPLAY, "base64"), { subset: true });
  const body = await pdf.embedFont(Buffer.from(FONT_BODY, "base64"), { subset: true });
  const bold = await pdf.embedFont(Buffer.from(FONT_BODY_BOLD, "base64"), { subset: true });
  const mono = await pdf.embedFont(Buffer.from(FONT_MONO, "base64"), { subset: true });
  const logo = await pdf.embedPng(Buffer.from(LOGO_WHITE_PNG_BASE64, "base64"));

  const W = 595.28, H = 841.89, M = 44, CW = W - 2 * M;
  const now = new Date();
  const reportNo = `ZTR-${r.event.id.slice(0, 8).toUpperCase()}`;
  let page = null as unknown as PDFPage;
  let y = 0;

  const text = (s: string, x: number, yy: number, size: number, font: PDFFont, color: RGB = INK) =>
    page.drawText(clean(s), { x, y: yy, size, font, color });
  const right = (s: string, xr: number, yy: number, size: number, font: PDFFont, color: RGB = INK) =>
    text(s, xr - font.widthOfTextAtSize(clean(s), size), yy, size, font, color);
  const rule = (yy: number, color: RGB = LINE, t = 0.75) => page.drawLine({ start: { x: M, y: yy }, end: { x: W - M, y: yy }, thickness: t, color });

  function flag(yy: number, h: number) {
    const seg = W / 4;
    [RED, BLACK, ORANGE, GREEN].forEach((c, i) => page.drawRectangle({ x: i * seg, y: yy, width: seg + 0.5, height: h, color: c }));
  }

  function footer(n: number) {
    flag(0, 5);
    rule(46);
    text(`${site.url.replace(/^https?:\/\//, "")}  •  sales@ntangitech.com  •  WhatsApp +${site.supportWhatsApp}`, M, 30, 8, body, MUTED);
    right(`${reportNo}  •  Page ${n}`, W - M, 30, 8, body, MUTED);
    text("ZedTix is a product of Ntangi Technologies, Lusaka, Zambia. Figures are taken from ZedTix sales records.", M, 18, 7, body, MUTED);
  }

  let pageNo = 0;
  function newPage(first: boolean) {
    page = pdf.addPage([W, H]);
    pageNo++;
    const bandH = first ? 104 : 54;
    page.drawRectangle({ x: 0, y: H - bandH, width: W, height: bandH, color: NIGHT });
    flag(H - bandH - 5, 5);
    const lh = first ? 30 : 20;
    const lw = (logo.width / logo.height) * lh;
    page.drawImage(logo, { x: M, y: H - (first ? 52 : 37), width: lw, height: lh });
    if (first) {
      right("EVENT SALES REPORT", W - M, H - 40, 9, bold, hex("#fcd34d"));
      right(`Issued ${day(now)}`, W - M, H - 55, 9, body, WHITE);
      right(reportNo, W - M, H - 68, 9, mono, hex("#bbf7d0"));
      text("Ticket sales, attendance and payout statement", M, H - 84, 11, body, hex("#d1fae5"));
    } else {
      right(fit(r.event.title, bold, 9, 300), W - M, H - 32, 9, bold, WHITE);
    }
    footer(pageNo);
    y = H - bandH - 5 - (first ? 34 : 28);
  }
  function need(h: number) {
    if (y - h < 64) newPage(false);
  }
  function heading(s: string) {
    need(46);
    text(s.toUpperCase(), M, y, 9, bold, BRAND);
    y -= 7;
    rule(y, BRAND, 1);
    y -= 16;
  }

  newPage(true);

  // Event and organiser
  text(fit(r.event.title, display, 22, CW), M, y, 22, display, INK);
  y -= 20;
  text(fit(`${when(r.event.starts_at)}  •  ${r.event.venue}, ${r.event.city}`, body, 10.5, CW), M, y, 10.5, body, MUTED);
  y -= 24;
  page.drawRectangle({ x: M, y: y - 34, width: CW, height: 44, color: TINT });
  text("PREPARED FOR", M + 12, y - 4, 7.5, bold, MUTED);
  text(fit(r.event.organiser, bold, 11, CW / 2 - 24), M + 12, y - 20, 11, bold, INK);
  text("CONTACT", M + CW / 2, y - 4, 7.5, bold, MUTED);
  const phone = r.event.organiser_phone ? r.event.organiser_phone.replace(/^260/, "0") : "";
  text(fit([r.event.organiser_email, phone].filter(Boolean).join("  •  "), body, 9.5, CW / 2 - 12), M + CW / 2, y - 20, 9.5, body, INK);
  y -= 56;

  // Headline figures
  const sold = r.types.reduce((a, t) => a + t.tickets, 0);
  const capacity = r.types.reduce((a, t) => a + t.quantity, 0);
  const admitted = r.types.reduce((a, t) => a + t.checked_in, 0);
  const cards: [string, string, string][] = [
    ["Tickets sold", String(sold), capacity ? `of ${capacity} available` : ""],
    ["Admitted at the door", String(admitted), sold ? `${Math.round((admitted / sold) * 100)}% of tickets` : ""],
    ["Ticket money", k(r.earned), `${r.orders} order${r.orders === 1 ? "" : "s"}`],
    ["Paid out to you", k(r.paid), r.balance <= 0 && r.paid > 0 ? "Paid in full" : r.balance > 0 ? `${k(r.balance)} still due` : ""],
  ];
  const gap = 10, cw = (CW - gap * 3) / 4, ch = 64;
  cards.forEach(([label, value, sub], i) => {
    const x = M + i * (cw + gap);
    const highlight = i === 3;
    page.drawRectangle({ x, y: y - ch, width: cw, height: ch, color: highlight ? NIGHT : WHITE, borderColor: highlight ? NIGHT : LINE, borderWidth: 1 });
    text(label.toUpperCase(), x + 10, y - 16, 6.8, bold, highlight ? hex("#bbf7d0") : MUTED);
    text(fit(value, display, 19, cw - 20), x + 10, y - 38, 19, display, highlight ? WHITE : INK);
    if (sub) text(fit(sub, body, 8, cw - 20), x + 10, y - 54, 8, body, highlight ? hex("#d1fae5") : MUTED);
  });
  y -= ch + 24;

  // Sales
  heading("Ticket sales");
  const col = { item: M, price: M + CW * 0.52, qty: M + CW * 0.72, amount: W - M };
  const th = () => {
    text("Ticket", col.item, y, 8, bold, MUTED);
    right("Price", col.price + 40, y, 8, bold, MUTED);
    right("Quantity", col.qty + 40, y, 8, bold, MUTED);
    right("Amount", col.amount, y, 8, bold, MUTED);
    y -= 8; rule(y); y -= 15;
  };
  th();
  const lines: { name: string; price: string; qty: number; amount: number }[] = r.sales.map((s) => ({ name: s.name, price: s.price === 0 ? "Free" : k(s.price), qty: s.qty, amount: s.amount }));
  if (r.upgrades.qty > 0) lines.push({ name: "Upgrades (price difference paid)", price: "", qty: r.upgrades.qty, amount: r.upgrades.amount });
  if (lines.length === 0) { text("No paid sales.", col.item, y, 10, body, MUTED); y -= 18; }
  for (const l of lines) {
    need(20);
    text(fit(l.name, body, 10, CW * 0.48), col.item, y, 10, body);
    if (l.price) right(l.price, col.price + 40, y, 10, body);
    right(String(l.qty), col.qty + 40, y, 10, body);
    right(k(l.amount), col.amount, y, 10, body);
    y -= 6; rule(y); y -= 12.5;
  }
  need(22);
  text("Total ticket money", col.item, y, 10.5, bold);
  right(k(r.earned), col.amount, y, 10.5, bold);
  y -= 14;
  text("Booking fees were paid by buyers on top of the ticket price and are not part of ticket money.", col.item, y, 8, body, MUTED);
  y -= 24;

  // Attendance
  heading("Attendance by ticket type");
  const ac = { name: M, sold: M + CW * 0.55, inn: M + CW * 0.75, rate: W - M };
  text("Ticket type", ac.name, y, 8, bold, MUTED);
  right("Tickets", ac.sold + 40, y, 8, bold, MUTED);
  right("Admitted", ac.inn + 40, y, 8, bold, MUTED);
  right("Turn-up", ac.rate, y, 8, bold, MUTED);
  y -= 8; rule(y); y -= 15;
  for (const t of r.types.filter((x) => x.tickets > 0)) {
    need(20);
    text(fit(t.name, body, 10, CW * 0.5), ac.name, y, 10, body);
    right(String(t.tickets), ac.sold + 40, y, 10, body);
    right(String(t.checked_in), ac.inn + 40, y, 10, body);
    right(`${Math.round((t.checked_in / t.tickets) * 100)}%`, ac.rate, y, 10, body);
    y -= 6; rule(y); y -= 12.5;
  }
  need(20);
  text("All tickets", ac.name, y, 10.5, bold);
  right(String(sold), ac.sold + 40, y, 10.5, bold);
  right(String(admitted), ac.inn + 40, y, 10.5, bold);
  right(sold ? `${Math.round((admitted / sold) * 100)}%` : "-", ac.rate, y, 10.5, bold);
  y -= 14;
  if (r.upgrades.qty > 0) { text("Upgraded tickets are counted under the type they were upgraded to.", ac.name, y, 8, body, MUTED); y -= 10; }
  y -= 16;

  // Settlement
  heading("Payout statement");
  const row = (label: string, value: string, strong = false, color: RGB = INK) => {
    need(20);
    text(label, M, y, strong ? 10.5 : 10, strong ? bold : body, color);
    right(value, W - M, y, strong ? 10.5 : 10, strong ? bold : body, color);
    y -= 6; rule(y); y -= 12.5;
  };
  row("Total ticket money", k(r.earned));
  row(`Less mobile-money processing fees${r.deducted > 0 ? ` (${Math.round((r.deducted / Math.max(1, r.earned)) * 100)}%)` : ` (${PAYOUT_FEE_PERCENT}%)`}`, r.deducted > 0 ? `- ${k(r.deducted)}` : k(0));
  row("Paid out to you", k(r.paid), true, BRAND);
  row(r.balance < 0 ? "Overpaid" : "Balance due", k(Math.abs(r.balance)), true);
  y -= 4;

  const settled = r.balance <= 0 && r.paid > 0;
  const stamp = settled ? "PAID IN FULL" : r.paid > 0 ? "PART PAID" : "NOT YET PAID";
  const sc = settled ? BRAND : ORANGE;
  const sw = bold.widthOfTextAtSize(stamp, 13) + 28;
  need(Math.max(48, 16 + r.payouts.length * 26));
  const top = y;
  page.drawRectangle({ x: W - M - sw, y: top - 30, width: sw, height: 32, borderColor: sc, borderWidth: 2, color: WHITE });
  text(stamp, W - M - sw + 14, top - 18, 13, bold, sc);
  const listW = CW - sw - 24;
  if (r.payouts.length) {
    text("Payments made", M, y, 8.5, bold, MUTED);
    y -= 14;
    for (const p of r.payouts) {
      need(26);
      text(day(p.paid_at), M, y, 9.5, body);
      text(fit(`${p.method}${p.reference ? `  •  Ref ${p.reference}` : ""}`, body, 9.5, listW - 150), M + 74, y, 9.5, body);
      right(k(p.amount), M + listW, y, 9.5, bold);
      if (p.deducted > 0) { y -= 11; text(`${k(p.deducted)} processing fees deducted`, M + 74, y, 8, body, MUTED); }
      y -= 15;
    }
  }
  y = Math.min(y, top - 44);
  need(16);
  text(settled ? "Settled. Thank you for selling with ZedTix." : "Questions about this statement? Contact us on WhatsApp or by email.", M, y, 9, body, MUTED);

  return pdf.save();
}

export function reportFileName(title: string) {
  const slug = clean(title).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50) || "event";
  return `ZedTix-report-${slug}.pdf`;
}
