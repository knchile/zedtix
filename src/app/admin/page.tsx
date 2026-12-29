import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { q } from "@/lib/db";
import { adminEmails } from "@/lib/config";
import { displayPhone, eventDate, kwacha, shortDate } from "@/lib/format";
import { StatusBadge } from "@/lib/event-status";
import { approveEvent, rejectEvent, setOrganiserTrust } from "./actions";

export const metadata: Metadata = { title: "Admin", robots: { index: false } };

type Row = {
  id: string; title: string; starts_at: string; status: string;
  organiser: string; organiser_phone: string;
  tickets: number; gross: number; fees: number; paid: number; deducted: number;
};

type ReviewRow = {
  id: string; slug: string; title: string; description: string; venue: string; city: string;
  starts_at: string; image_url: string | null; status: string; submitted_at: string | null;
  organiser_id: string; organiser: string; organiser_email: string; organiser_phone: string;
  joined_at: string; live_before: number; tickets_sold: number;
};

type TypeRow = { event_id: string; name: string; price: number; quantity: number };

export default async function Admin() {
  const user = await requireUser();
  if (!user.isAdmin) notFound();
  const admins = adminEmails();

  const [rows, review] = await Promise.all([
    q<Row>`
      SELECT e.id, e.title, e.starts_at, e.status, u.name AS organiser, u.phone AS organiser_phone,
        COALESCE((SELECT count(*) FROM tickets k WHERE k.event_id = e.id), 0)::int AS tickets,
        COALESCE((SELECT sum(subtotal) FROM orders o WHERE o.event_id = e.id AND o.status = 'paid'), 0)::int AS gross,
        COALESCE((SELECT sum(fee) FROM orders o WHERE o.event_id = e.id AND o.status = 'paid'), 0)::int AS fees,
        COALESCE((SELECT sum(amount) FROM payouts p WHERE p.event_id = e.id), 0)::int AS paid,
        COALESCE((SELECT sum(deducted) FROM payouts p WHERE p.event_id = e.id), 0)::int AS deducted
      FROM events e JOIN users u ON u.id = e.organiser_id
      ORDER BY e.starts_at DESC LIMIT 200`,
    // Events waiting for review, plus live events from organisers nobody has approved yet
    // (for example, events published before the review step existed).
    q<ReviewRow>`
      SELECT e.id, e.slug, e.title, e.description, e.venue, e.city, e.starts_at, e.image_url, e.status, e.submitted_at,
        u.id AS organiser_id, u.name AS organiser, u.email AS organiser_email, u.phone AS organiser_phone,
        u.created_at AS joined_at,
        (SELECT count(*) FROM events p WHERE p.organiser_id = u.id AND p.id <> e.id AND p.reviewed_at IS NOT NULL AND p.status = 'published')::int AS live_before,
        (SELECT count(*) FROM tickets k WHERE k.event_id = e.id)::int AS tickets_sold
      FROM events e JOIN users u ON u.id = e.organiser_id
      WHERE e.status = 'pending'
         OR (e.status = 'published' AND u.approved_at IS NULL AND NOT (lower(u.email) = ANY(${admins}::text[]))
             AND e.starts_at > now() - interval '6 hours')
      ORDER BY e.status = 'pending' DESC, e.submitted_at ASC NULLS LAST, e.starts_at ASC
      LIMIT 100`,
  ]);

  const ids = review.map((r) => r.id);
  const types = ids.length
    ? await q<TypeRow>`SELECT event_id, name, price, quantity FROM ticket_types WHERE event_id = ANY(${ids}::uuid[]) ORDER BY sort, price`
    : [];
  const pending = review.filter((r) => r.status === "pending");
  const unvetted = review.filter((r) => r.status === "published");
  const totals = rows.reduce((a, r) => ({ tickets: a.tickets + r.tickets, gross: a.gross + r.gross, fees: a.fees + r.fees, paid: a.paid + r.paid, deducted: a.deducted + r.deducted }), { tickets: 0, gross: 0, fees: 0, paid: 0, deducted: 0 });
  const owed = rows.reduce((a, r) => a + Math.max(0, r.gross - r.paid - r.deducted), 0);

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:py-12">
      <h1 className="text-3xl font-black tracking-tight">ZedTix admin</h1>
      <dl className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {[["Waiting for review", String(pending.length)], ["Tickets sold", String(totals.tickets)], ["Paid to organisers", kwacha(totals.paid)], ["Still owed to organisers", kwacha(owed)], ["Booking fees (buyers)", kwacha(totals.fees)], ["Processing fees withheld", kwacha(totals.deducted)]].map(([k, v]) => (
          <div key={k} className="card p-4"><dt className="text-xs font-semibold uppercase text-zinc-500">{k}</dt><dd className="mt-1 text-2xl font-black">{v}</dd></div>
        ))}
      </dl>

      <section className="mt-8">
        <h2 className="text-xl font-black">Waiting for review</h2>
        <p className="mt-1 text-sm text-zinc-600">
          New organisers&apos; events stay off the site until you approve them. &ldquo;Approve and trust&rdquo; also lets that organiser publish future events without review.
        </p>
        {pending.length === 0 ? (
          <p className="card mt-3 p-5 text-zinc-600">Nothing to review.</p>
        ) : (
          <div className="mt-3 space-y-4">
            {pending.map((r) => <ReviewCard key={r.id} r={r} types={types.filter((t) => t.event_id === r.id)} />)}
          </div>
        )}
      </section>

      {unvetted.length > 0 && (
        <section className="mt-10">
          <h2 className="text-xl font-black">Live, from organisers you haven&apos;t approved</h2>
          <p className="mt-1 text-sm text-zinc-600">
            These went on sale before the review step existed. Check each one: trust the organiser if it is genuine, or take it down.
          </p>
          <div className="mt-3 space-y-4">
            {unvetted.map((r) => <ReviewCard key={r.id} r={r} types={types.filter((t) => t.event_id === r.id)} />)}
          </div>
        </section>
      )}

      <h2 className="mt-10 text-xl font-black">All events</h2>
      <div className="card mt-3 overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-zinc-50 text-left text-xs uppercase tracking-wide text-zinc-500">
            <tr><th className="p-3">Event</th><th className="p-3">Status</th><th className="p-3">Organiser</th><th className="p-3">Tickets</th><th className="p-3">Ticket money</th><th className="p-3">Payout</th><th className="p-3">Fees</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t border-zinc-100">
                <td className="p-3"><Link className="font-semibold hover:underline" href={`/organiser/events/${r.id}`}>{r.title}</Link><br /><span className="text-zinc-500">{eventDate(r.starts_at)}</span> · <Link className="font-semibold text-brand-600 hover:underline" href={`/organiser/events/${r.id}/edit`}>Edit</Link></td>
                <td className="p-3"><StatusBadge status={r.status} /></td>
                <td className="p-3">{r.organiser}<br /><span className="text-zinc-500">{displayPhone(r.organiser_phone)}</span></td>
                <td className="p-3">{r.tickets}</td>
                <td className="p-3 font-semibold">{kwacha(r.gross)}</td>
                <td className="p-3"><PayoutCell id={r.id} gross={r.gross} paid={r.paid} deducted={r.deducted} /></td>
                <td className="p-3">{kwacha(r.fees)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ReviewCard({ r, types }: { r: ReviewRow; types: TypeRow[] }) {
  const live = r.status === "published";
  const waText = live
    ? `Hi ${r.organiser}, this is ZedTix. We're checking your event "${r.title}". Can you confirm a few details?`
    : `Hi ${r.organiser}, this is ZedTix. We're reviewing your event "${r.title}" before it goes on sale. Can you confirm a few details?`;
  return (
    <article className="card overflow-hidden">
      <div className="grid gap-4 p-4 sm:grid-cols-[160px_1fr] sm:p-5">
        <div className="overflow-hidden rounded-md bg-zinc-100">
          {r.image_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={r.image_url} alt="" className="aspect-[4/5] w-full object-cover" />
          ) : (
            <div className="flex aspect-[4/5] items-center justify-center p-3 text-center text-xs text-zinc-500">No poster</div>
          )}
        </div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={r.status} />
            {r.submitted_at && !live && <span className="text-xs text-zinc-500">Submitted {shortDate(r.submitted_at)}</span>}
            {live && r.tickets_sold > 0 && <span className="text-xs font-semibold text-zinc-700">{r.tickets_sold} tickets already sold</span>}
          </div>
          <h3 className="mt-2 text-lg font-black">{r.title}</h3>
          <p className="text-sm text-zinc-700">{eventDate(r.starts_at)} · {r.venue}, {r.city}</p>
          {r.description && <p className="mt-2 line-clamp-4 whitespace-pre-line text-sm text-zinc-600">{r.description}</p>}
          <ul className="mt-2 flex flex-wrap gap-2 text-xs">
            {types.map((t) => (
              <li key={t.name} className="rounded-full bg-zinc-100 px-2.5 py-1 font-semibold">{t.name}: {t.price === 0 ? "Free" : kwacha(t.price)} × {t.quantity}</li>
            ))}
          </ul>
          <div className="mt-3 rounded-md bg-zinc-50 p-3 text-sm">
            <p className="font-semibold">{r.organiser}</p>
            <p className="break-all text-zinc-600">{r.organiser_email} · {displayPhone(r.organiser_phone)}</p>
            <p className="text-zinc-500">
              Joined {shortDate(r.joined_at)} · {r.live_before === 0 ? "No approved events yet" : `${r.live_before} approved event${r.live_before === 1 ? "" : "s"} before`}
            </p>
            <div className="mt-2 flex flex-wrap gap-3 text-sm font-semibold">
              <Link className="text-brand-600 hover:underline" href={`/events/${r.slug}`} target="_blank">Preview page</Link>
              <Link className="text-zinc-800 hover:underline" href={`/organiser/events/${r.id}/edit`}>Edit details</Link>
              <a className="text-green-700 hover:underline" target="_blank" rel="noopener noreferrer"
                href={`https://wa.me/${r.organiser_phone.replace(/\D/g, "")}?text=${encodeURIComponent(waText)}`}>WhatsApp organiser</a>
            </div>
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-3 border-t border-zinc-100 bg-zinc-50/60 p-4 sm:flex-row sm:items-end sm:justify-between sm:p-5">
        <div className="flex flex-wrap gap-2">
          {live ? (
            <form action={setOrganiserTrust}>
              <input type="hidden" name="userId" value={r.organiser_id} />
              <input type="hidden" name="trust" value="1" />
              <button className="btn-primary px-4 py-2 text-sm">Genuine: trust organiser</button>
            </form>
          ) : (
            <>
              <form action={approveEvent}>
                <input type="hidden" name="eventId" value={r.id} />
                <button className="btn-primary px-4 py-2 text-sm">Approve</button>
              </form>
              <form action={approveEvent}>
                <input type="hidden" name="eventId" value={r.id} />
                <input type="hidden" name="trust" value="1" />
                <button className="btn-ghost px-4 py-2 text-sm">Approve and trust organiser</button>
              </form>
            </>
          )}
        </div>
        <form action={rejectEvent} className="flex w-full gap-2 sm:w-auto">
          <input type="hidden" name="eventId" value={r.id} />
          <input name="note" maxLength={500} className="input min-w-0 flex-1 py-2 text-sm sm:w-72"
            placeholder="Reason, shown to the organiser" aria-label={`Reason for ${live ? "taking down" : "rejecting"} ${r.title}`} />
          <button className="btn shrink-0 bg-red-600 px-4 py-2 text-sm text-white hover:bg-red-700">{live ? "Take down" : "Reject"}</button>
        </form>
      </div>
    </article>
  );
}

function PayoutCell({ id, gross, paid, deducted }: { id: string; gross: number; paid: number; deducted: number }) {
  if (gross === 0 && paid === 0) return <span className="text-zinc-400">—</span>;
  const due = gross - paid - deducted;
  const href = `/organiser/events/${id}#payouts`;
  if (due <= 0) {
    return (
      <>
        <Link href={href} className="inline-block rounded-full bg-green-100 px-2.5 py-1 text-xs font-bold text-green-800 hover:underline">
          ✓ Paid {kwacha(paid)}
        </Link>
        {deducted > 0 && <span className="mt-0.5 block text-xs text-zinc-500">{kwacha(deducted)} fees deducted</span>}
      </>
    );
  }
  return (
    <Link href={href} className="block hover:underline">
      <span className="inline-block rounded-full bg-amber-100 px-2.5 py-1 text-xs font-bold text-amber-900">{kwacha(due)} due</span>
      {paid > 0 && <span className="mt-0.5 block text-xs text-zinc-500">{kwacha(paid)} paid</span>}
      <span className="mt-0.5 block text-xs font-semibold text-brand-600">Record payout →</span>
    </Link>
  );
}
