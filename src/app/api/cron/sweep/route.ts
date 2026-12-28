import { NextResponse } from "next/server";
import { sweep } from "@/lib/orders";

export const maxDuration = 60;

/**
 * Scheduled safety net (see vercel.json). Vercel sends "Authorization: Bearer $CRON_SECRET".
 * Runs every 2 hours so the free database can still sleep between runs.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const result = await sweep();
  console.log("[sweep]", JSON.stringify(result));
  return NextResponse.json(result);
}
