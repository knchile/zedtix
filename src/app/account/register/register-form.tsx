"use client";

import { useActionState } from "react";
import { registerBuyer, type AccountState } from "../actions";

export function RegisterForm() {
  const [state, action, pending] = useActionState<AccountState, FormData>(registerBuyer, {});
  return (
    <form action={action} className="card mt-6 space-y-4 p-6">
      <div>
        <label className="label" htmlFor="name">Your name</label>
        <input className="input" id="name" name="name" required autoComplete="name" />
      </div>
      <div>
        <label className="label" htmlFor="email">Email</label>
        <input className="input" id="email" name="email" type="email" required autoComplete="email" />
        <p className="mt-1 text-xs text-zinc-500">Use the email you buy tickets with.</p>
      </div>
      <div>
        <label className="label" htmlFor="phone">Mobile number</label>
        <input className="input" id="phone" name="phone" required inputMode="tel" autoComplete="tel" placeholder="097 123 4567" />
      </div>
      <div>
        <label className="label" htmlFor="password">Password</label>
        <input className="input" id="password" name="password" type="password" required minLength={8} autoComplete="new-password" />
        <p className="mt-1 text-xs text-zinc-500">At least 8 characters.</p>
      </div>
      {state.error && <p role="alert" className="alert-error">{state.error}</p>}
      <button className="btn-primary w-full" disabled={pending}>{pending ? "Please wait…" : "Create account"}</button>
    </form>
  );
}
