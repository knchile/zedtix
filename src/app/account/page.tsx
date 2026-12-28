import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { requireUser } from "@/lib/auth";
import { q } from "@/lib/db";
import { eventDate } from "@/lib/format";
import { logout } from "../organiser/actions";
import { AccountButtons } from "./account-buttons";

export const metadata: Metadata = { title: "My tickets", robots: { index: false } };

type Row = {
  reference: string;
  title: string;
  slug: string;
  venue: string;
  city: string;
  starts_at: string;
  n: number;
  used: number;
};

function Notice({ tone = "green", children }: { tone?: "green" | "amber"; children: React.ReactNode }) {
  const cls = tone === "green" ? "bg-green-50 text-green-900" : "bg-amber-50 text-amber-900";
  return <div className={`mt-6 rounded-2xl p-4 ${cls}`}>{children}</div>;
}

export default async function MyTickets({
  searchParams,
}: {
  searchParams: Promise<{ welcome?: string; verified?: string; verify?: string; reset?: string }>;
}) {
  await connection();
  const user = await requireUser("/account/login?next=/account");
  const sp = await searchParams;

  // Tickets bought while signed in, plus tickets bought as a guest with this (confirmed) email.
  const orders = await q<Row>`
    SELECT o.reference, e.title, e.slug, e.venue, e.city, e.starts_at,
      (SELECT count(*) FROM tickets k WHERE k.order_id = o.id)::int AS n,
      (SELECT count(*) FROM tickets k WHERE k.order_id = o.id AND k.checked_in_at IS NOT NULL)::int AS used
    FROM orders o JOIN events e ON e.id = o.event_id
    WHERE o.status = 'paid'
      AND (o.user_id = ${user.id} OR (${user.emailVerified} AND lower(o.buyer_email) = ${user.email.toLowerCase()}))
    ORDER BY e.starts_at DESC LIMIT 100`;
  const hasEvents = (await q`SELECT 1 FROM events WHERE organiser_id = ${user.id} LIMIT 1`).length > 0;

  const cutoff = Date.now() - 6 * 3600 * 1000;
  const upcoming = orders.filter((o) => new Date(o.starts_at).getTime() >= cutoff).reverse();
  const past = orders.filter((o) => new Date(o.starts_at).getTime() < cutoff);

  return (
    <div className="mx-auto max-w-3xl px-4 py-8 sm:py-12">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-sm text-zinc-500">Hi {user.name.split(" ")[0]}</p>
          <h1 className="text-3xl font-black tracking-tight">My tickets</h1>
        </div>
        <div className="flex gap-2">
          {hasEvents && <Link href="/organiser" className="btn-ghost">My events</Link>}
          <Link href="/#events" className="btn-primary">Find events</Link>
        </div>
      </div>

      {sp.welcome && <Notice>Welcome to ZedTix! We&apos;ve sent a link to {user.email}. Tap it to confirm your email.</Notice>}
      {sp.verified && <Notice>Your email is confirmed. Tickets bought with {user.email} now show here.</Notice>}
      {sp.reset && <Notice>Your new password is saved.</Notice>}
      {sp.verify === "expired" && <Notice tone="amber">That confirmation link has expired or was already used.</Notice>}

      {!user.emailVerified && (
        <div className="card mt-6 p-5">
          <p className="font-bold">Confirm your email to see every ticket</p>
          <p className="mt-1 text-sm text-zinc-600">
            Tickets you buy while signed in always show here. To also see tickets bought with {user.email} before you signed in, confirm your email first.
          </p>
          <AccountButtons kind="verify" />
        </div>
      )}

      <section className="mt-8">
        <h2 className="text-lg font-black">Upcoming</h2>
        {upcoming.length === 0 ? (
          <div className="card mt-3 p-6 text-center">
            <p className="font-semibold">No upcoming tickets yet.</p>
            <p className="mt-1 text-sm text-zinc-600">Tickets you buy with {user.email} will appear here.</p>
          </div>
        ) : (
          <ul className="mt-3 space-y-3">{upcoming.map((o) => <OrderCard key={o.reference} o={o} />)}</ul>
        )}
      </section>

      {past.length > 0 && (
        <section className="mt-8">
          <h2 className="text-lg font-black text-zinc-500">Past events</h2>
          <ul className="mt-3 space-y-3 opacity-80">{past.map((o) => <OrderCard key={o.reference} o={o} past />)}</ul>
        </section>
      )}

      <section className="card mt-10 p-5 text-sm">
        <h2 className="font-bold">Account</h2>
        <p className="mt-1 text-zinc-600">{user.name} · {user.email}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <AccountButtons kind="password" />
          <form action={logout}><button className="btn-ghost px-4 py-2 text-sm">Sign out</button></form>
        </div>
      </section>
    </div>
  );
}

function OrderCard({ o, past }: { o: Row; past?: boolean }) {
  return (
    <li className="card overflow-hidden">
      <div className="flag-rule" aria-hidden="true" />
      <div className="flex flex-wrap items-center justify-between gap-4 p-4">
        <div className="min-w-0">
          <p className="text-sm font-bold text-brand-600">{eventDate(o.starts_at)}</p>
          <p className="truncate text-lg font-black">{o.title}</p>
          <p className="text-sm text-zinc-600">{o.venue}, {o.city} · {o.n} ticket{o.n === 1 ? "" : "s"}{o.used ? ` · ${o.used} used` : ""}</p>
        </div>
        <div className="flex gap-2">
          {!past && <Link href={`/orders/${o.reference}`} className="btn-primary px-4 py-2 text-sm">Show tickets</Link>}
          <a href={`/orders/${o.reference}/pdf`} className="btn-ghost px-4 py-2 text-sm">PDF</a>
        </div>
      </div>
    </li>
  );
}
