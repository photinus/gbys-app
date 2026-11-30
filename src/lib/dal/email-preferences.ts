import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db, type DbOrTx, type DbTx } from "@/db";
import { emailPreferenceAreas, emailPreferences, marketingSends, serviceAreas, users } from "@/db/schema";
import type { ConsentSource, UnsubscribeSource } from "@/db/schema/marketing";
import { writeAudit } from "@/lib/audit";
import {
  emailPreferenceInputSchema,
  tokenPreferenceInputSchema,
  type EmailPreferenceInput,
  type TokenPreferenceInput,
} from "@/lib/validation/marketing";
import { DalError, type SessionContext } from "./context";
import { canSendMarketing } from "./permissions";
import { listActiveServiceAreasPublic, type ServiceAreaRow } from "./service-areas";

/**
 * Marketing email consent + service-area preferences.
 *
 * Invariants:
 *  - No `email_preferences` row (or marketing_opt_in = false) means NOT opted in.
 *  - Only the user themselves (profile / preferences page / registration checkbox) can opt IN.
 *    Admins, tokens, webhooks and cron can only opt OUT.
 *  - Unsubscribe tokens are random 32-byte base64url strings; only their sha256 hex is stored.
 */

const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/; // 32 bytes, base64url, no padding
const NOT_FOUND_LINK = "This link is not valid or has expired.";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
export interface EmailPreferencesView {
  marketingOptIn: boolean;
  /** true = every service area; false = only `areaIds`. */
  allAreas: boolean;
  areaIds: string[];
  consentedAt: Date | null;
  consentSource: ConsentSource | null;
  unsubscribedAt: Date | null;
  unsubscribeSource: UnsubscribeSource | null;
  /** Active service areas to choose from. */
  areas: ServiceAreaRow[];
}

export interface TokenPreferencesView {
  /** e.g. "j***@g***.com" (never the full address). */
  maskedEmail: string;
  marketingOptIn: boolean;
  allAreas: boolean;
  areaIds: string[];
  areas: ServiceAreaRow[];
}

export interface ConsentContext {
  ip?: string | null;
  userAgent?: string | null;
}

// ---------------------------------------------------------------------------
// Tokens
// ---------------------------------------------------------------------------
export function hashUnsubscribeToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** New random per-email unsubscribe token. The raw token must never be stored; store `hash`. */
export function createUnsubscribeToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashUnsubscribeToken(token) };
}

export function isWellFormedUnsubscribeToken(token: string): boolean {
  return typeof token === "string" && TOKEN_RE.test(token);
}

/** "jane.doe@gmail.com" -> "j***@g***.com". */
export function maskEmail(email: string): string {
  const [local = "", domain = ""] = email.split("@");
  const dot = domain.lastIndexOf(".");
  const host = dot > 0 ? domain.slice(0, dot) : domain;
  const tld = dot > 0 ? domain.slice(dot) : "";
  return `${local.slice(0, 1)}***@${host.slice(0, 1)}***${tld}`;
}

// ---------------------------------------------------------------------------
// Internals
// ---------------------------------------------------------------------------
type PrefRow = typeof emailPreferences.$inferSelect;

/** Ensures a (default, not-opted-in) row exists and locks it for the rest of the transaction. */
async function lockPrefRow(tx: DbOrTx, userId: string): Promise<PrefRow> {
  await tx.insert(emailPreferences).values({ userId }).onConflictDoNothing();
  const [row] = await tx
    .select()
    .from(emailPreferences)
    .where(eq(emailPreferences.userId, userId))
    .for("update")
    .limit(1);
  return row;
}

async function selectedAreaIds(tx: DbOrTx, userId: string): Promise<string[]> {
  const rows = await tx
    .select({ id: emailPreferenceAreas.serviceAreaId })
    .from(emailPreferenceAreas)
    .where(eq(emailPreferenceAreas.userId, userId));
  return rows.map((r) => r.id);
}

