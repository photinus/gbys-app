import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { emailPreferences, users } from "@/db/schema";
import type { ConsentSource, UnsubscribeSource } from "@/db/schema/marketing";
import { DalError, type SessionContext } from "./context";
import { canSendMarketing } from "./permissions";

/** Read-only marketing-email consent status for the admin user page. Board only. */
export interface UserEmailConsentAdmin {
  /** Currently opted in (and so can be unsubscribed by an admin). */
  optedIn: boolean;
  consentedAt: Date | null;
  consentSource: ConsentSource | null;
  unsubscribedAt: Date | null;
  unsubscribeSource: UnsubscribeSource | null;
}

export async function getUserEmailConsentForAdmin(ctx: SessionContext, userId: string): Promise<UserEmailConsentAdmin> {
  if (!canSendMarketing(ctx)) throw new DalError("FORBIDDEN", "You do not have permission to do that.");
  if (typeof userId !== "string" || userId.length === 0 || userId.length > 128) {
    throw new DalError("NOT_FOUND", "User not found.");
  }
  const [u] = await db.select({ id: users.id }).from(users).where(eq(users.id, userId)).limit(1);
  if (!u) throw new DalError("NOT_FOUND", "User not found.");
  const [row] = await db.select().from(emailPreferences).where(eq(emailPreferences.userId, userId)).limit(1);
  return {
    optedIn: row?.marketingOptIn ?? false,
    consentedAt: row?.consentedAt ?? null,
    consentSource: row?.consentSource ?? null,
    unsubscribedAt: row?.unsubscribedAt ?? null,
    unsubscribeSource: row?.unsubscribeSource ?? null,
  };
}
