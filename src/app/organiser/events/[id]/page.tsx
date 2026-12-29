import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { q } from "@/lib/db";
import { displayPhone, eventDate, kwacha } from "@/lib/format";
import { site, uploadsEnabled } from "@/lib/config";
import { statusMeta } from "@/lib/event-status";
import { canEditEvent } from "@/lib/event-permissions";
import { addTickets, resendTicketEmail, setPublished } from "../actions";
import { PosterForm } from "./poster-form";
import { PAYOUT_FEE_PERCENT, PAYOUT_METHODS, payoutSummary, splitPayout, type Payout } from "@/lib/payouts";
import { deletePayout, recordPayout, resendPayoutReceipt } from "@/app/admin/actions";

export const metadata: Metadata = { title: "Event sales", robots: { index: false } };

type Ev = { id: string; organiser_id: string; title: string; slug: string; status: string; starts_at: string; venue: string; city: string; image_url: string | null; review_note: string | null };
type TT = { id: string; name: string; price: number; quantity: number; sold: number; checked_in: number };
type O = { reference: string; buyer_name: string; buyer_phone: string; buyer_email: string | null; subtotal: number; status: string; created_at: string; qty: number; emailed: string | null; email_error: string | null; kind: string; upgrade_to: string | null };

export default async function EventAdmin({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ poster?: string; saved?: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const sp = await searchParams;
  const posterRequired = sp.poster === "required";
  const saved = sp.saved === "1";
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const ev = (await q<Ev>`SELECT id, organiser_id, title, slug, status, starts_at, venue, city, image_url, review_note FROM events WHERE id = ${id}`)[0];
  if (!ev || (ev.organiser_id !== user.id && !user.isAdmin)) notFound();

  const [types, orders, payout] = await Promise.all([
    q<TT>`
      SELECT t.id, t.name, t.price, t.quantity,
        (SELECT count(*) FROM tickets k WHERE k.ticket_type_id = t.id)::int AS sold,
        (SELECT count(*) FROM tickets k WHERE k.ticket_type_id = t.id AND k.checked_in_at IS NOT NULL)::int AS checked_in
      FROM ticket_types t WHERE t.event_id = ${ev.id} ORDER BY t.sort`,
    q<O>`
      SELECT o.reference, o.buyer_name, o.buyer_phone, o.buyer_email, o.subtotal, o.status, o.created_at, o.kind,
        (SELECT t.name FROM order_items i JOIN ticket_types t ON t.id = i.ticket_type_id WHERE i.order_id = o.id LIMIT 1) AS upgrade_to,
        o.ticket_email_sent_at AS emailed, o.ticket_email_error AS email_error,
        (SELECT COALESCE(sum(qty), 0) FROM order_items i WHERE i.order_id = o.id)::int AS qty
      FROM orders o WHERE o.event_id = ${ev.id} AND o.status IN ('paid', 'pending')
      ORDER BY o.created_at DESC LIMIT 200`,
    payoutSummary(ev.id),
  ]);

  const sold = types.reduce((a, t) => a + t.sold, 0);
  const capacity = types.reduce((a, t) => a + t.quantity, 0);
  const checkedIn = types.reduce((a, t) => a + t.checked_in, 0);
  const revenue = orders.filter((o) => o.status === "paid").reduce((a, o) => a + o.subtotal, 0);
  const publicUrl = `${site.url}/events/${ev.slug}`;
  const live = ev.status === "published";
  const inReview = ev.status === "pending";
  const rejected = ev.status === "rejected";
  // Approved organisers publish directly, except an event an admin turned away, which is always re-reviewed.
  const goesLive = user.isAdmin || (user.trusted && !rejected);
  const action = live
    ? { publish: "0", label: "Stop sales", style: "btn-ghost" }
    : inReview
      ? { publish: "0", label: "Withdraw from review", style: "btn-ghost" }
      : { publish: "1", label: goesLive ? "Put on sale" : rejected ? "Resubmit for review" : "Submit for review", style: "btn-primary" };
  const support = `https://wa.me/${site.supportWhatsApp}?text=${encodeURIComponent(`Hi ZedTix, about my event "${ev.title}"`)}`;

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:py-12">
      <Link href="/organiser" className="text-sm font-semibold text-zinc-500 hover:text-zinc-800">← My events</Link>
      <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-black tracking-tight">{ev.title}</h1>
          <p className="text-zinc-600">{eventDate(ev.starts_at)} · {ev.venue}, {ev.city}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canEditEvent(user, ev) && (
            <Link href={`/organiser/events/${ev.id}/edit`} className="btn-ghost">Edit details</Link>
          )}
          <form action={setPublished}>
            <input type="hidden" name="eventId" value={ev.id} />
            <input type="hidden" name="publish" value={action.publish} />
            <button className={action.style}>{action.label}</button>
          </form>
        </div>
      </div>
      {saved && <p role="status" className="mt-4 rounded-md bg-green-50 p-3 text-sm font-semibold text-green-800">Changes saved. They&apos;re on the event page now.</p>}
      {!canEditEvent(user, ev) && (
        <p className="mt-3 text-sm text-zinc-600">
          Need to change something on this live event?{" "}
          <a className="font-semibold underline" href={support} target="_blank" rel="noopener noreferrer">Message ZedTix</a> and we&apos;ll update it for you.
        </p>
      )}

      {inReview && (
        <div role="status" className="mt-5 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <p className="font-bold">ZedTix is reviewing your event</p>
          <p className="mt-1">It goes on sale as soon as it is approved, usually within 24 hours. We may WhatsApp you to confirm details.{" "}
            <a className="font-semibold underline" href={support} target="_blank" rel="noopener noreferrer">Questions? Chat with us</a></p>
        </div>
      )}
      {rejected && (
        <div role="alert" className="mt-5 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-900">
          <p className="font-bold">This event is not on sale</p>
          {ev.review_note && <p className="mt-1 whitespace-pre-line">{ev.review_note}</p>}
          <p className="mt-1">Tickets already sold are still valid at the door. Fix what&apos;s needed and resubmit, or{" "}
            <a className="font-semibold underline" href={support} target="_blank" rel="noopener noreferrer">chat with us</a>.</p>
        </div>
      )}

      <dl className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ["Tickets sold", `${sold} / ${capacity}`],
          ["Ticket revenue", kwacha(revenue)],
          ["Checked in", String(checkedIn)],
          ["Status", statusMeta(ev.status).label],
        ].map(([k, v]) => (
          <div key={k} className="card p-4">
            <dt className="text-xs font-semibold uppercase tracking-wide text-zinc-500">{k}</dt>
            <dd className="mt-1 text-2xl font-black">{v}</dd>
          </div>
        ))}
      </dl>

      {(payout.earned > 0 || payout.paid > 0 || payout.deducted > 0) && <Payouts eventId={ev.id} isAdmin={user.isAdmin} {...payout} />}

      <PosterForm eventId={ev.id} uploads={uploadsEnabled()} current={ev.image_url} required={posterRequired} />

      <section className="card mt-6 p-5">
        <h2 className="font-black">Share your event</h2>
        {!live && <p className="mt-1 text-sm text-zinc-600">Your link starts working for buyers once the event is on sale. Until then only you can preview it.</p>}
        <p className="mt-1 break-all font-mono text-sm text-zinc-700">{publicUrl}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {live && (
            <>
              <a className="btn bg-green-600 px-4 py-2 text-sm text-white hover:bg-green-700" target="_blank" rel="noopener noreferrer"
                href={`https://wa.me/?text=${encodeURIComponent(`Get your tickets for ${ev.title}: ${publicUrl}`)}`}>Share on WhatsApp</a>
              <a className="btn bg-[#1877f2] px-4 py-2 text-sm text-white" target="_blank" rel="noopener noreferrer"
                href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(publicUrl)}`}>Share on Facebook</a>
            </>
          )}
          <Link className="btn-ghost px-4 py-2 text-sm" href={`/events/${ev.slug}`}>{live ? "View page" : "Preview page"}</Link>
        </div>
      </section>

      <section className="mt-6 overflow-hidden rounded-lg bg-night-900 text-white">
        <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <div>
            <p className="eyebrow text-sun-300">At the door</p>
            <p className="mt-1 font-display text-2xl font-extrabold">{checkedIn} of {sold} guests in</p>
            <p className="mt-1 text-sm text-white/75">Opens your camera. Scan each ticket: green means admit, orange means already used.</p>
          </div>
          <Link href={`/organiser/events/${ev.id}/scan`} className="btn-accent shrink-0 px-8 py-4 text-lg">
            Admit guests
          </Link>
        </div>
        <div className="flag-rule" aria-hidden="true" />
      </section>

      <section className="mt-6">
        <h2 className="text-lg font-black">Ticket types</h2>
        <div className="card mt-3 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-zinc-50 text-left text-xs uppercase tracking-wide text-zinc-500">
              <tr><th className="p-3">Type</th><th className="p-3">Price</th><th className="p-3">Sold</th><th className="p-3">In</th><th className="p-3">Add more</th></tr>
            </thead>
            <tbody>
              {types.map((t) => (
                <tr key={t.id} className="border-t border-zinc-100">
                  <td className="p-3 font-semibold">{t.name}</td>
                  <td className="p-3">{kwacha(t.price)}</td>
                  <td className="p-3">{t.sold} / {t.quantity}</td>
                  <td className="p-3">{t.checked_in}</td>
                  <td className="p-3">
                    <form action={addTickets} className="flex gap-1.5">
                      <input type="hidden" name="eventId" value={ev.id} />
                      <input type="hidden" name="ticketTypeId" value={t.id} />
                      <input name="extra" type="number" min={1} className="input w-20 py-1.5 text-sm" placeholder="+50" aria-label={`Add ${t.name} tickets`} />
                      <button className="btn-ghost px-3 py-1.5 text-sm">Add</button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="mt-6">
        <h2 className="text-lg font-black">Orders</h2>
        {orders.length === 0 ? (
          <p className="mt-2 text-zinc-600">No orders yet. Share your link to start selling.</p>
        ) : (
          <div className="card mt-3 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-zinc-50 text-left text-xs uppercase tracking-wide text-zinc-500">
                <tr><th className="p-3">Buyer</th><th className="p-3">Phone</th><th className="p-3">Tickets</th><th className="p-3">Amount</th><th className="p-3">Status</th><th className="p-3">Tickets sent</th></tr>
              </thead>
              <tbody>
                {orders.map((o) => (
                  <tr key={o.reference} className="border-t border-zinc-100">
                    <td className="p-3 font-semibold">{o.buyer_name}</td>
                    <td className="p-3 whitespace-nowrap">{displayPhone(o.buyer_phone)}</td>
                    <td className="p-3">
                      {o.qty}
                      {o.kind === "upgrade" && <span className="ml-1 rounded bg-sun-100 px-1.5 py-0.5 text-xs font-bold text-sun-700">⬆ {o.upgrade_to}</span>}
                    </td>
                    <td className="p-3">{kwacha(o.subtotal)}</td>
                    <td className="p-3">
                      <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${o.status === "paid" ? "bg-green-100 text-green-800" : "bg-amber-100 text-amber-800"}`}>
                        {o.status === "paid" ? "Paid" : "Awaiting payment"}
                      </span>
                    </td>
                    <td className="p-3">
                      {o.status === "paid" && (
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs text-zinc-500" title={o.email_error ?? undefined}>
                            {o.buyer_email ? (o.emailed ? "Emailed" : o.email_error ? "Email failed" : "Sending…") : "No email"}
                          </span>
                          {o.buyer_email && (
                            <form action={resendTicketEmail}>
                              <input type="hidden" name="reference" value={o.reference} />
                              <button className="text-xs font-semibold text-brand-600 hover:underline">Resend email</button>
                            </form>
                          )}
                          <a
                            className="text-xs font-semibold text-brand-600 hover:underline"
                            href={`https://wa.me/${o.buyer_phone}?text=${encodeURIComponent(`Hi ${o.buyer_name.split(" ")[0]}, here are your ZedTix tickets for ${ev.title}: ${site.url}/orders/${o.reference}`)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            WhatsApp
                          </a>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

function Payouts({ eventId, isAdmin, earned, paid, deducted, balance, payouts }: { eventId: string; isAdmin: boolean; earned: number; paid: number; deducted: number; balance: number; payouts: Payout[] }) {
  const settled = balance <= 0 && paid > 0;
  const next = splitPayout(Math.max(0, balance));
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Lusaka" });
  return (
    <section id="payouts" className="card mt-6 scroll-mt-24 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-black">Payouts</h2>
        <a href={`/organiser/events/${eventId}/report`} className="btn-ghost order-last w-full px-3 py-1.5 text-sm sm:order-none sm:ml-auto sm:w-auto">
          Download report (PDF)
        </a>
        {settled ? (
          <span className="rounded-full bg-green-100 px-3 py-1 text-xs font-bold text-green-800">✓ Paid in full</span>
        ) : paid > 0 ? (
          <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-900">Part paid</span>
        ) : (
          <span className="rounded-full bg-zinc-100 px-3 py-1 text-xs font-bold text-zinc-700">Not paid yet</span>
        )}
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
        <div><dt className="text-zinc-500">Ticket money</dt><dd className="text-lg font-black">{kwacha(earned)}</dd></div>
        <div><dt className="text-zinc-500">Processing fees</dt><dd className="text-lg font-black text-zinc-600">{deducted > 0 ? `− ${kwacha(deducted)}` : kwacha(0)}</dd></div>
        <div><dt className="text-zinc-500">Paid to you</dt><dd className="text-lg font-black text-green-700">{kwacha(paid)}</dd></div>
        <div><dt className="text-zinc-500">{balance < 0 ? "Overpaid" : "Still due"}</dt><dd className="text-lg font-black">{kwacha(Math.abs(balance))}</dd></div>
      </dl>
      <p className="mt-1 text-xs text-zinc-500">
        Ticket money is what buyers paid for tickets. Mobile-money processing fees ({PAYOUT_FEE_PERCENT}%) are deducted when we pay you out.
      </p>

      {payouts.length > 0 && (
        <ul className="mt-4 divide-y divide-zinc-100 rounded-md border border-zinc-200 text-sm">
          {payouts.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
              <div>
                <p className="font-bold">{kwacha(p.amount)} <span className="font-normal text-zinc-600">via {p.method}</span>
                  {p.deducted > 0 && <span className="font-normal text-zinc-500"> · {kwacha(p.deducted)} processing fees deducted</span>}</p>
                <p className="text-zinc-500">
                  {new Date(p.paid_at).toLocaleDateString("en-GB", { timeZone: "Africa/Lusaka", day: "numeric", month: "short", year: "numeric" })}
                  {p.reference && <> · Ref <span className="font-mono">{p.reference}</span></>}
                  {p.note && <> · {p.note}</>}
                </p>
              </div>
              {isAdmin && (
                <div className="flex items-center gap-3 text-xs">
                  <span className={p.receipt_sent_at ? "text-green-700" : "text-amber-700"}>
                    {p.receipt_sent_at ? "✓ Receipt emailed" : "Receipt not sent"}
                  </span>
                  <form action={resendPayoutReceipt}>
                    <input type="hidden" name="payoutId" value={p.id} />
                    <button className="font-semibold text-brand-600 hover:underline">{p.receipt_sent_at ? "Resend" : "Send receipt"}</button>
                  </form>
                  <form action={deletePayout}>
                    <input type="hidden" name="payoutId" value={p.id} />
                    <button className="font-semibold text-red-700 hover:underline">Remove</button>
                  </form>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {isAdmin && (
        <form action={recordPayout} className="mt-4 rounded-md bg-zinc-50 p-4">
          <p className="text-sm font-bold">Record a payout <span className="font-normal text-zinc-500">(admins only)</span></p>
          <input type="hidden" name="eventId" value={eventId} />
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <label className="text-xs font-semibold text-zinc-600">Amount sent (K)
              <input className="input mt-1" name="amount" type="number" min={1} inputMode="numeric" required
                defaultValue={next.send > 0 ? next.send : undefined} />
            </label>
            <label className="text-xs font-semibold text-zinc-600">Processing fees deducted (K)
              <input className="input mt-1" name="deducted" type="number" min={0} inputMode="numeric" defaultValue={next.deducted} />
            </label>
          </div>
          {balance > 0 && (
            <p className="mt-1 text-xs text-zinc-500">
              Filled in for the {kwacha(balance)} still due: send {kwacha(next.send)}, deduct {kwacha(next.deducted)} ({PAYOUT_FEE_PERCENT}%). Change them if you sent a different amount.
            </p>
          )}
          <div className="mt-2 grid gap-2 sm:grid-cols-3">
            <select className="input" name="method" required aria-label="How it was paid" defaultValue="Airtel Money">
              {PAYOUT_METHODS.map((m) => <option key={m}>{m}</option>)}
            </select>
            <input className="input" name="paidOn" type="date" max={today} defaultValue={today} aria-label="Date paid" />
            <input className="input" name="reference" maxLength={100} placeholder="Transaction ref" aria-label="Transaction reference" />
          </div>
          <input className="input mt-2" name="note" maxLength={300} placeholder="Note (optional), e.g. cashed out of Lipila, paid to Chanda" aria-label="Note" />
          <button className="btn-primary mt-3 px-4 py-2 text-sm">Save payout and email receipt</button>
          <p className="mt-1 text-xs text-zinc-500">The organiser gets a receipt with the event report attached. Admins get a copy.</p>
        </form>
      )}
    </section>
  );
}
