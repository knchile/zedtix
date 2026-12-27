import "server-only";
import QRCode from "qrcode";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { LOGO_WHITE_PNG_BASE64 } from "./brand-assets";
import { site } from "./config";
import { eventDate } from "./format";

export type PdfTicket = { code: string; type: string };
export type PdfOrder = {
  reference: string;
  buyer_name: string;
  title: string;
  venue: string;
  city: string;
  starts_at: string;
};

const NIGHT = rgb(0x0b / 255, 0x3b / 255, 0x24 / 255);
const RED = rgb(0xde / 255, 0x20 / 255, 0x10 / 255);
const BLACK = rgb(0x0a / 255, 0x0d / 255, 0x0b / 255);
const ORANGE = rgb(0xef / 255, 0x7d / 255, 0x00 / 255);
const GREEN = rgb(0x15 / 255, 0x7a / 255, 0x00 / 255);
const GREY = rgb(0.36, 0.38, 0.4);
const LINE = rgb(0.85, 0.86, 0.87);

/** The built-in PDF fonts only cover Latin-1; swap or drop anything else. */
function clean(s: string) {
  return s
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2026/g, "...")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, "");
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
    }
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    kept[maxLines - 1] = kept[maxLines - 1].replace(/\s*\S*$/, "") + "...";
    return kept;
  }
  return lines;
}

function centred(page: PDFPage, text: string, font: PDFFont, size: number, y: number, color = BLACK) {
  const t = clean(text);
  const w = font.widthOfTextAtSize(t, size);
  page.drawText(t, { x: (page.getWidth() - w) / 2, y, size, font, color });
}

/** One phone-sized page per ticket, in ZedTix colours, with the door QR code. */
export async function buildTicketsPdf(order: PdfOrder, tickets: PdfTicket[]) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`ZedTix tickets - ${clean(order.title)}`);
  pdf.setAuthor("ZedTix");
  pdf.setCreator("ZedTix (zedtix.com)");

  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const mono = await pdf.embedFont(StandardFonts.CourierBold);
  const logo = await pdf.embedPng(Buffer.from(LOGO_WHITE_PNG_BASE64, "base64"));

  const W = 360;
  const H = 640;
  const M = 28;

  for (let i = 0; i < tickets.length; i++) {
    const t = tickets[i];
    const page = pdf.addPage([W, H]);

    // Page background
    page.drawRectangle({ x: 0, y: 0, width: W, height: H, color: rgb(1, 1, 1) });

    // Header band with logo
    page.drawRectangle({ x: 0, y: H - 78, width: W, height: 78, color: NIGHT });
    const logoW = 132;
    const logoH = (logo.height / logo.width) * logoW;
    page.drawImage(logo, { x: M, y: H - 39 - logoH / 2, width: logoW, height: logoH });
    const label = `TICKET ${i + 1} OF ${tickets.length}`;
    page.drawText(label, {
      x: W - M - bold.widthOfTextAtSize(label, 8.5),
      y: H - 43,
      size: 8.5,
      font: bold,
      color: rgb(1, 1, 1),
      opacity: 0.75,
    });

    // Flag stripe
    const stripeY = H - 84;
    page.drawRectangle({ x: 0, y: stripeY, width: W / 3, height: 6, color: RED });
    page.drawRectangle({ x: W / 3, y: stripeY, width: W / 3, height: 6, color: BLACK });
    page.drawRectangle({ x: (2 * W) / 3, y: stripeY, width: W / 3 + 1, height: 6, color: ORANGE });

    // Ticket type and event
    let y = H - 116;
    page.drawText(clean(t.type).toUpperCase(), { x: M, y, size: 10, font: bold, color: GREEN });
    y -= 26;
    for (const l of wrap(order.title, bold, 19, W - 2 * M, 3)) {
      page.drawText(l, { x: M, y, size: 19, font: bold, color: BLACK });
      y -= 23;
    }
    y -= 4;
    page.drawText(clean(eventDate(order.starts_at)), { x: M, y, size: 11, font: regular, color: GREY });
    y -= 16;
    for (const l of wrap(`${order.venue}, ${order.city}`, regular, 11, W - 2 * M, 2)) {
      page.drawText(l, { x: M, y, size: 11, font: regular, color: GREY });
      y -= 15;
    }
    y -= 6;
    page.drawText("Ticket holder", { x: M, y, size: 8.5, font: regular, color: GREY });
    y -= 14;
    page.drawText(wrap(order.buyer_name, bold, 12, W - 2 * M, 1)[0] ?? "", { x: M, y, size: 12, font: bold, color: BLACK });

    // Tear line with notches
    y -= 20;
    for (let x = 14; x < W - 14; x += 9) {
      page.drawLine({ start: { x, y }, end: { x: x + 5, y }, thickness: 1.2, color: LINE });
    }
    page.drawCircle({ x: 0, y, size: 10, color: rgb(0.957, 0.965, 0.957) });
    page.drawCircle({ x: W, y, size: 10, color: rgb(0.957, 0.965, 0.957) });

    // QR code
    const qrPng = await QRCode.toBuffer(`${site.url}/t/${t.code}`, { type: "png", margin: 1, width: 600, errorCorrectionLevel: "M" });
    const qr = await pdf.embedPng(qrPng);
    const qrSize = 196;
    const qrY = y - 18 - qrSize;
    page.drawImage(qr, { x: (W - qrSize) / 2, y: qrY, width: qrSize, height: qrSize });

    // Code
    const spaced = t.code.split("").join(" ");
    centred(page, spaced, mono, 17, qrY - 26);
    centred(page, "Show this QR code at the door", regular, 10, qrY - 44, GREY);

    const wa = site.supportWhatsApp.replace(/^260(\d{2})(\d{3})(\d{4})$/, "+260 $1 $2 $3");
    centred(page, `Need help? WhatsApp ${wa}`, regular, 9, 52, GREY);

    // Footer
    page.drawRectangle({ x: 0, y: 0, width: W, height: 34, color: rgb(0.957, 0.965, 0.957) });
    centred(page, `Order ${order.reference}  -  zedtix.com  -  One entry per ticket`, regular, 8, 13, GREY);
  }

  return pdf.save();
}
