import { currentUser } from "@/lib/auth";
import { q } from "@/lib/db";
import { buildEventReportPdf, loadEventReport, reportFileName } from "@/lib/event-report-pdf";

/** The event's sales, attendance and payout report as a branded PDF. Organiser of the event or an admin only. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return new Response("Not found", { status: 404 });
  const user = await currentUser();
  if (!user) return Response.redirect(new URL("/organiser/login", _req.url), 303);
  const ev = (await q<{ organiser_id: string }>`SELECT organiser_id FROM events WHERE id = ${id}`)[0];
  if (!ev || (ev.organiser_id !== user.id && !user.isAdmin)) return new Response("Not found", { status: 404 });
  const report = await loadEventReport(id);
  if (!report) return new Response("Not found", { status: 404 });
  const pdf = await buildEventReportPdf(report);
  return new Response(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${reportFileName(report.event.title)}"`,
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
