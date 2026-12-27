import "server-only";
import fontkit from "@pdf-lib/fontkit";
import QRCode from "qrcode";
import {
  PDFDocument,
  appendBezierCurve,
  clip,
  closePath,
  endPath,
  lineTo,
  moveTo,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  type PDFFont,
  type PDFImage,
  type PDFPage,
  type RGB,
} from "pdf-lib";
import { BANNER_BG_PNG_BASE64, FADE_PNG_BASE64, LOGO_WHITE_PNG_BASE64 } from "./brand-assets";
import { FONT_BODY, FONT_BODY_BOLD, FONT_DISPLAY, FONT_MONO } from "./ticket-fonts";
import { posterBanner } from "./poster";
import { site } from "./config";

export type PdfTicket = { code: string; type: string };
export type PdfOrder = {
  reference: string;
  buyer_name: string;
  title: string;
  venue: string;
  city: string;
  starts_at: string;
  image_url?: string | null;
};

const hex = (h: string) => rgb(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255);
const NIGHT = hex("#0b3b24");
const NIGHT_DEEP = hex("#072818");
const NIGHT_SOFT = hex("#1d6644");
const RED = hex("#de2010");
const BLACK = hex("#0a0d0b");
const ORANGE = hex("#ef7d00");
const GOLD = hex("#ffb45c");
const GREEN = hex("#1e9a00");
const WHITE = rgb(1, 1, 1);
const PAGE = hex("#e9ece9");
const MUTED = rgb(0.72, 0.8, 0.75);

const TZ = "Africa/Lusaka";
const fmt = (d: string, o: Intl.DateTimeFormatOptions) => new Date(d).toLocaleString("en-GB", { timeZone: TZ, ...o });

/** Fonts here cover Latin; swap typographic marks and drop anything they can't draw. */
function clean(s: string) {
  return s
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2026/g, "...")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7E\xA0-\xFF\u2013\u2014\u2022]/g, "")
    .trim();
}

function wrap(text: string, font: PDFFont, size: number, maxWidth: number, maxLines: number) {
  const words = clean(text).split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (font.widthOfTextAtSize(next, size) <= maxWidth) line = next;
    else {
      if (line) lines.push(line);
      line = w;
      while (font.widthOfTextAtSize(line, size) > maxWidth && line.length > 1) line = line.slice(0, -1);
    }
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    let last = kept[maxLines - 1];
    while (font.widthOfTextAtSize(`${last}...`, size) > maxWidth && last.length > 1) last = last.slice(0, -1);
    kept[maxLines - 1] = `${last.trimEnd()}...`;
    return kept;
  }
  return lines;
}

/** Largest size (down to min) at which the text fits in maxLines. */
function fitTitle(text: string, font: PDFFont, maxWidth: number, maxLines: number, start: number, min: number) {
  for (let size = start; size >= min; size -= 1) {
    const lines = wrap(text, font, size, maxWidth, maxLines);
    if (!lines[lines.length - 1]?.endsWith("...")) return { size, lines };
  }
  return { size: min, lines: wrap(text, font, min, maxWidth, maxLines) };
}

/** Rounded rectangle; x, y is the bottom-left corner like drawRectangle. */
function roundedRect(page: PDFPage, x: number, y: number, w: number, h: number, r: number, color: RGB, opacity = 1) {
  const path = `M ${r} 0 H ${w - r} A ${r} ${r} 0 0 1 ${w} ${r} V ${h - r} A ${r} ${r} 0 0 1 ${w - r} ${h} H ${r} A ${r} ${r} 0 0 1 0 ${h - r} V ${r} A ${r} ${r} 0 0 1 ${r} 0 Z`;
  // drawSvgPath measures y downwards from its anchor, so anchor at the top-left corner.
  page.drawSvgPath(path, { x, y: y + h, color, opacity, borderWidth: 0 });
}

/** Start clipping to a rectangle with rounded top corners (until endClip). */
function clipRoundedTop(page: PDFPage, x: number, y: number, w: number, h: number, r: number) {
  const k = 0.5523 * r;
  const t = y + h;
  page.pushOperators(
    pushGraphicsState(),
    moveTo(x, y),
    lineTo(x + w, y),
    lineTo(x + w, t - r),
    appendBezierCurve(x + w, t - r + k, x + w - r + k, t, x + w - r, t),
    lineTo(x + r, t),
    appendBezierCurve(x + r - k, t, x, t - r + k, x, t - r),
    closePath(),
    clip(),
    endPath()
  );
}

function endClip(page: PDFPage) {
  page.pushOperators(popGraphicsState());
}

