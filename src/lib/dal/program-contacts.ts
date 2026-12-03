import "server-only";
import { and, eq, inArray, isNull } from "drizzle-orm";
import type { DbOrTx } from "@/db";
import { programRoles, users } from "@/db/schema";

/** Program admins' emails, falling back to the board when a program has no admin. */
export async function programAdminEmails(tx: DbOrTx, programId: string): Promise<string[]> {
  const admins = await tx
    .selectDistinct({ email: users.email })
    .from(programRoles)
    .innerJoin(users, eq(users.id, programRoles.userId))
    .where(and(eq(programRoles.programId, programId), eq(programRoles.role, "program_admin"), isNull(users.deletedAt)));
  if (admins.length > 0) return admins.map((a) => a.email);
  const board = await tx
    .select({ email: users.email })
    .from(users)
    .where(and(inArray(users.orgRole, ["super_admin", "board_member"]), isNull(users.deletedAt)));
  return board.map((b) => b.email);
}
