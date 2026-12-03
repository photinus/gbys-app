/**
 * Pure rules for the staff activity band on the dashboard (no I/O, unit-tested).
 * The DAL (src/lib/dal/staff-activity.ts) feeds these with rows; the UI renders the result.
 */
import { computeSeasonStatus } from "@/lib/validation/seasons";

const DAY_MS = 86_400_000;
export const OPENS_SOON_DAYS = 14;

/** Programs a user may MANAGE (registrations, payments, scholarship requests): board = all, else program_admin grants. */
export function manageProgramIdsFor(
  orgRole: string,
  grants: readonly { programId: string; role: string }[]
): "all" | string[] {
  if (orgRole === "super_admin" || orgRole === "board_member") return "all";
  return [...new Set(grants.filter((g) => g.role === "program_admin").map((g) => g.programId))];
}

export interface SeasonLike {
  isActive: boolean;
  waiverVersionId: string | null;
  registrationOpensAt: Date | null;
  registrationClosesAt: Date | null;
  programName: string;
  name: string;
}

/** Closing soonest first; seasons with no close date last; then program and season name. */
function byClosing<T extends SeasonLike>(a: T, b: T): number {
  const ac = a.registrationClosesAt?.getTime() ?? Number.POSITIVE_INFINITY;
  const bc = b.registrationClosesAt?.getTime() ?? Number.POSITIVE_INFINITY;
  return ac - bc || a.programName.localeCompare(b.programName) || a.name.localeCompare(b.name);
}

/** Splits seasons into those open now and those opening within `soonDays`. Everything else is ignored. */
export function partitionSeasons<T extends SeasonLike>(
  rows: readonly T[],
  now: Date,
  soonDays: number = OPENS_SOON_DAYS
): { open: T[]; opensSoon: T[] } {
  const horizon = now.getTime() + soonDays * DAY_MS;
  const open: T[] = [];
  const opensSoon: T[] = [];
  for (const r of rows) {
    const status = computeSeasonStatus(r, now);
    if (status === "open") open.push(r);
    else if (status === "scheduled" && r.registrationOpensAt && r.registrationOpensAt.getTime() <= horizon) opensSoon.push(r);
  }
  open.sort(byClosing);
  opensSoon.sort((a, b) => (a.registrationOpensAt!.getTime() - b.registrationOpensAt!.getTime()) || a.programName.localeCompare(b.programName));
  return { open, opensSoon };
}

export interface SeasonCounts {
  registered: number;
  paid: number;
  owing: number;
  requests: number;
}

export function summarizeTotals(rows: readonly SeasonCounts[]): SeasonCounts {
  return rows.reduce(
    (t, r) => ({
      registered: t.registered + r.registered,
      paid: t.paid + r.paid,
      owing: t.owing + r.owing,
      requests: t.requests + r.requests,
    }),
    { registered: 0, paid: 0, owing: 0, requests: 0 }
  );
}

/** The most chips to show on one attention row before collapsing the rest into "+N". */
export const MAX_CHIPS = 4;
export function limitChips<T>(items: readonly T[], max: number = MAX_CHIPS): { shown: T[]; more: number } {
  return { shown: items.slice(0, max), more: Math.max(0, items.length - max) };
}
