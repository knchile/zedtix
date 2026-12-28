import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { peekToken } from "@/lib/tokens";
import { ResetForm } from "./reset-form";

export const metadata: Metadata = { title: "Choose a new password", robots: { index: false } };

export default async function Reset({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  await connection();
  const { token = "" } = await searchParams;
  const valid = !!(await peekToken(token, "reset"));
  return (
    <div className="mx-auto max-w-md px-4 py-12">
      <h1 className="text-3xl font-black tracking-tight">Choose a new password</h1>
      {valid ? (
        <ResetForm token={token} />
      ) : (
        <div className="card mt-6 p-6">
          <p className="font-bold">This link has expired or was already used.</p>
          <p className="mt-2 text-zinc-600">Reset links work once, for 1 hour. You can ask for a new one.</p>
          <Link href="/account/forgot" className="btn-primary mt-4">Send a new link</Link>
        </div>
      )}
    </div>
  );
}
