"use server";

import bcrypt from "bcryptjs";
import { redirect } from "next/navigation";
import { z } from "zod";
import { q } from "@/lib/db";
import { currentUser, startSession } from "@/lib/auth";
import { normalisePhone } from "@/lib/format";
import { sendPasswordReset, sendVerification } from "@/lib/account-email";
import { consumeToken } from "@/lib/tokens";

export type AccountState = { error?: string; done?: boolean };

const registerSchema = z.object({
  name: z.string().trim().min(2, "Enter your name").max(80),
  email: z.email("Enter a valid email").transform((e) => e.toLowerCase()),
  phone: z.string().trim(),
  password: z.string().min(8, "Password must be at least 8 characters").max(100),
});

/** Buyer sign-up. Same account works for selling tickets later. */
export async function registerBuyer(_p: AccountState, form: FormData): Promise<AccountState> {
  const parsed = registerSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const { name, email, password } = parsed.data;
  const phone = normalisePhone(parsed.data.phone);
  if (!phone) return { error: "Enter a valid Zambian mobile number, for example 097 123 4567." };

  const exists = await q`SELECT 1 FROM users WHERE email = ${email}`;
  if (exists.length) return { error: "An account with this email already exists. Log in, or reset your password if you forgot it." };

  const hash = await bcrypt.hash(password, 10);
  const u = (await q<{ id: string }>`
    INSERT INTO users (name, email, phone, password_hash) VALUES (${name}, ${email}, ${phone}, ${hash}) RETURNING id`)[0];
  await sendVerification(u.id);
  await startSession(u.id);
  redirect("/account?welcome=1");
}

const emailSchema = z.email().transform((e) => e.toLowerCase());

export async function requestReset(_p: AccountState, form: FormData): Promise<AccountState> {
  const parsed = emailSchema.safeParse(String(form.get("email") || "").trim());
  if (!parsed.success) return { error: "Enter the email you signed up with." };
  await sendPasswordReset(parsed.data);
  return { done: true };
}

export async function resetPassword(_p: AccountState, form: FormData): Promise<AccountState> {
  const token = String(form.get("token") || "");
  const password = String(form.get("password") || "");
  const confirm = String(form.get("confirm") || "");
  if (password.length < 8) return { error: "Password must be at least 8 characters." };
  if (password.length > 100) return { error: "That password is too long." };
  if (password !== confirm) return { error: "The two passwords don't match." };

  const userId = await consumeToken(token, "reset");
  if (!userId) return { error: "This reset link has expired or was already used. Ask for a new one." };

  const hash = await bcrypt.hash(password, 10);
  // The link arrived in their inbox, so the email address is confirmed too.
  await q`UPDATE users SET password_hash = ${hash}, email_verified_at = COALESCE(email_verified_at, now()) WHERE id = ${userId}`;
  await startSession(userId);
  redirect("/account?reset=1");
}

export async function resendVerification(): Promise<AccountState> {
  const user = await currentUser();
  if (!user) return { error: "Please log in again." };
  const r = await sendVerification(user.id);
  if (r === "too_many") return { error: "We've sent a few already. Check your inbox and spam folder, or try again in an hour." };
  if (r === "failed" || r === "not_configured") return { error: "We couldn't send the email just now. Please try again later." };
  return { done: true };
}

/** Logged-in shortcut to change password: emails a reset link to the account's own address. */
export async function emailMyResetLink(): Promise<AccountState> {
  const user = await currentUser();
  if (!user) return { error: "Please log in again." };
  await sendPasswordReset(user.email);
  return { done: true };
}
