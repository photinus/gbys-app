import "server-only";
import { and, eq } from "drizzle-orm";
import type { DbTx } from "@/db";
import { scholarshipRequests } from "@/db/schema";
import { writeAudit } from "@/lib/audit";

export type ScholarshipCloseReason = "paid" | "waived" | "cancelled" | "refunded";

/**
 * Closes a registration's pending scholarship request when the registration is settled some other
 * way (card or offline payment, a direct staff waiver, cancellation). Runs inside the caller's
 * transaction, never throws for "nothing to close", and is a no-op when no request is pending.
 * Approval marks its own request approved BEFORE recording the waiver, so it is not touched here.
 */
export async function closePendingScholarshipRequestTx(
  tx: DbTx,
  registrationId: string,
  actorUserId: string | null,
  reason: ScholarshipCloseReason
): Promise<void> {
  const closed = await tx
    .update(scholarshipRequests)
    .set({ status: "withdrawn", closedReason: reason })
    .where(and(eq(scholarshipRequests.registrationId, registrationId), eq(scholarshipRequests.status, "pending")))
    .returning({ id: scholarshipRequests.id });
  for (const c of closed) {
    await writeAudit(
      {
        actorUserId,
        action: "scholarship.closed",
        targetType: "registration",
        targetId: registrationId,
        metadata: { requestId: c.id, reason },
      },
      tx
    );
  }
}
