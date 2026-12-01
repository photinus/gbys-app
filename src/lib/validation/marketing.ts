import { z } from "zod";

// Client-safe: no server-only imports (used by forms, actions and the DAL).

const uuid = z.string().uuid("Invalid identifier.");

export const SUBJECT_MAX = 150;
export const BODY_MAX = 20000;
export const MAX_TEST_SENDS_PER_HOUR = 5;

/** Marketing-email preference form: opt in/out plus which service areas. */
export const emailPreferenceInputSchema = z
  .object({
    marketingOptIn: z.boolean(),
    allAreas: z.boolean(),
    areaIds: z
      .array(uuid)
      .max(100, "Too many areas.")
      .default([])
      .transform((ids) => [...new Set(ids)]),
  })
  .superRefine((v, ctx) => {
    if (v.marketingOptIn && !v.allAreas && v.areaIds.length === 0) {
      ctx.addIssue({ code: "custom", path: ["areaIds"], message: "Choose at least one area, or choose all areas." });
    }
  });
export type EmailPreferenceInput = z.input<typeof emailPreferenceInputSchema>;
export type EmailPreferenceData = z.output<typeof emailPreferenceInputSchema>;

/** Token-based (signed-out) preference change: unsubscribe from everything, or change areas. */
export const tokenPreferenceInputSchema = z.union([
  z.object({ unsubscribeAll: z.literal(true) }),
  z
    .object({
      unsubscribeAll: z.literal(false).optional(),
      allAreas: z.boolean(),
      areaIds: z
        .array(uuid)
        .max(100, "Too many areas.")
        .default([])
        .transform((ids) => [...new Set(ids)]),
    })
    .superRefine((v, ctx) => {
      if (!v.allAreas && v.areaIds.length === 0) {
        ctx.addIssue({ code: "custom", path: ["areaIds"], message: "Choose at least one area, or choose all areas." });
      }
    }),
]);
export type TokenPreferenceInput = z.input<typeof tokenPreferenceInputSchema>;

export const campaignInputSchema = z.object({
  subject: z
    .string()
    .trim()
    .min(1, "Subject is required.")
    .max(SUBJECT_MAX, `Subject is too long (max ${SUBJECT_MAX} characters).`)
    .refine((v) => !/[\r\n]/.test(v), "Subject must be a single line."),
  bodyText: z
    .string()
    .trim()
    .min(1, "Message is required.")
    .max(BODY_MAX, `Message is too long (max ${BODY_MAX} characters).`),
  targetAreaId: z
    .string()
    .nullish()
    .transform((v) => (v == null || v.trim() === "" ? null : v.trim()))
    .pipe(z.union([z.null(), uuid])),
});
export type CampaignInput = z.input<typeof campaignInputSchema>;
export type CampaignData = z.output<typeof campaignInputSchema>;

export const AREA_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const areaName = z.string().trim().min(1, "Name is required.").max(80, "Name is too long (max 80 characters).");

export const serviceAreaInputSchema = z.object({
  slug: z
    .string()
    .trim()
    .min(2, "Slug must be at least 2 characters.")
    .max(60, "Slug is too long (max 60 characters).")
    .regex(AREA_SLUG_PATTERN, "Slug must be lowercase letters, numbers and single hyphens (e.g. gold-beach)."),
  name: areaName,
  sortOrder: z.number().int().min(0).max(1000).default(0),
});
export type ServiceAreaInput = z.input<typeof serviceAreaInputSchema>;

/** Slug is immutable after creation. */
export const serviceAreaUpdateSchema = z.object({
  name: areaName,
  sortOrder: z.number().int().min(0).max(1000).default(0),
  isActive: z.boolean(),
});
export type ServiceAreaUpdateInput = z.input<typeof serviceAreaUpdateSchema>;

export const mailingAddressSchema = z
  .string()
  .trim()
  .max(500, "Mailing address is too long (max 500 characters).")
  .transform((v) => (v === "" ? null : v));

export const marketingIdSchema = uuid;
