"use client";

import Link from "next/link";
import { useActionState } from "react";
import { requestReset, type AccountState } from "../actions";

export function ForgotForm() {
  const [state, action, pending] = useActionState<AccountState, FormData>(requestReset, {});
  if (state.done) {
    return (
      <div className="card mt-6 p-6">
        <p className="font-bold">Check your email</p>
        <p className="mt-2 text-zinc-600">
          If there&apos;s a ZedTix account for that email, a reset link is on its way. It works for 1 hour. Check your spam folder if you don&apos;t see it in a few minutes.
        </p>
        <Link href="/account/login" className="btn-ghost mt-4">Back to sign in</Link>
      </div>
    );
  }
  return (
    <form action={action} className="card mt-6 space-y-4 p-6">
      <div>
        <label className="label" htmlFor="email">Email</label>
        <input className="input" id="email" name="email" type="email" required autoComplete="email" />
      </div>
      {state.error && <p role="alert" className="alert-error">{state.error}</p>}
      <button className="btn-primary w-full" disabled={pending}>{pending ? "Sending…" : "Send reset link"}</button>
    </form>
  );
}
