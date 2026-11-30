import { NextResponse, type NextRequest } from "next/server";
import { requireCronAuth } from "@/lib/cron-auth";
import { runMarketingSendBatch } from "@/lib/dal/marketing-delivery";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Every ~5 minutes: send one throttled batch of queued marketing email, finalize finished campaigns. */
export async function POST(request: NextRequest) {
  const denied = requireCronAuth(request);
  if (denied) return denied;
  try {
    const summary = await runMarketingSendBatch();
    return NextResponse.json(summary);
  } catch (err) {
    console.error("[cron-marketing] batch failed", err);
    return NextResponse.json({ error: "Marketing send failed" }, { status: 500 });
  }
}

// Only POST is exported: Next answers other methods with 405.