/** Replaces the user's area selection (empty array clears it). */
async function replaceAreas(tx: DbOrTx, userId: string, areaIds: string[]): Promise<void> {
  await tx.delete(emailPreferenceAreas).where(eq(emailPreferenceAreas.userId, userId));
  if (areaIds.length) {
    await tx
      .insert(emailPreferenceAreas)
      .values(areaIds.map((serviceAreaId) => ({ userId, serviceAreaId })))
      .onConflictDoNothing();
  }
}

/** Every id must be an existing ACTIVE area, or one the user already has selected. */
async function assertAreasSelectable(tx: DbOrTx, areaIds: string[], alreadySelected: string[]): Promise<void> {
  if (areaIds.length === 0) return;
  const found = await tx
    .select({ id: serviceAreas.id, isActive: serviceAreas.isActive })
    .from(serviceAreas)
    .where(inArray(serviceAreas.id, areaIds));
  if (found.length !== areaIds.length) throw new DalError("INVALID", "One of the selected areas does not exist.");
  if (found.some((a) => !a.isActive && !alreadySelected.includes(a.id))) {
    throw new DalError("INVALID", "One of the selected areas is no longer available.");
  }
}

/**
 * Marks the user unsubscribed. Idempotent: returns false (and writes nothing) if they were
 * already unsubscribed / not opted in with an unsubscribe timestamp.
 */
async function applyUnsubscribe(
  tx: DbTx,
  userId: string,
  source: UnsubscribeSource,
  actorUserId: string | null,
  extra: Record<string, unknown> = {}
): Promise<boolean> {
  const row = await lockPrefRow(tx, userId);
  if (!row.marketingOptIn && row.unsubscribedAt) return false;
  await tx
    .update(emailPreferences)
    .set({ marketingOptIn: false, unsubscribedAt: new Date(), unsubscribeSource: source })
    .where(eq(emailPreferences.userId, userId));
  await writeAudit(
    {
      actorUserId,
      action: "marketing.unsubscribed",
      targetType: "email_preferences",
      targetId: userId,
      metadata: { source, wasOptedIn: row.marketingOptIn, ...extra },
    },
    tx
  );
  return true;
}

// ---------------------------------------------------------------------------
// Signed-in user
// ---------------------------------------------------------------------------
export async function getMyEmailPreferences(ctx: SessionContext): Promise<EmailPreferencesView> {
  const [row] = await db.select().from(emailPreferences).where(eq(emailPreferences.userId, ctx.userId)).limit(1);
  const areas = await listActiveServiceAreasPublic();
  const areaIds = row ? await selectedAreaIds(db, ctx.userId) : [];
  return {
    marketingOptIn: row?.marketingOptIn ?? false,
    allAreas: row?.allAreas ?? true,
    areaIds,
    consentedAt: row?.consentedAt ?? null,
    consentSource: row?.consentSource ?? null,
    unsubscribedAt: row?.unsubscribedAt ?? null,
    unsubscribeSource: row?.unsubscribeSource ?? null,
    areas,
  };
}

/**
 * The user's own opt-in / opt-out and area choice (profile page or preferences page).
 * Opt-in records consent (time, source, ip, user agent) and clears any unsubscribe; an
 * already-opted-in user keeps their ORIGINAL consent record when only changing areas.
 * Opt-out records unsubscribed_at with source "profile".
 */
