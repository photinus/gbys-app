import { NextResponse, type NextRequest } from "next/server";
import { requireCronAuth } from "@/lib/cron-auth";
import { runComplianceSweep } from "@/lib/dal/cron-compliance";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const denied = requireCronAuth(request);
  if (denied) return denied;
  try {
    const summary = await runComplianceSweep();
    return NextResponse.json(summary);
  } catch (err) {
    console.error("[cron-compliance] sweep failed", err);
    return NextResponse.json({ error: "Sweep failed" }, { status: 500 });
  }
}

// Only POST is exported: Next answers other methods with 405.
