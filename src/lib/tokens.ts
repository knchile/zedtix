import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { q } from "./db";

export type TokenPurpose = "reset" | "verify";

const TTL_MINUTES: Record<TokenPurpose, number> = { reset: 60, verify: 60 * 24 * 3 };

function hash(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

/** Make a single-use token. Only its hash is stored. Returns null if the user asked too often. */
export async function createToken(userId: string, purpose: TokenPurpose) {
  const recent = await q<{ n: number }>`
    SELECT count(*)::int AS n FROM auth_tokens
    WHERE user_id = ${userId} AND purpose = ${purpose} AND created_at > now() - interval '1 hour'`;
  if ((recent[0]?.n ?? 0) >= 3) return null;
  const token = randomBytes(32).toString("base64url");
  await q`
    INSERT INTO auth_tokens (user_id, purpose, token_hash, expires_at)
    VALUES (${userId}, ${purpose}, ${hash(token)}, now() + make_interval(mins => ${TTL_MINUTES[purpose]}))`;
  return token;
}

/** Look a token up without using it (to show the reset form). */
export async function peekToken(token: string, purpose: TokenPurpose) {
  if (!/^[A-Za-z0-9_-]{40,60}$/.test(token)) return null;
  const rows = await q<{ user_id: string }>`
    SELECT user_id FROM auth_tokens
    WHERE token_hash = ${hash(token)} AND purpose = ${purpose} AND used_at IS NULL AND expires_at > now()`;
  return rows[0]?.user_id ?? null;
}

/** Use a token once. Returns the user id, or null if it's wrong, used or expired. */
export async function consumeToken(token: string, purpose: TokenPurpose) {
  if (!/^[A-Za-z0-9_-]{40,60}$/.test(token)) return null;
  const rows = await q<{ user_id: string }>`
    UPDATE auth_tokens SET used_at = now()
    WHERE token_hash = ${hash(token)} AND purpose = ${purpose} AND used_at IS NULL AND expires_at > now()
    RETURNING user_id`;
  const userId = rows[0]?.user_id ?? null;
  if (userId) {
    // One reset link at a time: any other open link of the same kind stops working.
    await q`UPDATE auth_tokens SET used_at = now() WHERE user_id = ${userId} AND purpose = ${purpose} AND used_at IS NULL`;
  }
  return userId;
}
