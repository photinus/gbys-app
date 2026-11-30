import { NextResponse, type NextRequest } from "next/server";
import { unsubscribeByToken } from "@/lib/dal/email-preferences";
import { primaryOrigin } from "@/lib/site-hosts";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const TEXT = { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" };

/**
 * RFC 8058 one-click unsubscribe (List-Unsubscribe-Post). POST only mutates. The answer is
 * identical for valid, unknown and malformed tokens so tokens cannot be probed.
 */
export async function POST(_request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  try {
    await unsubscribeByToken(token, "one_click");
  } catch (err) {
    // NOT_FOUND (bad/unknown token) is deliberately indistinguishable from success.
    if (!(err instanceof Error && err.name === "DalError")) {
      console.error("[unsubscribe] one-click failed", err);
      return new NextResponse("Something went wrong. Please try again.", { status: 500, headers: TEXT });
    }
  }
  return new NextResponse("You have been unsubscribed from Gold Beach Youth Sports marketing email.", {
    status: 200,
    headers: TEXT,
  });
}

/** A GET (link prefetch, browser, scanner) never mutates: send people to the preferences page. */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const url = new URL(`/email-preferences/${encodeURIComponent(token)}`, primaryOrigin());
  return NextResponse.redirect(url, 303);
}
