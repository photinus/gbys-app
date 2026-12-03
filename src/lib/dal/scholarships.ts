import "server-only";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { householdGuardians, registrations, scholarshipRequests, seasons } from "@/db/schema";
import { writeAudit } from "@/lib/audit";
import { buildScholarshipReference, scholarshipIneligibleReason } from "@/lib/scholarship-rules";
import { recordPaymentSchema } from "@/lib/validation/rosters";
import {
  scholarshipDecisionSchema,
  scholarshipRequestSchema,
  type ScholarshipDecisionInput,
  type ScholarshipRequestInput,
} from "@/lib/validation/scholarships";
import { DalError, type SessionContext } from "./context";
import { assertProgramReachable, canManageProgram } from "./permissions";
import { applyOfflinePaymentTx, lockRegistration } from "./rosters";
import { notifyFeeHelpDeclined, notifyPaymentReceived, notifyScholarshipRequested } from "./registration-notifications";

/**
 * Scholarship ("fee help") requests. Families ask on their own unpaid registration; program admins
 * and the board answer. Approval records the waiver through the normal offline-payment path, so the
 * ledger, audit trail and the family's confirmation email behave exactly as a direct staff waiver.
 * Nothing here is reachable by coaches or volunteers. The family's note is never copied into audit
 * metadata or emails.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const notFound = () => new DalError("NOT_FOUND", "That registration was not found.");

// ---------------------------------------------------------------------------
// Family: ask for help with the fee
// ---------------------------------------------------------------------------
export async function requestScholarship(
  ctx: SessionContext,
  registrationId: string,
  input: ScholarshipRequestInput
): Promise<{ requestId: string }> {
  if (!UUID_RE.test(registrationId)) throw notFound();
  const data = scholarshipRequestSchema.parse(input);

  const requestId = await db.transaction(async (tx) => {
    // The registration row lock serializes double-clicks: the second caller sees the first one's request.
    const [reg] = await tx
      .select({
        id: registrations.id,
        athleteId: registrations.athleteId,
        seasonId: registrations.seasonId,
        programId: seasons.programId,
        feeCents: registrations.feeCents,
        paymentStatus: registrations.paymentStatus,
        deletedAt: registrations.deletedAt,
      })
      .from(registrations)
      .innerJoin(seasons, eq(seasons.id, registrations.seasonId))
      .where(eq(registrations.id, registrationId))
      .for("update", { of: registrations })
      .limit(1);
    const [link] = reg
      ? await tx
          .select({ canRegister: householdGuardians.canRegister })
          .from(householdGuardians)
          .where(and(eq(householdGuardians.athleteId, reg.athleteId), eq(householdGuardians.userId, ctx.userId)))
          .limit(1)
      : [];
    // Not a guardian: indistinguishable from "does not exist".
    if (!reg || !link) throw notFound();

    const [pending] = await tx
      .select({ id: scholarshipRequests.id })
      .from(scholarshipRequests)
      .where(and(eq(scholarshipRequests.registrationId, reg.id), eq(scholarshipRequests.status, "pending")))
      .limit(1);
    const why = scholarshipIneligibleReason({
      cancelled: !!reg.deletedAt,
      canRegister: link.canRegister,
      paymentStatus: reg.paymentStatus,
      feeCents: reg.feeCents,
      hasPendingRequest: !!pending,
    });
    if (why) throw new DalError(link.canRegister ? "INVALID" : "FORBIDDEN", why);

    const [created] = await tx
      .insert(scholarshipRequests)
      .values({
        registrationId: reg.id,
        programId: reg.programId,
        requestedByUserId: ctx.userId,
        note: data.note || null,
      })
      .returning({ id: scholarshipRequests.id });
    await writeAudit(
      {
        actorUserId: ctx.userId,
        action: "scholarship.requested",
        targetType: "registration",
        targetId: reg.id,
        metadata: { requestId: created.id, seasonId: reg.seasonId, programId: reg.programId },
      },
      tx
    );
    return created.id;
  });

  // After commit; never throws, so a mail problem cannot lose a request that already exists.
  await notifyScholarshipRequested(requestId);
  return { requestId };
}

/** Family takes back a request that is still waiting. */
export async function withdrawScholarshipRequest(ctx: SessionContext, requestId: string): Promise<void> {
  if (!UUID_RE.test(requestId)) throw notFound();
  await db.transaction(async (tx) => {
    const [found] = await tx
      .select({ registrationId: scholarshipRequests.registrationId })
      .from(scholarshipRequests)
      .where(eq(scholarshipRequests.id, requestId))
      .limit(1);
    if (!found) throw notFound();
    // Same lock order as every other path: the registration first, then the request.
    const [reg] = await tx
      .select({ id: registrations.id, athleteId: registrations.athleteId })
      .from(registrations)
      .where(eq(registrations.id, found.registrationId))
      .for("update")
      .limit(1);
    const [link] = reg
      ? await tx
          .select({ canRegister: householdGuardians.canRegister })
          .from(householdGuardians)
          .where(and(eq(householdGuardians.athleteId, reg.athleteId), eq(householdGuardians.userId, ctx.userId)))
          .limit(1)
      : [];
    if (!reg || !link) throw notFound();
    if (!link.canRegister) throw new DalError("FORBIDDEN", "Only a guardian who can register this athlete can do that.");

    const updated = await tx
      .update(scholarshipRequests)
      .set({ status: "withdrawn" })
      .where(and(eq(scholarshipRequests.id, requestId), eq(scholarshipRequests.status, "pending")))
      .returning({ id: scholarshipRequests.id });
    if (updated.length === 0) throw new DalError("INVALID", "That request is no longer waiting for review.");
    await writeAudit(
      {
        actorUserId: ctx.userId,
        action: "scholarship.withdrawn",
        targetType: "registration",
        targetId: reg.id,
        metadata: { requestId },
      },
      tx
    );
  });
}

