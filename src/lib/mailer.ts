import "server-only";
import nodemailer, { type Transporter } from "nodemailer";

/**
 * Outgoing email over SMTP. Works with any SMTP mailbox; set in Vercel:
 *   SMTP_HOST (e.g. smtp.hostinger.com), SMTP_PORT (465), SMTP_SECURE (true),
 *   SMTP_USER (the mailbox address), SMTP_PASSWORD, EMAIL_FROM ("ZedTix <sales@ntangitech.com>").
 * When SMTP isn't configured, sending is skipped and logged, so checkout still works.
 */
let transport: Transporter | null = null;

export function emailConfigured() {
  return !!(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASSWORD);
}

function getTransport() {
  if (!transport) {
    const port = Number(process.env.SMTP_PORT || 465);
    transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: (process.env.SMTP_SECURE ?? String(port === 465)) === "true",
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
    });
  }
  return transport;
}

export type Attachment = { filename: string; content: Buffer | Uint8Array; contentType: string; cid?: string };

export async function sendEmail(msg: { to: string; subject: string; html: string; text: string; attachments?: Attachment[] }) {
  if (!emailConfigured()) {
    console.warn(`[email] SMTP not configured, skipped "${msg.subject}"`);
    return { sent: false as const, reason: "not_configured" };
  }
  const from = process.env.EMAIL_FROM || `ZedTix <${process.env.SMTP_USER}>`;
  await getTransport().sendMail({
    from,
    to: msg.to,
    subject: msg.subject,
    html: msg.html,
    text: msg.text,
    attachments: msg.attachments?.map((a) => ({
      filename: a.filename,
      content: Buffer.from(a.content),
      contentType: a.contentType,
      ...(a.cid ? { cid: a.cid, contentDisposition: "inline" as const } : {}),
    })),
  });
  return { sent: true as const };
}
