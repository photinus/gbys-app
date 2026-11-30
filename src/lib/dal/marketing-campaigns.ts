import "server-only";
import { and, asc, count, desc, eq, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { db, type DbOrTx } from "@/db";
import {
  emailPreferenceAreas,
  emailPreferences,
  marketingCampaigns,
  marketingSends,
  orgSettings,
  serviceAreas,
  users,
} from "@/db/schema";
import { writeAudit } from "@/lib/audit";
import {
  MAX_TEST_SENDS_PER_HOUR,
  campaignInputSchema,
  type CampaignInput,
} from "@/lib/validation/marketing";
import { DalError, type SessionContext } from "./context";
import { createUnsubscribeToken } from "./email-preferences";
import { canSendMarketing } from "./permissions";
import { assertServiceAreaUsable } from "./service-areas";

/**
 * Marketing campaigns. Board only (canSendMarketing). The cron worker (another module) uses the
 * "worker" section at the bottom, which takes no SessionContext (system actor).
 *
 * Lifecycle: draft -> queued (audience snapshotted into marketing_sends) -> sending (worker has
 * started) -> sent. draft/queued can be cancelled. Test sends (is_test) are never picked up by
 * the worker and are excluded from every count.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const INSERT_CHUNK = 500;
/** A send stuck in "sending" longer than this (worker crashed) is re-claimed. */
export const SEND_CLAIM_STALE_MS = 15 * 60 * 1000;
/** Attempts before a send is marked failed. */
export const MAX_SEND_ATTEMPTS = 3;

export type CampaignStatus = "draft" | "queued" | "sending" | "sent" | "cancelled";

export interface CampaignRow {
  id: string;
  subject: string;
  bodyText: string;
  targetAreaId: string | null;
  /** null = org-wide. */
  targetAreaName: string | null;
  status: CampaignStatus;
  createdByName: string | null;
  queuedAt: Date | null;
  sentAt: Date | null;
  /** Snapshot size taken at queue time. */
  recipientCount: number;
  /** Final counts (set when the campaign finishes); see live* for in-flight numbers. */
  sentCount: number;
  failedCount: number;
  /** Live counts of non-test sends. */
  liveSent: number;
  liveFailed: number;
  livePending: number;
  liveSkipped: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface AudienceMember {
  userId: string;
  /** Lowercased. */
  email: string;
}

export interface AudiencePreview {
  /** Recipients for the requested target (null = org-wide). */
  total: number;
  byArea: { areaId: string; name: string; count: number }[];
}

export interface TestSendTicket {
  sendId: string;
  /** Recipient (the requesting board member). */
  email: string;
  /** RAW unsubscribe token for this email: put it in the link; it is not stored anywhere. */
  token: string;
  subject: string;
  bodyText: string;
  campaignId: string;
}

export interface ClaimedSend {
  sendId: string;
  campaignId: string;
  userId: string | null;
  email: string;
  subject: string;
  bodyText: string;
  attempts: number;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
const forbidden = () => new DalError("FORBIDDEN", "You do not have permission to do that.");

function requireMarketing(ctx: SessionContext) {
  if (!canSendMarketing(ctx)) throw forbidden();
}

function assertUuid(id: string, what = "campaign"): void {
  if (typeof id !== "string" || !UUID_RE.test(id)) throw new DalError("NOT_FOUND", `That ${what} was not found.`);
}

/**
 * Who may receive a campaign targeted at `areaId` (null = org-wide): live, verified, non-bounced
 * accounts that are opted in, not unsubscribed, and whose area choice matches. Mirrors
 * matchesArea() in src/lib/marketing-audience.ts.
 */
function audienceWhere(areaId: string | null): SQL {
  const areaCond =
    areaId === null
      ? sql`true`
      : or(
          eq(emailPreferences.allAreas, true),
          sql`exists (select 1 from ${emailPreferenceAreas} epa where epa.user_id = ${users.id} and epa.service_area_id = ${areaId}::uuid)`
        )!;
  return and(
    isNull(users.deletedAt),
    eq(users.emailBounced, false),
    eq(users.emailVerified, true),
    eq(emailPreferences.marketingOptIn, true),
    isNull(emailPreferences.unsubscribedAt),
    areaCond
  )!;
}

/** Eligible recipients, deduped by lowercased email (oldest account wins). */
export async function resolveAudience(areaId: string | null, tx: DbOrTx = db): Promise<AudienceMember[]> {
  if (areaId !== null) assertUuid(areaId, "service area");
  const rows = await tx
    .select({ userId: users.id, email: sql<string>`lower(${users.email})` })
    .from(users)
    .innerJoin(emailPreferences, eq(emailPreferences.userId, users.id))
    .where(audienceWhere(areaId))
    .orderBy(asc(users.createdAt), asc(users.id));
  const seen = new Set<string>();
  const out: AudienceMember[] = [];
  for (const r of rows) {
    if (seen.has(r.email)) continue;
    seen.add(r.email);
    out.push(r);
  }
  return out;
}

async function countAudience(areaId: string | null, tx: DbOrTx = db): Promise<number> {
  const [r] = await tx
    .select({ n: sql<number>`count(distinct lower(${users.email}))`.mapWith(Number) })
    .from(users)
    .innerJoin(emailPreferences, eq(emailPreferences.userId, users.id))
    .where(audienceWhere(areaId));
  return r?.n ?? 0;
}

const liveCount = (status: string) =>
  sql<number>`(select count(*) from ${marketingSends} ms where ms.campaign_id = ${marketingCampaigns.id} and not ms.is_test and ms.status = ${status})`.mapWith(Number);

const campaignColumns = {
  id: marketingCampaigns.id,
  subject: marketingCampaigns.subject,
  bodyText: marketingCampaigns.bodyText,
  targetAreaId: marketingCampaigns.targetAreaId,
  targetAreaName: serviceAreas.name,
  status: marketingCampaigns.status,
  createdByName: users.name,
  queuedAt: marketingCampaigns.queuedAt,
  sentAt: marketingCampaigns.sentAt,
  recipientCount: marketingCampaigns.recipientCount,
  sentCount: marketingCampaigns.sentCount,
  failedCount: marketingCampaigns.failedCount,
  liveSent: liveCount("sent"),
  liveFailed: liveCount("failed"),
  livePending: sql<number>`(select count(*) from ${marketingSends} ms where ms.campaign_id = ${marketingCampaigns.id} and not ms.is_test and ms.status in ('pending','sending'))`.mapWith(Number),
  liveSkipped: liveCount("skipped"),
  createdAt: marketingCampaigns.createdAt,
  updatedAt: marketingCampaigns.updatedAt,
};

function campaignSelect() {
  return db
    .select(campaignColumns)
    .from(marketingCampaigns)
    .leftJoin(serviceAreas, eq(serviceAreas.id, marketingCampaigns.targetAreaId))
    .leftJoin(users, eq(users.id, marketingCampaigns.createdByUserId));
}

// ---------------------------------------------------------------------------
// Board: read
// ---------------------------------------------------------------------------
export async function listCampaigns(ctx: SessionContext): Promise<CampaignRow[]> {
  requireMarketing(ctx);
  return campaignSelect().orderBy(desc(marketingCampaigns.createdAt));
}

export async function getCampaign(ctx: SessionContext, id: string): Promise<CampaignRow> {
  requireMarketing(ctx);
  assertUuid(id);
  const [row] = await campaignSelect().where(eq(marketingCampaigns.id, id)).limit(1);
  if (!row) throw new DalError("NOT_FOUND", "That campaign was not found.");
  return row;
}

/** How many people a campaign aimed at `areaId` (null = org-wide) would reach right now, plus per-area counts. */
export async function previewRecipientCount(ctx: SessionContext, areaId: string | null): Promise<AudiencePreview> {
  requireMarketing(ctx);
  if (areaId !== null) assertUuid(areaId, "service area");
  const areas = await db
    .select({ id: serviceAreas.id, name: serviceAreas.name })
    .from(serviceAreas)
    .where(eq(serviceAreas.isActive, true))
    .orderBy(asc(serviceAreas.sortOrder), asc(serviceAreas.name));
  const total = await countAudience(areaId);
  const byArea = await Promise.all(
    areas.map(async (a) => ({ areaId: a.id, name: a.name, count: await countAudience(a.id) }))
  );
  return { total, byArea };
}

// ---------------------------------------------------------------------------
// Board: draft management
// ---------------------------------------------------------------------------
export async function createCampaign(ctx: SessionContext, input: CampaignInput): Promise<{ id: string }> {
  requireMarketing(ctx);
  const data = campaignInputSchema.parse(input);
  return db.transaction(async (tx) => {
    await assertServiceAreaUsable(tx, data.targetAreaId);
    const [row] = await tx
      .insert(marketingCampaigns)
      .values({
        subject: data.subject,
        bodyText: data.bodyText,
        targetAreaId: data.targetAreaId,
        createdByUserId: ctx.userId,
      })
      .returning({ id: marketingCampaigns.id });
    await writeAudit(
      {
        actorUserId: ctx.userId,
        action: "marketing.campaign_created",
        targetType: "marketing_campaign",
        targetId: row.id,
        metadata: { subject: data.subject, targetAreaId: data.targetAreaId },
      },
      tx
    );
    return { id: row.id };
  });
}

/** Edit a DRAFT only. Queued / sending / sent / cancelled campaigns are immutable. */
export async function updateCampaign(ctx: SessionContext, id: string, input: CampaignInput): Promise<void> {
  requireMarketing(ctx);
  assertUuid(id);
  const data = campaignInputSchema.parse(input);
  await db.transaction(async (tx) => {
    const [before] = await tx
      .select()
      .from(marketingCampaigns)
      .where(eq(marketingCampaigns.id, id))
      .for("update")
      .limit(1);
    if (!before) throw new DalError("NOT_FOUND", "That campaign was not found.");
    if (before.status !== "draft") throw new DalError("INVALID", "Only a draft campaign can be edited.");
    await assertServiceAreaUsable(tx, data.targetAreaId, before.targetAreaId);

    const changed: string[] = [];
    if (before.subject !== data.subject) changed.push("subject");
    if (before.bodyText !== data.bodyText) changed.push("bodyText");
    if ((before.targetAreaId ?? null) !== data.targetAreaId) changed.push("targetAreaId");
    if (changed.length === 0) return;

    await tx
      .update(marketingCampaigns)
      .set({ subject: data.subject, bodyText: data.bodyText, targetAreaId: data.targetAreaId })
      .where(eq(marketingCampaigns.id, id));
    await writeAudit(
      {
        actorUserId: ctx.userId,
        action: "marketing.campaign_updated",
        targetType: "marketing_campaign",
        targetId: id,
        metadata: { changed },
      },
      tx
    );
  });
}

/** Cancel a draft or queued campaign. Cancelling a queued one marks its pending sends skipped. */
export async function cancelCampaign(ctx: SessionContext, id: string): Promise<void> {
  requireMarketing(ctx);
  assertUuid(id);
  await db.transaction(async (tx) => {
    const [c] = await tx
      .select({ status: marketingCampaigns.status })
      .from(marketingCampaigns)
      .where(eq(marketingCampaigns.id, id))
      .for("update")
      .limit(1);
    if (!c) throw new DalError("NOT_FOUND", "That campaign was not found.");
    if (c.status !== "draft" && c.status !== "queued") {
      throw new DalError("INVALID", "Only a draft or queued campaign can be cancelled.");
    }
    let skipped = 0;
    if (c.status === "queued") {
      const rows = await tx
        .update(marketingSends)
        .set({ status: "skipped", lastError: "campaign cancelled" })
        .where(
          and(
            eq(marketingSends.campaignId, id),
            eq(marketingSends.isTest, false),
            eq(marketingSends.status, "pending")
          )
        )
        .returning({ id: marketingSends.id });
      skipped = rows.length;
    }
    await tx.update(marketingCampaigns).set({ status: "cancelled" }).where(eq(marketingCampaigns.id, id));
    await writeAudit(
      {
        actorUserId: ctx.userId,
        action: "marketing.campaign_cancelled",
        targetType: "marketing_campaign",
        targetId: id,
        metadata: { from: c.status, skippedSends: skipped },
      },
      tx
    );
  });
}

// ---------------------------------------------------------------------------
// Board: queue + test
// ---------------------------------------------------------------------------
/**
 * Snapshots the audience into pending marketing_sends and marks the campaign queued (one
 * transaction, campaign row locked). Requires org_settings.mailing_address (CAN-SPAM footer)
 * and at least one recipient. Rows are inserted with a NULL unsubscribe_token_hash: the raw
 * token can never be recovered from a stored hash, so the worker mints it at send time with
 * issueSendUnsubscribeToken(sendId).
 */
export async function queueCampaign(
  ctx: SessionContext,
  id: string
): Promise<{ recipientCount: number }> {
  requireMarketing(ctx);
  assertUuid(id);
  return db.transaction(async (tx) => {
    const [c] = await tx
      .select()
      .from(marketingCampaigns)
      .where(eq(marketingCampaigns.id, id))
      .for("update")
      .limit(1);
    if (!c) throw new DalError("NOT_FOUND", "That campaign was not found.");
    if (c.status !== "draft") throw new DalError("INVALID", "Only a draft campaign can be queued.");

    const [org] = await tx
      .select({ mailingAddress: orgSettings.mailingAddress })
      .from(orgSettings)
      .where(eq(orgSettings.id, 1))
      .limit(1);
    if (!org?.mailingAddress || org.mailingAddress.trim() === "") {
      throw new DalError(
        "INVALID",
        "Add the organization's mailing address in Settings before sending marketing email (it is required in every email footer)."
      );
    }
    if (c.targetAreaId) await assertServiceAreaUsable(tx, c.targetAreaId, c.targetAreaId);

    const audience = await resolveAudience(c.targetAreaId, tx);
    if (audience.length === 0) {
      throw new DalError("INVALID", "No opted-in recipients match this audience, so there is nothing to send.");
    }

    for (let i = 0; i < audience.length; i += INSERT_CHUNK) {
      await tx.insert(marketingSends).values(
        audience.slice(i, i + INSERT_CHUNK).map((m) => ({
          campaignId: id,
          userId: m.userId,
          email: m.email,
          isTest: false,
          status: "pending" as const,
        }))
      );
    }
    const now = new Date();
    await tx
      .update(marketingCampaigns)
      .set({
        status: "queued",
        recipientCount: audience.length,
        queuedAt: now,
        queuedByUserId: ctx.userId,
      })
      .where(eq(marketingCampaigns.id, id));
    await writeAudit(
      {
        actorUserId: ctx.userId,
        action: "marketing.campaign_queued",
        targetType: "marketing_campaign",
        targetId: id,
        metadata: { recipientCount: audience.length, targetAreaId: c.targetAreaId, subject: c.subject },
      },
      tx
    );
    return { recipientCount: audience.length };
  });
}

/**
 * Records a test send to the requesting board member (max 5 per campaign per hour) and returns
 * the data the email layer needs, including the RAW unsubscribe token. The send row is created
 * in "sending" state: call markSendSent(sendId) / markSendFailed(sendId, ...) afterwards.
 */
export async function sendTestCampaign(ctx: SessionContext, id: string): Promise<TestSendTicket> {
  requireMarketing(ctx);
  assertUuid(id);
  return db.transaction(async (tx) => {
    const [c] = await tx
      .select({
        id: marketingCampaigns.id,
        status: marketingCampaigns.status,
        subject: marketingCampaigns.subject,
        bodyText: marketingCampaigns.bodyText,
      })
      .from(marketingCampaigns)
      .where(eq(marketingCampaigns.id, id))
      .for("update")
      .limit(1);
    if (!c) throw new DalError("NOT_FOUND", "That campaign was not found.");
    if (c.status === "cancelled") throw new DalError("INVALID", "A cancelled campaign cannot be tested.");

    const [{ n }] = await tx
      .select({ n: count() })
      .from(marketingSends)
      .where(
        and(
          eq(marketingSends.campaignId, id),
          eq(marketingSends.isTest, true),
          sql`${marketingSends.createdAt} > now() - interval '1 hour'`
        )
      );
    if (n >= MAX_TEST_SENDS_PER_HOUR) {
      throw new DalError("INVALID", `You can send at most ${MAX_TEST_SENDS_PER_HOUR} test emails per campaign per hour. Try again later.`);
    }

    const { token, hash } = createUnsubscribeToken();
    const email = ctx.email.trim().toLowerCase();
    const [row] = await tx
      .insert(marketingSends)
      .values({
        campaignId: id,
        userId: ctx.userId,
        email,
        isTest: true,
        status: "sending",
        attempts: 1,
        claimedAt: new Date(),
        unsubscribeTokenHash: hash,
      })
      .returning({ id: marketingSends.id });
    await writeAudit(
      {
        actorUserId: ctx.userId,
        action: "marketing.campaign_test_sent",
        targetType: "marketing_campaign",
        targetId: id,
        metadata: { sendId: row.id },
      },
      tx
    );
    return { sendId: row.id, email, token, subject: c.subject, bodyText: c.bodyText, campaignId: id };
  });
}

// ---------------------------------------------------------------------------
// Worker (system actor, no SessionContext). Used by the cron route.
// ---------------------------------------------------------------------------
/**
 * Atomically claims up to `limit` pending sends (and stale "sending" ones) from queued/sending
 * campaigns, bumping attempts and moving queued campaigns to "sending". Recipients who are no
 * longer eligible (unsubscribed, bounced, deleted, area changed) are marked skipped instead of
 * returned. Test sends are never claimed.
 */
export async function claimSendBatch(limit = 50): Promise<ClaimedSend[]> {
  const n = Math.max(1, Math.min(500, Math.floor(limit)));
  return db.transaction(async (tx) => {
    // Lock campaigns first (same order as cancelCampaign) so a cancel cannot interleave with a claim.
    const camps = await tx
      .select({ id: marketingCampaigns.id })
      .from(marketingCampaigns)
      .where(inArray(marketingCampaigns.status, ["queued", "sending"]))
      .orderBy(asc(marketingCampaigns.queuedAt))
      .for("update", { skipLocked: true });
    if (camps.length === 0) return [];
    const campIds = camps.map((c) => c.id);

    const staleBefore = new Date(Date.now() - SEND_CLAIM_STALE_MS);
    const cand = await tx
      .select({ id: marketingSends.id })
      .from(marketingSends)
      .where(
        and(
          inArray(marketingSends.campaignId, campIds),
          eq(marketingSends.isTest, false),
          or(
            eq(marketingSends.status, "pending"),
            and(eq(marketingSends.status, "sending"), sql`${marketingSends.claimedAt} < ${staleBefore.toISOString()}::timestamptz`)
          )
        )
      )
      .orderBy(asc(marketingSends.createdAt), asc(marketingSends.id))
      .limit(n)
      .for("update", { skipLocked: true });
    if (cand.length === 0) return [];
    const ids = cand.map((c) => c.id);

    const claimed = await tx
      .update(marketingSends)
      .set({ status: "sending", claimedAt: new Date(), attempts: sql`${marketingSends.attempts} + 1` })
      .where(inArray(marketingSends.id, ids))
      .returning({
        sendId: marketingSends.id,
        campaignId: marketingSends.campaignId,
        userId: marketingSends.userId,
        email: marketingSends.email,
        attempts: marketingSends.attempts,
      });

    await tx
      .update(marketingCampaigns)
      .set({ status: "sending" })
      .where(and(inArray(marketingCampaigns.id, [...new Set(claimed.map((c) => c.campaignId))]), eq(marketingCampaigns.status, "queued")));

    // Re-check consent right before sending.
    const eligible = await tx.execute<{ id: string }>(sql`
      select s.id from marketing_sends s
      join marketing_campaigns c on c.id = s.campaign_id
      where s.id in (${sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `)})
        and exists (
          select 1 from users u
          join email_preferences p on p.user_id = u.id
          where u.id = s.user_id
            and u.deleted_at is null and not u.email_bounced and u.email_verified
            and p.marketing_opt_in and p.unsubscribed_at is null
            and (c.target_area_id is null or p.all_areas or exists (
              select 1 from email_preference_areas a where a.user_id = u.id and a.service_area_id = c.target_area_id))
        )`);
    const okIds = new Set(eligible.rows.map((r) => r.id));
    const skipIds = ids.filter((i) => !okIds.has(i));
    if (skipIds.length) {
      await tx
        .update(marketingSends)
        .set({ status: "skipped", lastError: "recipient no longer eligible" })
        .where(inArray(marketingSends.id, skipIds));
    }
    if (okIds.size === 0) return [];

    const camp = await tx
      .select({ id: marketingCampaigns.id, subject: marketingCampaigns.subject, bodyText: marketingCampaigns.bodyText })
      .from(marketingCampaigns)
      .where(inArray(marketingCampaigns.id, [...new Set(claimed.map((c) => c.campaignId))]));
    const byId = new Map(camp.map((c) => [c.id, c]));
    return claimed
      .filter((c) => okIds.has(c.sendId))
      .map((c) => ({ ...c, subject: byId.get(c.campaignId)!.subject, bodyText: byId.get(c.campaignId)!.bodyText }));
  });
}

/**
 * Mints the raw unsubscribe token for a claimed send and stores only its hash. Call right
 * before building the email. A retry mints a fresh token (the previous one was never delivered
 * unless the provider call succeeded but was not recorded).
 */
export async function issueSendUnsubscribeToken(sendId: string): Promise<string> {
  assertUuid(sendId, "send");
  const { token, hash } = createUnsubscribeToken();
  const rows = await db
    .update(marketingSends)
    .set({ unsubscribeTokenHash: hash })
    .where(and(eq(marketingSends.id, sendId), eq(marketingSends.status, "sending")))
    .returning({ id: marketingSends.id });
  if (rows.length === 0) throw new DalError("NOT_FOUND", "That send is not in progress.");
  return token;
}

export async function markSendSent(sendId: string): Promise<void> {
  assertUuid(sendId, "send");
  await db
    .update(marketingSends)
    .set({ status: "sent", sentAt: new Date(), lastError: null })
    .where(and(eq(marketingSends.id, sendId), eq(marketingSends.status, "sending")));
}

/**
 * Records a failed attempt. Transient errors go back to "pending" for another try until
 * MAX_SEND_ATTEMPTS; `permanent` (or attempts exhausted) marks the send failed.
 */
export async function markSendFailed(
  sendId: string,
  error: string,
  opts: { permanent?: boolean } = {}
): Promise<"pending" | "failed"> {
  assertUuid(sendId, "send");
  const [row] = await db
    .update(marketingSends)
    .set({
      lastError: error.slice(0, 500),
      status: sql`case when ${opts.permanent ? 1 : 0} = 1 or ${marketingSends.attempts} >= ${MAX_SEND_ATTEMPTS} then 'failed' else 'pending' end::marketing_send_status`,
    })
    .where(and(eq(marketingSends.id, sendId), eq(marketingSends.status, "sending")))
    .returning({ status: marketingSends.status });
  return row?.status === "failed" ? "failed" : "pending";
}

/**
 * Completes every "sending" campaign with no pending/in-flight sends left: sets status sent,
 * sent_at and the final counts. Returns the finished campaigns.
 */
export async function finalizeFinishedCampaigns(): Promise<{ id: string; sentCount: number; failedCount: number }[]> {
  const res = await db.execute<{ id: string; sent_count: number; failed_count: number }>(sql`
    update marketing_campaigns c set
      status = 'sent',
      sent_at = now(),
      updated_at = now(),
      sent_count = (select count(*) from marketing_sends s where s.campaign_id = c.id and not s.is_test and s.status = 'sent'),
      failed_count = (select count(*) from marketing_sends s where s.campaign_id = c.id and not s.is_test and s.status = 'failed')
    where c.status = 'sending'
      and not exists (select 1 from marketing_sends s where s.campaign_id = c.id and not s.is_test and s.status in ('pending','sending'))
    returning c.id, c.sent_count, c.failed_count`);
  return res.rows.map((r) => ({ id: r.id, sentCount: Number(r.sent_count), failedCount: Number(r.failed_count) }));
}
