import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SignJWT, jwtVerify } from "jose";
import { q } from "./db";
import { adminEmails } from "./config";

const COOKIE = "zt_session";
const MAX_AGE = 60 * 60 * 24 * 30;

function key() {
  const s = process.env.AUTH_SECRET;
  if (!s || s.length < 32) throw new Error("AUTH_SECRET must be set (32+ characters)");
  return new TextEncoder().encode(s);
}

export type User = {
  id: string; name: string; email: string; phone: string; isAdmin: boolean; emailVerified: boolean;
  /** Admins, and organisers an admin has approved, publish events without review. */
  trusted: boolean;
};

export async function startSession(userId: string) {
  const token = await new SignJWT({ sub: userId })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${MAX_AGE}s`)
    .sign(key());
  const jar = await cookies();
  jar.set(COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: MAX_AGE,
  });
}

export async function endSession() {
  const jar = await cookies();
  jar.delete(COOKIE);
}

export async function currentUser(): Promise<User | null> {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key());
    if (!payload.sub) return null;
    const rows = await q<{ id: string; name: string; email: string; phone: string; email_verified_at: string | null; approved_at: string | null }>`
      SELECT id, name, email, phone, email_verified_at, approved_at FROM users WHERE id = ${payload.sub}`;
    const u = rows[0];
    if (!u) return null;
    const isAdmin = adminEmails().includes(u.email.toLowerCase());
    return {
      id: u.id,
      name: u.name,
      email: u.email,
      phone: u.phone,
      emailVerified: !!u.email_verified_at,
      isAdmin,
      trusted: isAdmin || u.approved_at !== null,
    };
  } catch {
    return null;
  }
}

export async function requireUser(loginPath = "/organiser/login"): Promise<User> {
  const u = await currentUser();
  if (!u) redirect(loginPath);
  return u;
}

export async function requireAdmin(): Promise<User> {
  const u = await requireUser();
  if (!u.isAdmin) redirect("/organiser");
  return u;
}
