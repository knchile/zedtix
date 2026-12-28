import type { Metadata } from "next";
import Link from "next/link";
import { RegisterForm } from "./register-form";

export const metadata: Metadata = { title: "Create your account" };

export default function AccountRegister() {
  return (
    <div className="mx-auto max-w-md px-4 py-12">
      <h1 className="text-3xl font-black tracking-tight">Create your ZedTix account</h1>
      <p className="mt-2 text-zinc-600">Every ticket you buy with this email shows up in your account, so you never lose one.</p>
      <RegisterForm />
      <p className="mt-4 text-center text-sm text-zinc-600">
        Already have an account? <Link className="font-semibold text-brand-600" href="/account/login">Sign in</Link>
      </p>
      <p className="mt-2 text-center text-sm text-zinc-600">
        Selling tickets? <Link className="font-semibold text-brand-600" href="/organiser/register">Create an organiser account</Link>
      </p>
    </div>
  );
}
