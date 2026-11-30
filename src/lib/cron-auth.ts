import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";

/** Constant-time string comparison (unequal lengths are a mismatch). */
export function tokenMatches(provided: string, expected: string): boolean {
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  // timingSafeEqual requires equal lengths; unequal length is a mismatch.
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Shared guard for Railway cron routes: `Authorization: Bearer ${CRON_SECRET}`.
 * Returns a ready-made error response (503 when CRON_SECRET is unset, 401 on a bad or
 * missing token), or null when the request is authorized.
 */
export function requireCronAuth(request: NextRequest): NextResponse | null {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return NextResponse.json({ error: "Cron is not configured" }, { status: 503 });
  }
  const m = /^Bearer (.+)$/.exec(request.headers.get("authorization") ?? "");
  if (!m || !tokenMatches(m[1], secret)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return null;
}