// ---------------------------------------------------------------------------
// Staff: approve or decline (program admin / board)
// ---------------------------------------------------------------------------
export async function decideScholarshipRequest(
  ctx: SessionContext,
  requestId: string,
  input: ScholarshipDecisionInput
): Promise<{ decision: "approve" | "decline" }> {
  if (!UUID_RE.test(requestId)) throw new DalError("NOT_FOUND", "That request was not found.");
  const data = scholarshipDecisionSchema.parse(input);

  const outcome = await db.transaction(async (tx) => {
    const [found] = await tx
      .select({ registrationId: scholarshipRequests.registrationId })
      .from(scholarshipRequests)
      .where(eq(scholarshipRequests.id, requestId))
      .limit(1);
    if (!found) throw new DalError("NOT_FOUND", "That request was not found.");

    const row = await lockRegistration(tx, found.registrationId);
    if (!row) throw new DalError("NOT_FOUND", "Registration not found.");
    if (!canManageProgram(ctx, row.programId)) {
      throw new DalError("FORBIDDEN", "You do not have permission to review scholarship requests.");
    }
    await assertProgramReachable(ctx, row.programId, tx);

    const [req] = await tx
      .select({ id: scholarshipRequests.id, status: scholarshipRequests.status })
      .from(scholarshipRequests)
      .where(eq(scholarshipRequests.id, requestId))
      .for("update")
      .limit(1);
    if (!req || req.status !== "pending") throw new DalError("INVALID", "That request was already answered.");

    await tx
      .update(scholarshipRequests)
      .set({
        status: data.decision === "approve" ? "approved" : "declined",
        decidedByUserId: ctx.userId,
        decidedAt: new Date(),
        decisionNote: data.note || null,
      })
      .where(eq(scholarshipRequests.id, requestId));

    if (data.decision === "approve") {
      // Marked approved first, so the payment path's "close pending requests" step has nothing to close.
      // Throws (rolling this whole transaction back) if the registration is no longer awaiting payment.
      await applyOfflinePaymentTx(
        tx,
        ctx,
        row,
        recordPaymentSchema.parse({ method: "scholarship", amountCents: 0, reference: buildScholarshipReference(data.note) })
      );
    }
    await writeAudit(
      {
        actorUserId: ctx.userId,
        action: data.decision === "approve" ? "scholarship.approved" : "scholarship.declined",
        targetType: "registration",
        targetId: row.id,
        metadata: { requestId, seasonId: row.seasonId, programId: row.programId },
      },
      tx
    );
    return { registrationId: row.id, decision: data.decision };
  });

  // After commit; never throw. Approval reuses the existing fee-waived confirmation email.
  if (outcome.decision === "approve") await notifyPaymentReceived(outcome.registrationId);
  else await notifyFeeHelpDeclined(outcome.registrationId);
  return { decision: outcome.decision };
}
