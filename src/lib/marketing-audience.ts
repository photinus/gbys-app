/**
 * Pure audience-matching rule for marketing campaigns (no DB; unit-tested).
 * The SQL in resolveAudience mirrors this rule; keep them in sync.
 */
export interface AreaPreference {
  /** true = the user wants every service area. */
  allAreas: boolean;
  /** Area ids the user chose when allAreas is false. */
  areaIds: readonly string[];
}

/**
 * `targetAreaId` null = org-wide campaign, which matches every (already opted-in) user.
 * Otherwise the user matches when they want all areas or picked the target area.
 */
export function matchesArea(pref: AreaPreference, targetAreaId: string | null): boolean {
  if (targetAreaId === null) return true;
  if (pref.allAreas) return true;
  return pref.areaIds.includes(targetAreaId);
}
