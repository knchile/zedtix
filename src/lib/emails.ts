import "server-only";
import { site } from "./config";
import { eventDate, kwacha } from "./format";

/** Escape text for HTML. Every value from users goes through this. */
export function esc(s: string | number) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const FONT = "font-family:Arial,Helvetica,sans-serif;";

function button(href: string, label: string) {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0 8px;"><tr><td style="background:#157a00;border-radius:6px;">
<a href="${esc(href)}" style="${FONT}display:inline-block;padding:14px 26px;font-size:16px;font-weight:bold;color:#ffffff;text-decoration:none;">${esc(label)}</a>
</td></tr></table>`;
}

/** Shared ZedTix email frame: dark green header, flag stripe, white card, footer. */
function layout(opts: { preheader: string; body: string; bannerCid?: string | null; bannerAlt?: string }) {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>ZedTix</title></head>
<body style="margin:0;padding:0;background:#f4f6f4;">
<span style="display:none!important;visibility:hidden;opacity:0;height:0;width:0;overflow:hidden;">${esc(opts.preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f4f6f4;"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;">
<tr><td style="background:#0b3b24;border-radius:12px 12px 0 0;padding:22px 28px;">
<img src="${site.url}/brand/zedtix-logo-white.png" width="140" alt="ZedTix" style="display:block;border:0;height:auto;width:140px;color:#ffffff;${FONT}font-size:24px;font-weight:bold;">
</td></tr>
${opts.bannerCid ? `<tr><td style="background:#0b3b24;font-size:0;line-height:0;"><img src="cid:${esc(opts.bannerCid)}" width="560" alt="${esc(opts.bannerAlt ?? "")}" style="display:block;border:0;width:100%;max-width:560px;height:auto;"></td></tr>` : ""}
<tr><td style="font-size:0;line-height:0;height:6px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
<td width="33%" style="background:#de2010;height:6px;font-size:0;line-height:0;">&nbsp;</td><td width="34%" style="background:#0a0d0b;height:6px;font-size:0;line-height:0;">&nbsp;</td><td width="33%" style="background:#ef7d00;height:6px;font-size:0;line-height:0;">&nbsp;</td>
</tr></table></td></tr>
<tr><td style="background:#ffffff;border-radius:0 0 12px 12px;padding:28px;${FONT}color:#18181b;font-size:15px;line-height:1.55;">
${opts.body}
</td></tr>
<tr><td style="padding:20px 8px;${FONT}font-size:12px;line-height:1.6;color:#71717a;text-align:center;">
Need help? <a href="https://wa.me/${site.supportWhatsApp}" style="color:#157a00;font-weight:bold;">WhatsApp us</a> or reply to this email.<br>
ZedTix: tickets for Zambian events, paid with mobile money.<br>Made in Zambia by Ntangi Technologies.
</td></tr>
</table></td></tr></table></body></html>`;
}

export type EmailOrder = {
  reference: string;
  buyer_name: string;
  total: number;
  title: string;
  venue: string;
  city: string;
  starts_at: string;
  kind?: string;
};
export type EmailTicket = { code: string; type: string; cid: string };

