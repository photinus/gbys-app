import "server-only";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  programs,
  registrations,
  scholarshipRequests,
  seasons,
  volunteerRoleAssignments,
  volunteerRoles,
} from "@/db/schema";
import { partitionSeasons, summarizeTotals, type SeasonCounts } from "@/lib/staff-activity";
import { countBoardQueues, type BoardQueueCounts } from "./activity-counts";
import { type SessionContext } from "./context";
import { manageProgramIds } from "./permissions";

/**
 * "What is going on right now" for the people who run programs: the board (every program) and program
 * admins (their own programs only). Aggregate counts only, no names of athletes or families, so there is
 * no per-row audit (opening a roster is audited separately). Numbers use the same rules as the season
 * roster so every count matches what staff see after clicking through:
 *   registered = live (not cancelled) registrations, paid = paid + waived, owing = unpaid + pending,
 *   refundedLive = fully refunded but still live, requests = pending fee-help requests.
 * Coaches, team staff and volunteers manage nothing, so they get null (and no band).
 */

export interface StaffSeasonActivity extends SeasonCounts {
  seasonId: string;
  seasonName: string;
  programId: string;
  programSlug: string;
  programName: string;
  closesAt: Date | null;
  refundedLive: number;
  disputed: number;
}

export interface TaskItem {
  /** Link target path. */
  href: string;
  label: string;
  count: number;
}

export interface StaffActivity {
  scope: "board" | "program";
  programCount: number;
  open: StaffSeasonActivity[];
  opensSoon: { seasonId: string; seasonName: string; programName: string; programSlug: string; opensAt: Date }[];
  /** Summed over the open seasons. */
  totals: SeasonCounts;
  tasks: {
    requests: { total: number; items: TaskItem[] };
    unpaid: { total: number; items: TaskItem[] };
    refundedLive: { total: number; items: TaskItem[] };
    disputes: { total: number; items: TaskItem[] };
    roleSignups: { total: number; items: TaskItem[] };
  };
  /** Org-wide queues; board only. */
  board: BoardQueueCounts | null;
}

const rosterPath = (programSlug: string, seasonId: string, filter?: string) =>
  `/programs/${programSlug}/seasons/${seasonId}/registrations${filter ? `?filter=${filter}` : ""}`;

function group(items: TaskItem[]): { total: number; items: TaskItem[] } {
  const live = items.filter((i) => i.count > 0).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  return { total: live.reduce((n, i) => n + i.count, 0), items: live };
}

