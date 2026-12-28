import { NextResponse } from "next/server";
import { q } from "@/lib/db";
import { site } from "@/lib/config";
import { consumeToken } from "@/lib/tokens";

export async function GET(req: Request) {
  const token = new URL(req.url).searchParams.get("token") || "";
  const userId = await consumeToken(token, "verify");
  if (!userId) return NextResponse.redirect(`${site.url}/account?verify=expired`, 303);
  await q`UPDATE users SET email_verified_at = COALESCE(email_verified_at, now()) WHERE id = ${userId}`;
  return NextResponse.redirect(`${site.url}/account?verified=1`, 303);
}