export function ticketEmail(
  order: EmailOrder,
  tickets: EmailTicket[],
  opts: { bannerCid?: string | null; upgrade?: { name: string; from: number } | null } = {}
) {
  const first = order.buyer_name.trim().split(/\s+/)[0] || "there";
  const url = `${site.url}/orders/${order.reference}`;
  const when = eventDate(order.starts_at);
  const n = tickets.length;
  const upgrade = order.kind === "upgrade";
  const newType = tickets[0]?.type ?? "";
  const subject = upgrade
    ? `Upgraded to ${newType}: ${order.title}`
    : `Your ${n === 1 ? "ticket" : `${n} tickets`} for ${order.title}`;

  const cards = tickets
    .map(
      (t, i) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:16px 0;border:1px solid #e4e4e7;border-radius:10px;">
<tr><td style="background:#0b3b24;border-radius:10px 10px 0 0;padding:10px 16px;${FONT}font-size:12px;font-weight:bold;letter-spacing:1px;color:#ffffff;">${esc(t.type.toUpperCase())}<span style="float:right;opacity:.7;">TICKET ${i + 1} OF ${n}</span></td></tr>
<tr><td align="center" style="padding:18px 16px 16px;">
<img src="cid:${esc(t.cid)}" width="200" height="200" alt="QR code for ticket ${esc(t.code)}" style="display:block;border:0;width:200px;height:200px;">
<div style="${FONT}font-family:'Courier New',Courier,monospace;font-size:20px;font-weight:bold;letter-spacing:4px;margin-top:10px;color:#0a0d0b;">${esc(t.code)}</div>
</td></tr></table>`
    )
    .join("");

  const body = `<p style="margin:0 0 4px;font-size:13px;font-weight:bold;color:#157a00;text-transform:uppercase;letter-spacing:1px;">${upgrade ? "Upgrade confirmed" : order.total === 0 ? "Booking confirmed" : "Payment received"}</p>
<h1 style="margin:0 0 12px;${FONT}font-size:24px;line-height:1.25;color:#0a0d0b;">${upgrade ? `You're ${esc(newType)} now, ${esc(first)}!` : `You're in, ${esc(first)}!`}</h1>
<p style="margin:0 0 4px;font-size:17px;font-weight:bold;">${esc(order.title)}</p>
<p style="margin:0;color:#52525b;">${esc(when)}<br>${esc(order.venue)}, ${esc(order.city)}</p>
<p style="margin:16px 0 0;">${upgrade
    ? `${n === 1 ? "Your ticket keeps its QR code" : "Your tickets keep their QR codes"} and now ${n === 1 ? "shows" : "show"} <strong>${esc(newType)}</strong> when scanned. The updated ${n === 1 ? "ticket is" : "tickets are"} attached as a PDF.`
    : `Your ${n === 1 ? "ticket is" : "tickets are"} attached as a PDF. Show the QR code at the door, on your phone or printed. Each ticket lets one person in once.`}</p>
${cards}
${button(url, "View tickets online")}
${opts.upgrade ? `<p style="margin:16px 0 0;padding:12px 14px;background:#fff1e0;border-radius:8px;">Want <strong>${esc(opts.upgrade.name)}</strong>? Upgrade from just <strong>${esc(kwacha(opts.upgrade.from))}</strong> more per ticket and keep the same QR code. <a href="${esc(url)}#upgrade" style="color:#a85400;font-weight:bold;">Upgrade now</a></p>` : ""}
<p style="margin:16px 0 0;font-size:13px;color:#71717a;">Order ${esc(order.reference)}${order.total > 0 ? ` · Paid ${esc(kwacha(order.total))}` : ""}. Keep this email so you can find your tickets later.</p>`;

  const text = `${upgrade ? `You're ${newType} now, ${first}!` : `You're in, ${first}!`}

${order.title}
${when}
${order.venue}, ${order.city}

${tickets.map((t, i) => `Ticket ${i + 1} of ${n} (${t.type}): ${t.code}`).join("\n")}

Your tickets are attached as a PDF. Show the QR code at the door.
View them online: ${url}
${opts.upgrade ? `\nWant ${opts.upgrade.name}? Upgrade from ${kwacha(opts.upgrade.from)} more per ticket: ${url}#upgrade\n` : ""}
Order ${order.reference}
ZedTix, zedtix.com`;

  return {
    subject,
    html: layout({ preheader: `${order.title}, ${when}. Show the QR code at the door.`, body, bannerCid: opts.bannerCid, bannerAlt: order.title }),
    text,
  };
}

export function passwordResetEmail(name: string, link: string) {
  const first = name.trim().split(/\s+/)[0] || "there";
  const body = `<h1 style="margin:0 0 12px;${FONT}font-size:22px;color:#0a0d0b;">Reset your password</h1>
<p style="margin:0;">Hi ${esc(first)}, we got a request to reset the password for your ZedTix account. Tap the button to choose a new one.</p>
${button(link, "Choose a new password")}
<p style="margin:12px 0 0;font-size:13px;color:#71717a;">This link works once and expires in 1 hour. If you didn't ask for this, you can ignore this email and your password stays the same.</p>`;
  return {
    subject: "Reset your ZedTix password",
    html: layout({ preheader: "Choose a new password for your ZedTix account.", body }),
    text: `Hi ${first},\n\nReset your ZedTix password here (works once, expires in 1 hour):\n${link}\n\nIf you didn't ask for this, ignore this email.`,
  };
}

export function verifyEmail(name: string, link: string) {
  const first = name.trim().split(/\s+/)[0] || "there";
  const body = `<h1 style="margin:0 0 12px;${FONT}font-size:22px;color:#0a0d0b;">Confirm your email</h1>
<p style="margin:0;">Welcome to ZedTix, ${esc(first)}! Confirm your email so every ticket you buy with it shows up in your account.</p>
${button(link, "Confirm my email")}
<p style="margin:12px 0 0;font-size:13px;color:#71717a;">This link expires in 3 days.</p>`;
  return {
    subject: "Confirm your ZedTix email",
    html: layout({ preheader: "One tap to see all your tickets in one place.", body }),
    text: `Welcome to ZedTix, ${first}!\n\nConfirm your email here:\n${link}\n\nThis link expires in 3 days.`,
  };
}

export type SaleAlert = {
  reference: string;
  title: string;
  starts_at: string;
  organiser: string;
  buyer_name: string;
  buyer_phone: string;
  buyer_email: string | null;
  subtotal: number;
  fee: number;
  total: number;
  lines: { name: string; qty: number; unit_price: number }[];
  soldTotal: number;
  capacity: number;
  revenue: number;
  kind?: string;
  eventId: string;
};

/**
 * "You sold a ticket" email. The host version shows ticket revenue; the admin version also shows
 * who hosts the event and the booking fee ZedTix earned.
 */
export function saleAlertEmail(s: SaleAlert, audience: "host" | "admin") {
  const n = s.lines.reduce((a, l) => a + l.qty, 0);
  const what = s.lines.map((l) => `${l.qty} × ${l.name}`).join(", ");
  const free = s.total === 0;
  const upgrade = s.kind === "upgrade";
  const to = s.lines[0]?.name ?? "";
  const subject = upgrade
    ? audience === "host"
      ? `⬆️ ${n === 1 ? "A ticket was" : `${n} tickets were`} upgraded to ${to}: ${s.title}`
      : `[ZedTix upgrade] ${n} × ${to} for ${s.title} · ${kwacha(s.total)}`
    : audience === "host"
      ? `🎟️ You sold ${n === 1 ? "a ticket" : `${n} tickets`}: ${s.title}`
      : `[ZedTix sale] ${what} for ${s.title}${free ? " (free)" : ` · ${kwacha(s.total)}`}`;
  const link = audience === "host" ? `${site.url}/organiser/events/${s.eventId}` : `${site.url}/admin`;
  const left = Math.max(0, s.capacity - s.soldTotal);
  const row = (k: string, v: string) =>
    `<tr><td style="padding:6px 0;color:#71717a;width:42%;">${esc(k)}</td><td style="padding:6px 0;font-weight:bold;">${esc(v)}</td></tr>`;

  const rows = [
    row(upgrade ? "Upgrade" : "Tickets", upgrade ? `${n} × to ${to}` : what),
    row(free ? "Price" : upgrade ? "Price difference" : "Ticket value", free ? "Free" : kwacha(s.subtotal)),
    ...(audience === "admin" && !free ? [row("Booking fee (ZedTix)", kwacha(s.fee)), row("Buyer paid", kwacha(s.total))] : []),
    row("Buyer", s.buyer_name),
    row("Phone", s.buyer_phone),
    ...(s.buyer_email ? [row("Email", s.buyer_email)] : []),
    row("Order", s.reference),
    ...(audience === "admin" ? [row("Host", s.organiser)] : []),
  ].join("");

  const body = `<p style="margin:0 0 4px;font-size:13px;font-weight:bold;color:#157a00;text-transform:uppercase;letter-spacing:1px;">${upgrade ? "Ticket upgrade" : free ? "New booking" : "New sale"}</p>
<h1 style="margin:0 0 12px;${FONT}font-size:22px;line-height:1.25;color:#0a0d0b;">${esc(upgrade ? `${n} × upgraded to ${to}` : what)}</h1>
<p style="margin:0 0 4px;font-size:17px;font-weight:bold;">${esc(s.title)}</p>
<p style="margin:0 0 12px;color:#52525b;">${esc(eventDate(s.starts_at))}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="${FONT}font-size:15px;border-top:1px solid #e4e4e7;">${rows}</table>
<p style="margin:16px 0 0;padding:12px 14px;background:#f0f7ee;border-radius:8px;">So far: <strong>${s.soldTotal}</strong> of ${s.capacity} tickets sold${s.revenue > 0 ? `, <strong>${esc(kwacha(s.revenue))}</strong> in ticket sales` : ""}. ${left} left.</p>
${button(link, audience === "host" ? "See all sales" : "Open admin")}`;

  const text = `${upgrade ? "Ticket upgrade" : free ? "New booking" : "New sale"}: ${upgrade ? `${n} × upgraded to ${to}` : what}
${s.title}, ${eventDate(s.starts_at)}

${free ? "Free" : `${upgrade ? "Price difference" : "Ticket value"}: ${kwacha(s.subtotal)}`}${audience === "admin" && !free ? `\nBooking fee: ${kwacha(s.fee)}\nBuyer paid: ${kwacha(s.total)}` : ""}
Buyer: ${s.buyer_name}, ${s.buyer_phone}${s.buyer_email ? `, ${s.buyer_email}` : ""}
Order: ${s.reference}${audience === "admin" ? `\nHost: ${s.organiser}` : ""}

So far: ${s.soldTotal} of ${s.capacity} sold${s.revenue > 0 ? `, ${kwacha(s.revenue)} in ticket sales` : ""}. ${left} left.
${link}`;

  return { subject, html: layout({ preheader: `${what} · ${s.title}`, body }), text };
}

export type PayoutReceipt = {
  receiptNo: string;
  organiser: string;
  title: string;
  startsAt: string;
  amount: number;
  deducted: number;
  method: string;
  reference: string | null;
  note: string | null;
  paidAt: string;
  earned: number;
  paidTotal: number;
  deductedTotal: number;
  balance: number;
  eventUrl: string;
};

/** Receipt for one payout to an organiser. The admin copy carries the same figures with a different heading. */
export function payoutReceiptEmail(p: PayoutReceipt, audience: "organiser" | "admin") {
  const first = p.organiser.trim().split(/\s+/)[0] || "there";
  const day = new Date(p.paidAt).toLocaleDateString("en-GB", { timeZone: "Africa/Lusaka", day: "numeric", month: "long", year: "numeric" });
  const settled = p.balance <= 0;
  const row = (k: string, v: string, strong = false) =>
    `<tr><td style="${FONT}padding:7px 0;border-bottom:1px solid #e4e4e7;color:#52525b;font-size:14px;">${esc(k)}</td><td align="right" style="${FONT}padding:7px 0;border-bottom:1px solid #e4e4e7;font-size:14px;${strong ? "font-weight:bold;color:#0a0d0b;" : "color:#18181b;"}">${esc(v)}</td></tr>`;
  const thisPayment = [
    row("Amount sent", kwacha(p.amount), true),
    ...(p.deducted > 0 ? [row("Processing fees deducted", kwacha(p.deducted))] : []),
    row("Paid via", p.method),
    ...(p.reference ? [row("Transaction reference", p.reference)] : []),
    row("Date", day),
    ...(p.note ? [row("Note", p.note)] : []),
  ].join("");
  const statement = [
    row("Total ticket money", kwacha(p.earned)),
    row("Processing fees", p.deductedTotal > 0 ? `- ${kwacha(p.deductedTotal)}` : kwacha(0)),
    row("Paid out so far", kwacha(p.paidTotal)),
    row(p.balance < 0 ? "Overpaid" : "Balance due", kwacha(Math.abs(p.balance)), true),
  ].join("");
  const table = (rows: string) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${rows}</table>`;
  const status = settled
    ? `<p style="margin:16px 0 0;display:inline-block;padding:6px 12px;border:2px solid #157a00;border-radius:6px;${FONT}font-size:13px;font-weight:bold;color:#157a00;">PAID IN FULL</p>`
    : `<p style="margin:16px 0 0;display:inline-block;padding:6px 12px;border:2px solid #ef7d00;border-radius:6px;${FONT}font-size:13px;font-weight:bold;color:#b45309;">${esc(kwacha(p.balance))} STILL DUE</p>`;

  const intro = audience === "organiser"
    ? `<h1 style="margin:0 0 12px;${FONT}font-size:22px;color:#0a0d0b;">You've been paid, ${esc(first)}!</h1>
<p style="margin:0;">We've sent you <strong>${esc(kwacha(p.amount))}</strong> for <strong>${esc(p.title)}</strong>. Your receipt is below, and the full event report (tickets sold, attendance and payouts) is attached as a PDF.</p>`
    : `<p style="margin:0 0 6px;${FONT}font-size:12px;font-weight:bold;letter-spacing:.08em;color:#157a00;">ADMIN COPY</p>
<h1 style="margin:0 0 12px;${FONT}font-size:22px;color:#0a0d0b;">Payout recorded: ${esc(kwacha(p.amount))} to ${esc(p.organiser)}</h1>
<p style="margin:0;">For <strong>${esc(p.title)}</strong> (${esc(eventDate(p.startsAt))}). The organiser was sent this receipt with the event report attached.</p>`;

  const body = `${intro}
<p style="margin:22px 0 4px;${FONT}font-size:12px;font-weight:bold;letter-spacing:.08em;color:#71717a;">RECEIPT ${esc(p.receiptNo)}</p>
${table(thisPayment)}
<p style="margin:22px 0 4px;${FONT}font-size:12px;font-weight:bold;letter-spacing:.08em;color:#71717a;">EVENT STATEMENT</p>
${table(statement)}
${status}
${button(p.eventUrl, audience === "organiser" ? "View your event dashboard" : "Open event")}
<p style="margin:12px 0 0;font-size:13px;color:#71717a;">${audience === "organiser" ? "If anything here doesn't match what you received, reply to this email or WhatsApp us and we'll sort it out." : "Recorded in the ZedTix admin. To correct a mistake, remove the payout on the event page and record it again."}</p>`;

  const lines = [
    audience === "organiser" ? `Hi ${first},\n\nWe've sent you ${kwacha(p.amount)} for ${p.title}.` : `ADMIN COPY: payout of ${kwacha(p.amount)} to ${p.organiser} for ${p.title}.`,
    "",
    `Receipt ${p.receiptNo}`,
    `Amount sent: ${kwacha(p.amount)}`,
    ...(p.deducted > 0 ? [`Processing fees deducted: ${kwacha(p.deducted)}`] : []),
    `Paid via: ${p.method}`,
    ...(p.reference ? [`Transaction reference: ${p.reference}`] : []),
    `Date: ${day}`,
    "",
    `Total ticket money: ${kwacha(p.earned)}`,
    `Processing fees: ${kwacha(p.deductedTotal)}`,
    `Paid out so far: ${kwacha(p.paidTotal)}`,
    `${p.balance < 0 ? "Overpaid" : "Balance due"}: ${kwacha(Math.abs(p.balance))}`,
    "",
    `Event dashboard: ${p.eventUrl}`,
    "The event report is attached as a PDF.",
  ];
  return {
    subject: audience === "organiser"
      ? `Payout receipt: ${kwacha(p.amount)} for ${p.title}`
      : `[ZedTix payout] ${kwacha(p.amount)} to ${p.organiser} · ${p.title}`,
    html: layout({ preheader: `${kwacha(p.amount)} sent via ${p.method}${settled ? ". Paid in full." : `. ${kwacha(p.balance)} still due.`}`, body }),
    text: lines.join("\n"),
  };
}
