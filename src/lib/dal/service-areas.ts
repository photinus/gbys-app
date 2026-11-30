import "server-only";
import { and, asc, eq } from "drizzle-orm";
import { db, type DbOrTx } from "@/db";
import { serviceAreas } from "@/db/schema";
import { writeAudit } from "@/lib/audit";
import {
  serviceAreaInputSchema,
  serviceAreaUpdateSchema,
  type ServiceAreaInput,
  type ServiceAreaUpdateInput,
} from "@/lib/validation/marketing";
import { DalError, type SessionContext } from "./context";
import { canSendMarketing } from "./permissions";

export interface ServiceAreaRow {
  id: string;
  slug: string;
  name: string;
  sortOrder: number;
  isActive: boolean;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const forbidden = () => new DalError("FORBIDDEN", "You do not have permission to do that.");

function requireManage(ctx: SessionContext) {
  if (!canSendMarketing(ctx)) throw forbidden();
}

function isUniqueViolation(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } };
  return e?.code === "23505" || e?.cause?.code === "23505";
}

const columns = {
  id: serviceAreas.id,
  slug: serviceAreas.slug,
  name: serviceAreas.name,
  sortOrder: serviceAreas.sortOrder,
  isActive: serviceAreas.isActive,
};

/**
 * Service areas for pickers. Any signed-in user may read ACTIVE areas; inactive ones are
 * returned only to the board and only with `includeInactive`.
 */
export async function listServiceAreas(
  ctx: SessionContext,
  opts: { includeInactive?: boolean } = {}
): Promise<ServiceAreaRow[]> {
  const includeInactive = !!opts.includeInactive && canSendMarketing(ctx);
  return db
    .select(columns)
    .from(serviceAreas)
    .where(includeInactive ? undefined : eq(serviceAreas.isActive, true))
    .orderBy(asc(serviceAreas.sortOrder), asc(serviceAreas.name));
}

/** Active areas with no session (signed-out preference page). Non-sensitive. */
export async function listActiveServiceAreasPublic(tx: DbOrTx = db): Promise<ServiceAreaRow[]> {
  return tx
    .select(columns)
    .from(serviceAreas)
    .where(eq(serviceAreas.isActive, true))
    .orderBy(asc(serviceAreas.sortOrder), asc(serviceAreas.name));
}

/**
 * Throws INVALID unless `id` is an existing, active service area. `keepId` (the value
 * already stored on the record being edited) is allowed even if since deactivated, so
 * saving an unrelated edit never fails.
 */
export async function assertServiceAreaUsable(
  tx: DbOrTx,
  id: string | null | undefined,
  keepId?: string | null
): Promise<void> {
  if (!id) return;
  if (!UUID_RE.test(id)) throw new DalError("INVALID", "That service area does not exist.");
  const [a] = await tx
    .select({ isActive: serviceAreas.isActive })
    .from(serviceAreas)
    .where(eq(serviceAreas.id, id))
    .limit(1);
  if (!a) throw new DalError("INVALID", "That service area does not exist.");
  if (!a.isActive && id !== keepId) throw new DalError("INVALID", "That service area is inactive.");
}

export async function createServiceArea(ctx: SessionContext, input: ServiceAreaInput): Promise<{ id: string }> {
  requireManage(ctx);
  const data = serviceAreaInputSchema.parse(input);
  try {
    return await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(serviceAreas)
        .values({ slug: data.slug, name: data.name, sortOrder: data.sortOrder })
        .returning({ id: serviceAreas.id });
      await writeAudit(
        {
          actorUserId: ctx.userId,
          action: "service_area.created",
          targetType: "service_area",
          targetId: row.id,
          metadata: { slug: data.slug, name: data.name },
        },
        tx
      );
      return { id: row.id };
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw new DalError("INVALID", "That slug is already used by another service area.");
    throw err;
  }
}

/** Rename / reorder / (de)activate. The slug is immutable and areas are never deleted. */
export async function updateServiceArea(
  ctx: SessionContext,
  id: string,
  input: ServiceAreaUpdateInput
): Promise<void> {
  requireManage(ctx);
  if (!UUID_RE.test(id)) throw new DalError("NOT_FOUND", "Service area not found.");
  const data = serviceAreaUpdateSchema.parse(input);
  await db.transaction(async (tx) => {
    const [before] = await tx.select().from(serviceAreas).where(eq(serviceAreas.id, id)).for("update").limit(1);
    if (!before) throw new DalError("NOT_FOUND", "Service area not found.");
    const changed: string[] = [];
    if (before.name !== data.name) changed.push("name");
    if (before.sortOrder !== data.sortOrder) changed.push("sortOrder");
    if (before.isActive !== data.isActive) changed.push("isActive");
    if (changed.length === 0) return;
    await tx
      .update(serviceAreas)
      .set({ name: data.name, sortOrder: data.sortOrder, isActive: data.isActive })
      .where(and(eq(serviceAreas.id, id)));
    await writeAudit(
      {
        actorUserId: ctx.userId,
        action: "service_area.updated",
        targetType: "service_area",
        targetId: id,
        metadata: { slug: before.slug, changed, isActive: data.isActive },
      },
      tx
    );
  });
}

/** Convenience wrapper: deactivate (never delete). */
export async function deactivateServiceArea(ctx: SessionContext, id: string): Promise<void> {
  requireManage(ctx);
  if (!UUID_RE.test(id)) throw new DalError("NOT_FOUND", "Service area not found.");
  const [a] = await db.select(columns).from(serviceAreas).where(eq(serviceAreas.id, id)).limit(1);
  if (!a) throw new DalError("NOT_FOUND", "Service area not found.");
  await updateServiceArea(ctx, id, { name: a.name, sortOrder: a.sortOrder, isActive: false });
}