export async function updateMyEmailPreferences(
  ctx: SessionContext,
  input: EmailPreferenceInput,
  opts: { source: Extract<ConsentSource, "profile" | "preferences_page"> } & ConsentContext
): Promise<void> {
  const data = emailPreferenceInputSchema.parse(input);
  if (opts.source !== "profile" && opts.source !== "preferences_page") {
    throw new DalError("INVALID", "Invalid consent source.");
  }

  await db.transaction(async (tx) => {
    const before = await lockPrefRow(tx, ctx.userId);
    const currentAreas = await selectedAreaIds(tx, ctx.userId);

    if (!data.marketingOptIn) {
      // Opt out (or stay out). Keep the area choice so re-subscribing is easy.
      if (before.marketingOptIn || !before.unsubscribedAt) {
        await tx
          .update(emailPreferences)
          .set({ marketingOptIn: false, unsubscribedAt: before.unsubscribedAt ?? new Date(), unsubscribeSource: before.unsubscribedAt ? before.unsubscribeSource : "profile" })
          .where(eq(emailPreferences.userId, ctx.userId));
        if (before.marketingOptIn) {
          await tx
            .update(emailPreferences)
            .set({ unsubscribedAt: new Date(), unsubscribeSource: "profile" })
            .where(eq(emailPreferences.userId, ctx.userId));
          await writeAudit(
            {
              actorUserId: ctx.userId,
              action: "marketing.unsubscribed",
              targetType: "email_preferences",
              targetId: ctx.userId,
              metadata: { source: "profile", wasOptedIn: true },
            },
            tx
          );
        }
      }
      return;
    }

    await assertAreasSelectable(tx, data.allAreas ? [] : data.areaIds, currentAreas);

    const newConsent = !before.marketingOptIn;
    await tx
      .update(emailPreferences)
      .set({
        marketingOptIn: true,
        allAreas: data.allAreas,
        ...(newConsent
          ? {
              consentedAt: new Date(),
              consentSource: opts.source,
              consentIp: opts.ip ?? null,
              consentUserAgent: opts.userAgent?.slice(0, 500) ?? null,
              unsubscribedAt: null,
              unsubscribeSource: null,
            }
          : {}),
      })
      .where(eq(emailPreferences.userId, ctx.userId));
    await replaceAreas(tx, ctx.userId, data.allAreas ? [] : data.areaIds);

    await writeAudit(
      {
        actorUserId: ctx.userId,
        action: "marketing.consent_updated",
        targetType: "email_preferences",
        targetId: ctx.userId,
        metadata: {
          optIn: true,
          newConsent,
          source: newConsent ? opts.source : before.consentSource,
          allAreas: data.allAreas,
          areaCount: data.allAreas ? 0 : data.areaIds.length,
        },
      },
      tx
    );
  });
}

/**
 * Registration checkbox: records explicit opt-in (all areas) inside the caller's transaction.
 * ONLY ever opts in. No-op (returns false) when already opted in, or when the user previously
 * unsubscribed via a spam complaint. Returns true when consent was recorded.
 */
export async function setConsentFromRegistration(
  tx: DbOrTx,
  userId: string,
  consent: ConsentContext = {}
): Promise<boolean> {
  const row = await lockPrefRow(tx, userId);
  if (row.marketingOptIn) return false;
  if (row.unsubscribeSource === "complaint") return false;
  await tx
    .update(emailPreferences)
    .set({
      marketingOptIn: true,
      allAreas: true,
      consentedAt: new Date(),
      consentSource: "registration",
      consentIp: consent.ip ?? null,
      consentUserAgent: consent.userAgent?.slice(0, 500) ?? null,
      unsubscribedAt: null,
      unsubscribeSource: null,
    })
    .where(eq(emailPreferences.userId, userId));
  await tx.delete(emailPreferenceAreas).where(eq(emailPreferenceAreas.userId, userId));
  await writeAudit(
    {
      actorUserId: userId,
      action: "marketing.consent_updated",
      targetType: "email_preferences",
      targetId: userId,
      metadata: { optIn: true, newConsent: true, source: "registration", allAreas: true, areaCount: 0 },
    },
    tx
  );
  return true;
}

// ---------------------------------------------------------------------------
// Token (signed-out) access
// ---------------------------------------------------------------------------
async function resolveToken(
  token: string
): Promise<{ sendId: string; userId: string; email: string }> {
  if (!isWellFormedUnsubscribeToken(token)) throw new DalError("NOT_FOUND", NOT_FOUND_LINK);
  const [row] = await db
    .select({ sendId: marketingSends.id, userId: users.id, email: users.email })
    .from(marketingSends)
    .innerJoin(users, eq(users.id, marketingSends.userId))
    .where(and(eq(marketingSends.unsubscribeTokenHash, hashUnsubscribeToken(token)), isNull(users.deletedAt)))
    .limit(1);
  if (!row) throw new DalError("NOT_FOUND", NOT_FOUND_LINK);
  return row;
}