/** A design of our own for events without a poster: the date, big, beside ZedTix flag stripes. */
function drawFallbackBanner(page: PDFPage, x: number, y: number, w: number, h: number, fonts: { display: PDFFont; bold: PDFFont }, bg: PDFImage, startsAt: string, city: string) {
  page.drawImage(bg, { x, y, width: w, height: h });
  const sx = x + w - 150;
  const stripe = (dx: number, color: RGB) =>
    page.drawSvgPath(`M ${dx + 54} 0 L ${dx + 86} 0 L ${dx + 32} ${h} L ${dx} ${h} Z`, { x: sx, y: y + h, color });
  stripe(0, RED);
  stripe(38, BLACK);
  stripe(76, ORANGE);

  const day = fmt(startsAt, { day: "numeric" });
  const month = fmt(startsAt, { month: "long" }).toUpperCase();
  const sub = `${fmt(startsAt, { weekday: "long" })}  \u2022  ${fmt(startsAt, { hour: "2-digit", minute: "2-digit" })}`;
  const baseY = y + h / 2 - 22;
  page.drawText(day, { x: x + 24, y: baseY, size: 78, font: fonts.display, color: WHITE });
  const dw = fonts.display.widthOfTextAtSize(day, 78);
  page.drawText(month, { x: x + 34 + dw, y: baseY + 36, size: 17, font: fonts.display, color: GOLD });
  page.drawText(clean(sub), { x: x + 34 + dw, y: baseY + 14, size: 11, font: fonts.bold, color: WHITE });
  page.drawText(clean(city).toUpperCase(), { x: x + 34 + dw, y: baseY - 2, size: 9, font: fonts.bold, color: MUTED });
}

