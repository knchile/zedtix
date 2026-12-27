"use client";

import { useActionState } from "react";
import { emailMyResetLink, resendVerification, type AccountState } from "./actions";

export function AccountButtons({ kind }: { kind: "verify" | "password" }) {
  const fn = kind === "verify" ? resendVerification : emailMyResetLink;
  const [state, action, pending] = useActionState<AccountState, FormData>(async () => fn(), {});
  if (state.done) {
    return <p className="mt-3 text-sm font-semibold text-green-700">Sent. Check your email (and spam folder).</p>;
  }
  return (
    <form action={action} className={kind === "verify" ? "mt-3" : ""}>
      <button className={kind === "verify" ? "btn-primary px-4 py-2 text-sm" : "btn-ghost px-4 py-2 text-sm"} disabled={pending}>
        {pending ? "Sending…" : kind === "verify" ? "Send confirmation email" : "Change password"}
      </button>
      {state.error && <p role="alert" className="mt-2 text-sm text-red-700">{state.error}</p>}
    </form>
  );
}