/** Preferences behind an unsubscribe link. Generic NOT_FOUND for any bad / unknown token. */
export async function getPreferencesByToken(token: string): Promise<TokenPreferencesView> {
  const t = await resolveToken(token);
  const [row] = await db.select().from(emailPreferences).where(eq(emailPreferences.userId, t.userId)).limit(1);
  return {
    maskedEmail: maskEmail(t.email),
    marketingOptIn: row?.marketingOptIn ?? false,
    allAreas: row?.allAreas ?? true,
    areaIds: row ? await selectedAreaIds(db, t.userId) : [],
    areas: await listActiveServiceAreasPublic(),
  };
}

/** One-click / link unsubscribe from ALL marketing email. Idempotent. */
export async function unsubscribeByToken(token: string, source: Extract<UnsubscribeSource, "link" | "one_click">): Promise<void> {
  if (source !== "link" && source !== "one_click") throw new DalError("INVALID", "Invalid source.");
  const t = await resolveToken(token);
  await db.transaction((tx) => applyUnsubscribe(tx, t.userId, source, null, { sendId: t.sendId }));
}

/**
 * Preference change from an email link: either unsubscribe from everything, or change which
 * areas they hear about. Never opts anyone IN (an unsubscribed user must sign in to resubscribe).
 */
export async function updatePreferencesByToken(
  token: string,
  input: TokenPreferenceInput,
  source: Extract<UnsubscribeSource, "link" | "one_click"> = "link"
): Promise<void> {
  const data = tokenPreferenceInputSchema.parse(input);
  if (data.unsubscribeAll === true) {
    await unsubscribeByToken(token, source);
    return;
  }
  const t = await resolveToken(token);
  await db.transaction(async (tx) => {
    const row = await lockPrefRow(tx, t.userId);
    if (!row.marketingOptIn) {
      throw new DalError("INVALID", "You are unsubscribed. Sign in and use your profile to resubscribe.");
    }
    const current = await selectedAreaIds(tx, t.userId);
    const areaIds = "areaIds" in data ? data.areaIds : [];
    const allAreas = "allAreas" in data ? data.allAreas : true;
    await assertAreasSelectable(tx, allAreas ? [] : areaIds, current);
    await tx.update(emailPreferences).set({ allAreas }).where(eq(emailPreferences.userId, t.userId));
    await replaceAreas(tx, t.userId, allAreas ? [] : areaIds);
    await writeAudit(
      {
        actorUserId: null,
        action: "marketing.consent_updated",
        targetType: "email_preferences",
        targetId: t.userId,
        metadata: { optIn: true, newConsent: false, source, allAreas, areaCount: allAreas ? 0 : areaIds.length, viaToken: true },
      },
      tx
    );
  });
}

// ---------------------------------------------------------------------------
// Admin / system (opt-out only)
// ---------------------------------------------------------------------------
/** Board only. Admins can only remove consent, never grant it. Returns true if state changed. */
export async function adminUnsubscribeUser(ctx: SessionContext, userId: string): Promise<boolean> {
  if (!canSendMarketing(ctx)) throw new DalError("FORBIDDEN", "You do not have permission to do that.");
  if (typeof userId !== "string" || userId.length === 0 || userId.length > 128) {
    throw new DalError("NOT_FOUND", "User not found.");
  }
  return db.transaction(async (tx) => {
    const [u] = await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).limit(1);
    if (!u) throw new DalError("NOT_FOUND", "User not found.");
    return applyUnsubscribe(tx, userId, "admin", ctx.userId);
  });
}

/** Spam-complaint webhook (system actor). Returns true if a matching user was unsubscribed. */
export async function systemUnsubscribeByEmail(email: string, source: Extract<UnsubscribeSource, "complaint"> = "complaint"): Promise<boolean> {
  const clean = email.trim().toLowerCase();
  if (!clean) return false;
  return db.transaction(async (tx) => {
    const found = await tx
      .select({ id: users.id })
      .from(users)
      .where(sql`lower(${users.email}) = ${clean}`);
    let changed = false;
    for (const u of found) {
      if (await applyUnsubscribe(tx, u.id, source, null)) changed = true;
    }
    return changed;
  });
}

/** Active service areas, ordered (re-export for pages that only import this module). */
export async function listAreaChoices(): Promise<ServiceAreaRow[]> {
  return listActiveServiceAreasPublic();
}

void asc;
