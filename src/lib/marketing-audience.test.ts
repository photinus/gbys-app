// Run: npx tsx --test src/lib/marketing-audience.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { matchesArea } from "./marketing-audience";

const GB = "11111111-1111-1111-1111-111111111111";
const BR = "22222222-2222-2222-2222-222222222222";

test("org-wide campaign matches everyone", () => {
  assert.equal(matchesArea({ allAreas: true, areaIds: [] }, null), true);
  assert.equal(matchesArea({ allAreas: false, areaIds: [] }, null), true);
  assert.equal(matchesArea({ allAreas: false, areaIds: [BR] }, null), true);
});

test("all-areas users match any target area", () => {
  assert.equal(matchesArea({ allAreas: true, areaIds: [] }, GB), true);
  assert.equal(matchesArea({ allAreas: true, areaIds: [BR] }, GB), true);
});

test("subset users match only their chosen areas", () => {
  assert.equal(matchesArea({ allAreas: false, areaIds: [GB] }, GB), true);
  assert.equal(matchesArea({ allAreas: false, areaIds: [BR] }, GB), false);
  assert.equal(matchesArea({ allAreas: false, areaIds: [GB, BR] }, BR), true);
  assert.equal(matchesArea({ allAreas: false, areaIds: [] }, GB), false);
});
