import type { Metadata } from "next";
import Link from "next/link";
import { AuthForm } from "../../organiser/auth-form";

export const metadata: Metadata = { title: "Sign in", robots: { index: false } };

export default async function AccountLogin({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  return (
    <div className="mx-auto max-w-md px-4 py-12">
      <h1 className="text-3xl font-black tracking-tight">Sign in</h1>
      <p className="mt-2 text-zinc-600">See all your tickets in one place. Organisers sign in here too.</p>
      <AuthForm mode="login" next={next} />
      <p className="mt-4 text-center text-sm text-zinc-600">
        No account yet? <Link className="font-semibold text-brand-600" href="/account/register">Create one to keep your tickets</Link>
      </p>
    </div>
  );
}
