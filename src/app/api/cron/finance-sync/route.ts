import { NextResponse, type NextRequest } from "next/server";
import { requireCronAuth } from "@/lib/cron-auth";
import { postPendingPayments } from "@/lib/dal/finance-autopost";
import { syncAllConnections } from "@/lib/dal/finance-banking";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Daily finance job: post any registration payments the live hook missed, then pull
 * bank transactions from SimpleFIN (payout matching runs during the import).
 */
export async function POST(request: NextRequest) {
  const denied = requireCronAuth(request);
  if (denied) return denied;
  try {
    const payments = await postPendingPayments();
    const bank = await syncAllConnections();
    return NextResponse.json({ payments, bank });
  } catch (err) {
    console.error("[cron-finance] failed", err);
    return NextResponse.json({ error: "Finance sync failed" }, { status: 500 });
  }
}
