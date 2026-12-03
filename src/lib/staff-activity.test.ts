// Run: npx tsx --test src/lib/staff-activity.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { limitChips, manageProgramIdsFor, partitionSeasons, summarizeTotals } from "./staff-activity";

const now = new Date("2026-12-03T20:00:00Z");
const day = 86_400_000;
const at = (days: number) => new Date(now.getTime() + days * day);
const season = (over: Partial<Parameters<typeof partitionSeasons>[0][number]> & { name: string }) => ({
  isActive: true,
  waiverVersionId: "w1",
  registrationOpensAt: at(-10),
  registrationClosesAt: at(10),
  programName: "Wrestling",
  ...over,
});

test("the board manages every program; program admins only theirs; coaches nothing", () => {
  assert.equal(manageProgramIdsFor("super_admin", []), "all");
  assert.equal(manageProgramIdsFor("board_member", [{ programId: "a", role: "head_coach" }]), "all");
  assert.deepEqual(
    manageProgramIdsFor("member", [
      { programId: "a", role: "program_admin" },
      { programId: "a", role: "program_admin" },
      { programId: "b", role: "head_coach" },
      { programId: "c", role: "assistant_coach" },
      { programId: "d", role: "program_admin" },
    ]),
    ["a", "d"]
  );
  assert.deepEqual(manageProgramIdsFor("member", [{ programId: "b", role: "head_coach" }, { programId: "c", role: "volunteer" }]), []);
  assert.deepEqual(manageProgramIdsFor("member", []), []);
});

test("open seasons are sorted by closing date, no close date last", () => {
  const rows = [
    season({ name: "No close", registrationClosesAt: null }),
    season({ name: "Later", registrationClosesAt: at(20) }),
    season({ name: "Soon", registrationClosesAt: at(2) }),
  ];
  assert.deepEqual(partitionSeasons(rows, now).open.map((s) => s.name), ["Soon", "Later", "No close"]);
});

test("only genuinely open seasons count as open", () => {
  const rows = [
    season({ name: "inactive", isActive: false }),
    season({ name: "no waiver", waiverVersionId: null }),
    season({ name: "closed", registrationClosesAt: at(-1) }),
    season({ name: "opens at close boundary", registrationClosesAt: new Date(now) }),
    season({ name: "open" }),
  ];
  assert.deepEqual(partitionSeasons(rows, now).open.map((s) => s.name), ["open"]);
});

test("'opens soon' means scheduled within 14 days, soonest first", () => {
  const rows = [
    season({ name: "in 3 days", registrationOpensAt: at(3), registrationClosesAt: at(30) }),
    season({ name: "in 14 days", registrationOpensAt: at(14), registrationClosesAt: at(40) }),
    season({ name: "in 15 days", registrationOpensAt: at(15), registrationClosesAt: at(40) }),
    season({ name: "in 1 day", registrationOpensAt: at(1), registrationClosesAt: at(30) }),
    season({ name: "draft", registrationOpensAt: null }),
  ];
  const { open, opensSoon } = partitionSeasons(rows, now);
  assert.equal(open.length, 0);
  assert.deepEqual(opensSoon.map((s) => s.name), ["in 1 day", "in 3 days", "in 14 days"]);
  assert.deepEqual(partitionSeasons(rows, now, 30).opensSoon.map((s) => s.name), ["in 1 day", "in 3 days", "in 14 days", "in 15 days"]);
});

test("totals sum the open seasons and are zero for none", () => {
  assert.deepEqual(summarizeTotals([]), { registered: 0, paid: 0, owing: 0, requests: 0 });
  assert.deepEqual(
    summarizeTotals([
      { registered: 10, paid: 6, owing: 4, requests: 1 },
      { registered: 5, paid: 5, owing: 0, requests: 2 },
    ]),
    { registered: 15, paid: 11, owing: 4, requests: 3 }
  );
});

test("chips are capped and report how many were hidden", () => {
  assert.deepEqual(limitChips([1, 2, 3]), { shown: [1, 2, 3], more: 0 });
  assert.deepEqual(limitChips([1, 2, 3, 4, 5, 6]), { shown: [1, 2, 3, 4], more: 2 });
  assert.deepEqual(limitChips([], 4), { shown: [], more: 0 });
});