export async function getStaffActivity(ctx: SessionContext, now: Date = new Date()): Promise<StaffActivity | null> {
  const scope = manageProgramIds(ctx);
  if (scope !== "all" && scope.length === 0) return null;
  const inScope = scope === "all" ? undefined : inArray(programs.id, scope);

  // Every active season of an active program in scope. "Open" / "opens soon" are decided in JS (computeSeasonStatus).
  const [seasonRows, programRows] = await Promise.all([
    db
      .select({
        id: seasons.id,
        name: seasons.name,
        isActive: seasons.isActive,
        waiverVersionId: seasons.waiverVersionId,
        registrationOpensAt: seasons.registrationOpensAt,
        registrationClosesAt: seasons.registrationClosesAt,
        programId: programs.id,
        programSlug: programs.slug,
        programName: programs.name,
      })
      .from(seasons)
      .innerJoin(programs, eq(programs.id, seasons.programId))
      .where(and(eq(seasons.isActive, true), eq(programs.isActive, true), isNull(programs.deletedAt), inScope)),
    db
      .select({ id: programs.id, slug: programs.slug, name: programs.name })
      .from(programs)
      .where(and(eq(programs.isActive, true), isNull(programs.deletedAt), inScope)),
  ]);

  const seasonIds = seasonRows.map((s) => s.id);
  const programById = new Map(programRows.map((p) => [p.id, p]));

  const [regRows, requestRows, signupRows, board] = await Promise.all([
    seasonIds.length
      ? db
          .select({
            seasonId: registrations.seasonId,
            registered: sql<number>`count(*)::int`,
            paid: sql<number>`count(*) filter (where ${registrations.paymentStatus} in ('paid', 'waived_scholarship'))::int`,
            owing: sql<number>`count(*) filter (where ${registrations.paymentStatus} in ('unpaid', 'pending'))::int`,
            refundedLive: sql<number>`count(*) filter (where ${registrations.paymentStatus} = 'refunded')::int`,
            disputed: sql<number>`count(*) filter (where ${registrations.disputedAt} is not null)::int`,
          })
          .from(registrations)
          .where(and(inArray(registrations.seasonId, seasonIds), isNull(registrations.deletedAt)))
          .groupBy(registrations.seasonId)
      : Promise.resolve([]),
    seasonIds.length
      ? db
          .select({ seasonId: registrations.seasonId, n: sql<number>`count(*)::int` })
          .from(scholarshipRequests)
          .innerJoin(registrations, eq(registrations.id, scholarshipRequests.registrationId))
          .where(
            and(
              eq(scholarshipRequests.status, "pending"),
              isNull(registrations.deletedAt),
              inArray(registrations.seasonId, seasonIds),
            ),
          )
          .groupBy(registrations.seasonId)
      : Promise.resolve([]),
    // Pending volunteer role sign-ups waiting for a manager. Org-wide roles (no program) are the board's.
    db
      .select({ programId: volunteerRoles.programId, n: sql<number>`count(*)::int` })
      .from(volunteerRoleAssignments)
      .innerJoin(volunteerRoles, eq(volunteerRoles.id, volunteerRoleAssignments.roleId))
      .where(
        and(
          eq(volunteerRoleAssignments.status, "pending"),
          scope === "all" ? undefined : inArray(volunteerRoles.programId, scope),
        ),
      )
      .groupBy(volunteerRoles.programId),
    scope === "all" ? countBoardQueues(now) : Promise.resolve(null),
  ]);

  const regBySeason = new Map(regRows.map((r) => [r.seasonId, r]));
  const requestsBySeason = new Map(requestRows.map((r) => [r.seasonId, r.n]));

  const enriched = seasonRows.map((s) => {
    const r = regBySeason.get(s.id);
    return {
      ...s,
      counts: {
        registered: r?.registered ?? 0,
        paid: r?.paid ?? 0,
        owing: r?.owing ?? 0,
        requests: requestsBySeason.get(s.id) ?? 0,
        refundedLive: r?.refundedLive ?? 0,
        disputed: r?.disputed ?? 0,
      },
    };
  });

  const { open, opensSoon } = partitionSeasons(enriched, now);
  const toActivity = (s: (typeof enriched)[number]): StaffSeasonActivity => ({
    seasonId: s.id,
    seasonName: s.name,
    programId: s.programId,
    programSlug: s.programSlug,
    programName: s.programName,
    closesAt: s.registrationClosesAt,
    ...s.counts,
  });
  const openActivity = open.map(toActivity);

  // Attention counts cover EVERY active season: requests and refunds outlive the registration window.
  const seasonLabel = (s: (typeof enriched)[number]) => `${s.programName} · ${s.name}`;
  const disputesByProgram = new Map<string, { slug: string; name: string; count: number }>();
  for (const s of enriched) {
    if (!s.counts.disputed) continue;
    const cur = disputesByProgram.get(s.programId) ?? { slug: s.programSlug, name: s.programName, count: 0 };
    cur.count += s.counts.disputed;
    disputesByProgram.set(s.programId, cur);
  }
  const roleSignups = signupRows.map((r) => {
    const p = r.programId ? programById.get(r.programId) : null;
    return {
      href: r.programId ? (p ? `/programs/${p.slug}/roles` : "/admin/volunteer-roles") : "/admin/volunteer-roles",
      label: r.programId ? (p?.name ?? "Program") : "Organization-wide",
      count: r.n,
    };
  });

  return {
    scope: scope === "all" ? "board" : "program",
    programCount: programRows.length,
    open: openActivity,
    opensSoon: opensSoon.map((s) => ({
      seasonId: s.id,
      seasonName: s.name,
      programName: s.programName,
      programSlug: s.programSlug,
      opensAt: s.registrationOpensAt!,
    })),
    totals: summarizeTotals(openActivity),
    tasks: {
      requests: group(enriched.map((s) => ({ href: rosterPath(s.programSlug, s.id, "requests"), label: seasonLabel(s), count: s.counts.requests }))),
      unpaid: group(open.map((s) => ({ href: rosterPath(s.programSlug, s.id, "unpaid"), label: seasonLabel(s), count: s.counts.owing }))),
      refundedLive: group(enriched.map((s) => ({ href: rosterPath(s.programSlug, s.id), label: seasonLabel(s), count: s.counts.refundedLive }))),
      disputes: group([...disputesByProgram.values()].map((d) => ({ href: `/programs/${d.slug}/payments`, label: d.name, count: d.count }))),
      roleSignups: group(roleSignups),
    },
    board,
  };
}
