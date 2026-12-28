import { loadOrderTickets, ticketPdfName } from "@/lib/delivery";
import { buildTicketsPdf } from "@/lib/ticket-pdf";
import { posterBanner } from "@/lib/poster";

/** The tickets of a paid order as a PDF. The order reference works like the ticket link itself. */
export async function GET(_req: Request, ctx: { params: Promise<{ reference: string }> }) {
  const { reference } = await ctx.params;
  if (!/^ZT[A-Z0-9]{10}$/.test(reference)) return new Response("Not found", { status: 404 });
  const data = await loadOrderTickets(reference);
  if (!data || data.order.status !== "paid" || data.tickets.length === 0) return new Response("Not found", { status: 404 });
  const banner = await posterBanner(data.order.image_url);
  const pdf = await buildTicketsPdf(data.order, data.tickets, { banner });
  return new Response(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${ticketPdfName(reference)}"`,
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
