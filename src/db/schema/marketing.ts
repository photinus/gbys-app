import { sql } from "drizzle-orm";
import {
  pgTable,
  pgEnum,
  text,
  timestamp,
  boolean,
  integer,
  uuid,
  index,
  uniqueIndex,
  primaryKey,
} from "drizzle-orm/pg-core";
import { users } from "./auth";

/**
 * Marketing email + service-area preferences.
 * - Opt-in is explicit and stored per user (`email_preferences`); no row = not opted in.
 * - Campaign sends are a per-recipient snapshot (`marketing_sends`) so the audience is fixed at
 *   queue time and every email carries its own unsubscribe token (only the sha256 hash is stored).
 */

/** A geographic service area (e.g. Gold Beach, Brookings). Rows are deactivated, never deleted. */
export const serviceAreas = pgTable("service_areas", {
  id: uuid("id").defaultRandom().primaryKey(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const CONSENT_SOURCES = ["registration", "profile", "preferences_page"] as const;
export type ConsentSource = (typeof CONSENT_SOURCES)[number];

export const UNSUBSCRIBE_SOURCES = ["link", "one_click", "profile", "admin", "complaint"] as const;
export type UnsubscribeSource = (typeof UNSUBSCRIBE_SOURCES)[number];

export const emailPreferences = pgTable("email_preferences", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  marketingOptIn: boolean("marketing_opt_in").notNull().default(false),
  consentedAt: timestamp("consented_at", { withTimezone: true }),
  consentSource: text("consent_source").$type<ConsentSource>(),
  consentIp: text("consent_ip"),
  consentUserAgent: text("consent_user_agent"),
  unsubscribedAt: timestamp("unsubscribed_at", { withTimezone: true }),
  unsubscribeSource: text("unsubscribe_source").$type<UnsubscribeSource>(),
  // true = every service area; false = only the areas in email_preference_areas.
  allAreas: boolean("all_areas").notNull().default(true),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const emailPreferenceAreas = pgTable(
  "email_preference_areas",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    serviceAreaId: uuid("service_area_id")
      .notNull()
      .references(() => serviceAreas.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.userId, t.serviceAreaId] })]
);

export const marketingCampaignStatusEnum = pgEnum("marketing_campaign_status", [
  "draft",
  "queued",
  "sending",
  "sent",
  "cancelled",
]);

export const marketingCampaigns = pgTable("marketing_campaigns", {
  id: uuid("id").defaultRandom().primaryKey(),
  subject: text("subject").notNull(),
  bodyText: text("body_text").notNull(),
  // Null = org-wide (every opted-in user).
  targetAreaId: uuid("target_area_id").references(() => serviceAreas.id),
  status: marketingCampaignStatusEnum("status").notNull().default("draft"),
  createdByUserId: text("created_by_user_id").references(() => users.id),
  queuedByUserId: text("queued_by_user_id").references(() => users.id),
  queuedAt: timestamp("queued_at", { withTimezone: true }),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  recipientCount: integer("recipient_count").notNull().default(0),
  sentCount: integer("sent_count").notNull().default(0),
  failedCount: integer("failed_count").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const marketingSendStatusEnum = pgEnum("marketing_send_status", [
  "pending",
  "sending",
  "sent",
  "failed",
  "skipped",
]);

export const marketingSends = pgTable(
  "marketing_sends",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => marketingCampaigns.id, { onDelete: "cascade" }),
    userId: text("user_id").references(() => users.id, { onDelete: "set null" }),
    email: text("email").notNull(), // lowercased snapshot
    isTest: boolean("is_test").notNull().default(false),
    status: marketingSendStatusEnum("status").notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
    claimedAt: timestamp("claimed_at", { withTimezone: true }),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    // sha256 hex of the raw per-email unsubscribe token (the raw token is never stored).
    unsubscribeTokenHash: text("unsubscribe_token_hash").unique(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("marketing_sends_campaign_status_idx").on(t.campaignId, t.status),
    uniqueIndex("marketing_sends_campaign_email_uq")
      .on(t.campaignId, t.email)
      .where(sql`not ${t.isTest}`),
  ]
);
