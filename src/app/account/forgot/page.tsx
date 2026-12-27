import type { Metadata } from "next";
import { ForgotForm } from "./forgot-form";

export const metadata: Metadata = { title: "Forgot password", robots: { index: false } };

export default function Forgot() {
  return (
    <div className="mx-auto max-w-md px-4 py-12">
      <h1 className="text-3xl font-black tracking-tight">Forgot your password?</h1>
      <p className="mt-2 text-zinc-600">Enter the email you signed up with and we&apos;ll send you a link to choose a new one.</p>
      <ForgotForm />
    </div>
  );
}
