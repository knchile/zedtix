import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { q } from "@/lib/db";
import { statusMeta } from "@/lib/event-status";
import { eventDate, kwacha } from "@/lib/format";
import { FEE_PERCENT, site } from "@/lib/config";
import { BuyForm, type TicketOption } from "./buy-form";
import { ShareButtons } from "./share-buttons";
import { currentUser } from "@/lib/auth";
import { displayPhone } from "@/lib/format";

type Ev = {
  id: string;
  slug: string;
  title: string;
  description: string;
  venue: string;
  city: string;
  starts_at: string;
  image_url: string | null;
  status: string;
  organiser_id: string;
};

/** Published events are public. Anything else is visible only to its organiser and admins, as a preview. */
async function load(slug: string, allowPreview = false) {
  const ev = (await q<Ev>`
    SELECT id, slug, title, description, venue, city, starts_at, image_url, status, organiser_id
    FROM events WHERE slug = ${slug}`)[0];
  if (!ev) return null;
  if (ev.status !== "published") {
    if (!allowPreview) return null;
    const user = await currentUser();
    if (!user || (user.id !== ev.organiser_id && !user.isAdmin)) return null;
  }
  const tickets = await q<TicketOption>`
    SELECT id, name, price, GREATEST(0, quantity - reserved)::int AS available
    FROM ticket_types WHERE event_id = ${ev.id} AND on_sale ORDER BY sort, price`;
  return { ev, tickets };
}

/** "Tickets from K25." / "Free entry." for share text and link previews. */
function priceLine(tickets: TicketOption[]) {
  if (tickets.length === 0) return "";
  const min = Math.min(...tickets.map((t) => t.price));
  return min === 0 ? "Free entry." : `Tickets from ${kwacha(min)}.`;
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const data = await load(slug).catch(() => null);
  if (!data) return { title: "Event not found" };
  const { ev, tickets } = data;
  const description = `${eventDate(ev.starts_at)} at ${ev.venue}, ${ev.city}. ${priceLine(tickets)} Pay with mobile money on ZedTix.`;
  const images = ev.image_url ? [ev.image_url] : undefined;
  return {
    title: ev.title,
    description,
    alternates: { canonical: `/events/${ev.slug}` },
    // A large poster preview when the link is shared on WhatsApp, Facebook or X.
    openGraph: { title: ev.title, description, siteName: site.name, type: "website", url: `/events/${ev.slug}`, images },
    twitter: { card: "summary_large_image", title: ev.title, description, images },
  };
}

export default async function EventPage({ params }: { params: Promise<{ slug: string }> }) {
  await connection();
  const { slug } = await params;
  const data = await load(slug, true);
  if (!data) notFound();
  const { ev, tickets } = data;
  const preview = ev.status !== "published";
  const buyer = await currentUser().catch(() => null);
  const past = new Date(ev.starts_at).getTime() < Date.now() - 6 * 3600 * 1000;

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Event",
    name: ev.title,
    startDate: new Date(ev.starts_at).toISOString(),
    location: { "@type": "Place", name: ev.venue, address: `${ev.venue}, ${ev.city}, Zambia` },
    image: ev.image_url ? [ev.image_url] : undefined,
    description: ev.description,
    offers: tickets.map((t) => ({
      "@type": "Offer",
      name: t.name,
      price: t.price,
      priceCurrency: "ZMW",
      availability: t.available > 0 ? "https://schema.org/InStock" : "https://schema.org/SoldOut",
    })),
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:py-12">
      {preview ? (
        <div role="status" className="mb-6 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <strong>Preview ({statusMeta(ev.status).label}).</strong> Only the organiser and ZedTix can see this page. Buyers can&apos;t see it or buy tickets yet.
        </div>
      ) : (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      )}
      <div className="grid gap-8 lg:grid-cols-[1.4fr_1fr]">
        <div>
          <div className="overflow-hidden rounded-2xl bg-gradient-to-br from-brand-600 to-night-900">
            {ev.image_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={ev.image_url} alt={ev.title} className="max-h-[560px] w-full object-cover" />
            ) : (
              <div className="flex aspect-[16/9] items-center justify-center p-8 text-center text-4xl font-black text-white">
                {ev.title}
              </div>
            )}
          </div>
          <p className="mt-6 text-sm font-bold text-brand-600">{eventDate(ev.starts_at)}</p>
          <h1 className="mt-1 text-3xl font-black tracking-tight sm:text-4xl">{ev.title}</h1>
          <p className="mt-2 text-lg text-zinc-700">
            {ev.venue}, {ev.city}
          </p>
          {!preview && !past && (
            <ShareButtons
              url={`${site.url}/events/${ev.slug}`}
              title={ev.title}
              text={`📅 ${eventDate(ev.starts_at)}\n📍 ${ev.venue}, ${ev.city}\n${priceLine(tickets)}`}
            />
          )}
          {ev.description && (
            <div className="mt-6 whitespace-pre-line leading-relaxed text-zinc-700">{ev.description}</div>
          )}
        </div>

        <aside className="lg:sticky lg:top-24 lg:self-start">
          <div className="card p-5 sm:p-6">
            <h2 className="text-xl font-black">Get tickets</h2>
            {preview ? (
              <p className="mt-3 text-zinc-600">Tickets go on sale once this event is approved and published.</p>
            ) : past ? (
              <p className="mt-3 text-zinc-600">This event has ended.</p>
            ) : tickets.length === 0 ? (
              <p className="mt-3 text-zinc-600">Tickets are not on sale yet.</p>
            ) : (
              <BuyForm eventId={ev.id} tickets={tickets} feePercent={FEE_PERCENT} defaults={buyer ? { name: buyer.name, email: buyer.email, phone: buyer.phone ? displayPhone(buyer.phone) : "" } : undefined} />
            )}
          </div>
          {!preview && tickets.some((t) => t.available > 0 && t.price > Math.min(...tickets.map((x) => x.price))) && (
            <p className="mt-3 px-1 text-sm text-zinc-600">
              <strong>Already have a ticket?</strong> Upgrade it and pay only the difference: open the ticket link in your
              ZedTix email and tap <em>Upgrade</em>.
            </p>
          )}
        </aside>
      </div>
    </div>
  );
}
