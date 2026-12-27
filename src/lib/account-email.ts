import "server-only";
import { q } from "./db";
import { site } from "./config";
import { passwordResetEmail, verifyEmail } from "./emails";
import { sendEmail } from "./mailer";
import { createToken } from "./tokens";

/** Email a link that confirms the account's email address. Never throws. */
export async function sendVerification(userId: string) {
  try {
    const u = (await q<{ name: string; email: string; email_verified_at: string | null }>`
      SELECT name, email, email_verified_at FROM users WHERE id = ${userId}`)[0];
    if (!u || u.email_verified_at) return "skipped";
    const token = await createToken(userId, "verify");
    if (!token) return "too_many";
    const mail = verifyEmail(u.name, `${site.url}/account/verify?token=${token}`);
    const r = await sendEmail({ to: u.email, ...mail });
    return r.sent ? "sent" : "not_configured";
  } catch (err) {
    console.error("[email] verification failed", err);
    return "failed";
  }
}

/** Email a password reset link if an account exists. Never says whether it does. */
export async function sendPasswordReset(email: string) {
  try {
    const u = (await q<{ id: string; name: string; email: string }>`
      SELECT id, name, email FROM users WHERE email = ${email.toLowerCase()}`)[0];
    if (!u) return;
    const token = await createToken(u.id, "reset");
    if (!token) return;
    const mail = passwordResetEmail(u.name, `${site.url}/account/reset?token=${token}`);
    await sendEmail({ to: u.email, ...mail });
  } catch (err) {
    console.error("[email] password reset failed", err);
  }
}