/** Phone-sized premium tickets, one page each: event poster banner, details, door QR code. */
export async function buildTicketsPdf(order: PdfOrder, tickets: PdfTicket[], opts: { banner?: Buffer | null } = {}) {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  pdf.setTitle(`ZedTix tickets - ${clean(order.title)}`);
  pdf.setAuthor("ZedTix");
  pdf.setCreator("ZedTix (zedtix.com)");

  const display = await pdf.embedFont(Buffer.from(FONT_DISPLAY, "base64"), { subset: true });
  const body = await pdf.embedFont(Buffer.from(FONT_BODY, "base64"), { subset: true });
  const bold = await pdf.embedFont(Buffer.from(FONT_BODY_BOLD, "base64"), { subset: true });
  const mono = await pdf.embedFont(Buffer.from(FONT_MONO, "base64"), { subset: true });
  const logo = await pdf.embedPng(Buffer.from(LOGO_WHITE_PNG_BASE64, "base64"));
  const fade = await pdf.embedPng(Buffer.from(FADE_PNG_BASE64, "base64"));
  const bannerBg = await pdf.embedPng(Buffer.from(BANNER_BG_PNG_BASE64, "base64"));

  const bannerBuf = opts.banner !== undefined ? opts.banner : await posterBanner(order.image_url ?? null);
  let banner: PDFImage | null = null;
  if (bannerBuf) {
    try {
      banner = await pdf.embedJpg(bannerBuf);
    } catch {
      banner = null;
    }
  }

  const W = 400;
  const H = 800;
  const M = 16; // page margin around the ticket card
  const CW = W - 2 * M;
  const PAD = 22;
  const R = 18;

  const date = clean(fmt(order.starts_at, { weekday: "short", day: "numeric", month: "short", year: "numeric" }));
  const time = clean(fmt(order.starts_at, { hour: "2-digit", minute: "2-digit" }));
  const wa = site.supportWhatsApp.replace(/^260(\d{2})(\d{3})(\d{4})$/, "+260 $1 $2 $3");

  for (let i = 0; i < tickets.length; i++) {
    const t = tickets[i];
    const page = pdf.addPage([W, H]);
    page.drawRectangle({ x: 0, y: 0, width: W, height: H, color: PAGE });

    const cardY = M;
    const cardH = H - 2 * M;
    const top = cardY + cardH;
    roundedRect(page, M, cardY, CW, cardH, R, NIGHT);

    // Banner: the organiser's poster, or our own design
    const bannerH = Math.round(CW / 1.6);
    const bannerY = top - bannerH;
    clipRoundedTop(page, M, bannerY, CW, bannerH, R);
    if (banner) page.drawImage(banner, { x: M, y: bannerY, width: CW, height: bannerH });
    else drawFallbackBanner(page, M, bannerY, CW, bannerH, { display, bold }, bannerBg, order.starts_at, order.city);
    // Fade the bottom of the banner into the card
    page.drawImage(fade, { x: M, y: bannerY, width: CW, height: 56 });
    endClip(page);

    // Logo chip and ticket count over the banner
    roundedRect(page, M + 12, top - 40, 94, 28, 14, NIGHT_DEEP, 0.75);
    const logoW = 72;
    const logoH = (logo.height / logo.width) * logoW;
    page.drawImage(logo, { x: M + 23, y: top - 26 - logoH / 2, width: logoW, height: logoH });
    const count = `TICKET ${i + 1} OF ${tickets.length}`;
    const cw = bold.widthOfTextAtSize(count, 8) + 22;
    roundedRect(page, M + CW - 12 - cw, top - 40, cw, 28, 14, NIGHT_DEEP, 0.75);
    page.drawText(count, { x: M + CW - 12 - cw + 11, y: top - 29, size: 8, font: bold, color: WHITE });

    // Flag stripe under the banner
    const stripeY = bannerY - 5;
    page.drawRectangle({ x: M, y: stripeY, width: CW / 3, height: 5, color: RED });
    page.drawRectangle({ x: M + CW / 3, y: stripeY, width: CW / 3, height: 5, color: BLACK });
    page.drawRectangle({ x: M + (2 * CW) / 3, y: stripeY, width: CW / 3, height: 5, color: ORANGE });

    // Ticket type pill
    let y = stripeY - 32;
    const typeText = clean(t.type).toUpperCase();
    const tw = bold.widthOfTextAtSize(typeText, 8.5) + 22;
    roundedRect(page, M + PAD, y - 6.5, tw, 21, 10.5, GREEN);
    page.drawText(typeText, { x: M + PAD + 11, y, size: 8.5, font: bold, color: WHITE });

    // Event title
    y -= 34;
    const { size: titleSize, lines } = fitTitle(order.title, display, CW - 2 * PAD, 2, 25, 16);
    for (const l of lines) {
      page.drawText(l, { x: M + PAD, y, size: titleSize, font: display, color: WHITE });
      y -= titleSize * 1.12;
    }

    // Details
    y -= 14;
    const colW = (CW - 2 * PAD) / 2;
    const cell = (lab: string, val: string, cx: number, cy: number, width: number) => {
      page.drawText(lab.toUpperCase(), { x: cx, y: cy, size: 7.5, font: bold, color: GOLD });
      const v = wrap(val, bold, 12, width - 8, 1)[0] ?? "";
      page.drawText(v, { x: cx, y: cy - 16, size: 12, font: bold, color: WHITE });
    };
    cell("Date", date, M + PAD, y, colW);
    cell("Time", time, M + PAD + colW, y, colW);
    y -= 40;
    cell("Venue", `${order.venue}, ${order.city}`, M + PAD, y, CW - 2 * PAD);
    y -= 40;
    cell("Ticket holder", order.buyer_name, M + PAD, y, colW + 30);
    cell("Admits", "1 person", M + PAD + colW + 30, y, colW - 30);

    // Perforation with notches
    const perfY = y - 30;
    for (let x = M + 22; x < M + CW - 22; x += 10) {
      page.drawLine({ start: { x, y: perfY }, end: { x: x + 5, y: perfY }, thickness: 1.4, color: NIGHT_SOFT });
    }
    page.drawCircle({ x: M, y: perfY, size: 12, color: PAGE });
    page.drawCircle({ x: M + CW, y: perfY, size: 12, color: PAGE });

    // QR panel
    const qrSize = 168;
    const panel = qrSize + 28;
    const panelX = (W - panel) / 2;
    const panelY = perfY - 24 - panel;
    roundedRect(page, panelX, panelY, panel, panel, 14, WHITE);
    const qrPng = await QRCode.toBuffer(`${site.url}/t/${t.code}`, { type: "png", margin: 0, width: 640, errorCorrectionLevel: "M" });
    const qr = await pdf.embedPng(qrPng);
    page.drawImage(qr, { x: panelX + 14, y: panelY + 14, width: qrSize, height: qrSize });

    // Code and instruction
    const spaced = t.code.split("").join(" ");
    page.drawText(spaced, { x: (W - mono.widthOfTextAtSize(spaced, 15)) / 2, y: panelY - 26, size: 15, font: mono, color: WHITE });
    const hint = "Show this QR code at the entrance";
    page.drawText(hint, { x: (W - body.widthOfTextAtSize(hint, 9.5)) / 2, y: panelY - 42, size: 9.5, font: body, color: MUTED });

    // Footer
    const foot1 = `Order ${order.reference}  \u2022  One entry per ticket`;
    const foot2 = `zedtix.com  \u2022  Help on WhatsApp ${wa}`;
    page.drawText(foot1, { x: (W - body.widthOfTextAtSize(foot1, 8)) / 2, y: cardY + 26, size: 8, font: body, color: MUTED });
    page.drawText(foot2, { x: (W - body.widthOfTextAtSize(foot2, 8)) / 2, y: cardY + 14, size: 8, font: body, color: MUTED });
  }

  return pdf.save();
}
