"use server";

import { revalidatePath } from "next/cache";
import { DalError, runAction, type ActionResult } from "@/lib/dal/context";
import { refundRegistration } from "@/lib/dal/stripe-refunds";
import { cancelRegistration, recordOfflinePayment, voidOfflinePayment } from "@/lib/dal/rosters";
import { decideScholarshipRequest } from "@/lib/dal/scholarships";
import { dollarsToCents, type OfflineMethod } from "@/lib/validation/rosters";

// Authorization (canManageProgram / board) is enforced inside the DAL.

function str(fd: FormData, key: string): string {
  const v = fd.get(key);
  return typeof v === "string" ? v : "";
}

function revalidateRoster(path: string) {
  // path is the registrations page the form was rendered on
  if (/^\/programs\/[a-z0-9-]+\/seasons\/[0-9a-f-]{36}\/registrations$/i.test(path)) revalidatePath(path);
}

export async function recordPaymentAction(
  _prev: ActionResult | null,
  fd: FormData
): Promise<ActionResult> {
  const method = str(fd, "method") as OfflineMethod;
  const rawAmount = str(fd, "amount");
  const cents = method === "scholarship" ? 0 : dollarsToCents(rawAmount);
  const result = await runAction(async (ctx) => {
    if (cents === null) throw new DalError("INVALID", "Enter a valid amount, e.g. 75.00.");
    await recordOfflinePayment(ctx, str(fd, "registrationId"), {
      method,
      amountCents: cents,
      reference: str(fd, "reference"),
    });
  });
  if (result.ok) revalidateRoster(str(fd, "path"));
  return result;
}

export async function voidPaymentAction(
  _prev: ActionResult | null,
  fd: FormData
): Promise<ActionResult> {
  const result = await runAction((ctx) =>
    voidOfflinePayment(ctx, str(fd, "registrationId"), str(fd, "reason"))
  );
  if (result.ok) revalidateRoster(str(fd, "path"));
  return result;
}

export async function cancelRegistrationAction(
  _prev: ActionResult<{ warning: string | null }> | null,
  fd: FormData
): Promise<ActionResult<{ warning: string | null }>> {
  const result = await runAction((ctx) =>
    cancelRegistration(ctx, str(fd, "registrationId"), str(fd, "reason"))
  );
  if (result.ok) revalidateRoster(str(fd, "path"));
  return result;
}

export interface RefundActionResult {
  amountCents: number;
  /** The registration was cancelled as part of the refund. */
  cancelled: boolean;
  /** Set when the refund went through but the follow-up cancel did not. */
  cancelError: string | null;
}

export async function refundRegistrationAction(
  _prev: ActionResult<RefundActionResult> | null,
  fd: FormData
): Promise<ActionResult<RefundActionResult>> {
  const raw = str(fd, "amount").trim();
  const cents = raw === "" ? undefined : dollarsToCents(raw);
  const registrationId = str(fd, "registrationId");
  const reason = str(fd, "reason");
  const result = await runAction(async (ctx) => {
    if (cents === null) throw new DalError("INVALID", "Enter a valid amount, e.g. 25.00.");
    const r = await refundRegistration(ctx, registrationId, { amountCents: cents, reason });
    // Staff opted to also take the athlete off the roster, team and emergency sheet. The money has
    // already been sent back at this point, so a failed cancel is reported, not thrown.
    let cancelled = false;
    let cancelError: string | null = null;
    if (str(fd, "cancelToo") === "on") {
      try {
        await cancelRegistration(ctx, registrationId, `Refunded: ${reason.trim()}`.slice(0, 500), { afterRefund: true });
        cancelled = true;
      } catch (err) {
        cancelError =
          err instanceof DalError ? err.message : "The refund went through, but the registration could not be cancelled. Cancel it from the roster.";
      }
    }
    return { amountCents: r.amountCents, cancelled, cancelError };
  });
  if (result.ok) revalidateRoster(str(fd, "path"));
  return result;
}

export async function decideScholarshipAction(
  _prev: ActionResult<{ decision: "approve" | "decline" }> | null,
  fd: FormData
): Promise<ActionResult<{ decision: "approve" | "decline" }>> {
  const result = await runAction((ctx) =>
    decideScholarshipRequest(ctx, str(fd, "requestId"), { decision: str(fd, "decision") as "approve" | "decline", note: str(fd, "note") })
  );
  if (result.ok) revalidateRoster(str(fd, "path"));
  return result;
}
