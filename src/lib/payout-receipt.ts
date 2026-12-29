import "server-only";
import { q } from "./db";
import { adminEmails, site } from "./config";
import { emailConfigured, sendEmail } from "./mailer";
import { payoutReceiptEmail } from "./emails";
import { buildEventReportPdf, loadEventReport, reportFileName } from "./event-report-pdf";

export function receiptNumber(payoutId: string) {
  return `ZTP-${payoutId.replace(/-/g, "").slice(0, 8).toUpperCase()}`;
}

/**
 * Email the organiser a receipt for one payout, with the event report attached, and send the admins a copy.
 * Never throws: the payout stays recorded even if email is down.
 */
export async function sendPayoutReceipt(payoutId: string): Promise<"sent" | "failed" | "not_configured"> {
  if (!emailConfigured()) return "not_configured";
  try {
    const p = (await q<{
      id: string; event_id: string; amount: number; deducted: number; method: string; reference: string | null;
      note: string | null; paid_at: string; organiser_email: string;
    }>`
      SELECT p.id, p.event_id, p.amount, p.deducted, p.method, p.reference, p.note, p.paid_at, u.email AS organiser_email
      FROM payouts p JOIN events e ON e.id = p.event_id JOIN users u ON u.id = e.organiser_id
      WHERE p.id = ${payoutId}`)[0];
    if (!p) return "failed";
    const report = await loadEventReport(p.event_id);
    if (!report) return "failed";
    const pdf = await buildEventReportPdf(report);
    const receipt = {
      receiptNo: receiptNumber(p.id),
      organiser: report.event.organiser,
      title: report.event.title,
      startsAt: report.event.starts_at,
      amount: p.amount,
      deducted: p.deducted,
      method: p.method,
      reference: p.reference,
      note: p.note,
      paidAt: p.paid_at,
      earned: report.earned,
      paidTotal: report.paid,
      deductedTotal: report.deducted,
      balance: report.balance,
      eventUrl: `${site.url}/organiser/events/${p.event_id}#payouts`,
    };
    const attachments = [{ filename: reportFileName(report.event.title), content: Buffer.from(pdf), contentType: "application/pdf" }];
    const host = p.organiser_email.trim().toLowerCase();
    const admins = adminEmails().filter((a) => a !== host);
    const toHost = payoutReceiptEmail(receipt, "organiser");
    const jobs: Promise<unknown>[] = [sendEmail({ to: host, ...toHost, attachments })];
    if (admins.length) {
      const toAdmin = payoutReceiptEmail(receipt, "admin");
      jobs.push(sendEmail({ to: admins.join(", "), ...toAdmin, attachments }));
    }
    const results = await Promise.allSettled(jobs);
    results.forEach((r) => r.status === "rejected" && console.error(`[email] payout receipt ${payoutId} failed:`, r.reason));
    // The organiser's copy is the receipt; only that one counts as sent.
    if (results[0].status !== "fulfilled") return "failed";
    await q`UPDATE payouts SET receipt_sent_at = now() WHERE id = ${payoutId}`;
    return "sent";
  } catch (err) {
    console.error(`[email] payout receipt ${payoutId} failed:`, err instanceof Error ? err.message : err);
    return "failed";
  }
}
