import "server-only";
import { and, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { userCredentials, users, volunteerLogs } from "@/db/schema";

/** Same window as the compliance summary / verification queue. */
export const EXPIRING_WINDOW_DAYS = 30;
const DAY_MS = 86_400_000;

export interface BoardQueueCounts {
  pendingCredentials: number;
  expiringCredentials: number;
  pendingHours: number;
  bouncedEmails: number;
}

/**
 * Org-wide "waiting on the board" counts, shared by /admin (getAdminOverview) and the dashboard's staff
 * band so the two can never disagree. Soft-deleted users are excluded throughout. No permission check
 * here: callers (board-only) own that.
 */
export async function countBoardQueues(now: Date = new Date()): Promise<BoardQueueCounts> {
  const soon = new Date(now.getTime() + EXPIRING_WINDOW_DAYS * DAY_MS);
  const [credRow, hoursRow, bouncedRow] = await Promise.all([
    db
      .select({
        pending: sql<number>`count(*) filter (where ${userCredentials.status} = 'pending_review')::int`,
        expiring: sql<number>`count(*) filter (where ${userCredentials.status} = 'verified' and ${userCredentials.expiresAt} >= ${now} and ${userCredentials.expiresAt} <= ${soon})::int`,
      })
      .from(userCredentials)
      .innerJoin(users, eq(users.id, userCredentials.userId))
      .where(isNull(users.deletedAt)),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(volunteerLogs)
      .innerJoin(users, eq(users.id, volunteerLogs.userId))
      .where(and(eq(volunteerLogs.verificationMethod, "self_reported"), isNull(volunteerLogs.deletedAt))),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(users)
      .where(and(isNull(users.deletedAt), eq(users.emailBounced, true))),
  ]);
  return {
    pendingCredentials: credRow[0]?.pending ?? 0,
    expiringCredentials: credRow[0]?.expiring ?? 0,
    pendingHours: hoursRow[0]?.n ?? 0,
    bouncedEmails: bouncedRow[0]?.n ?? 0,
  };
}
