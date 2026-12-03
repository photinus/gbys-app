import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { athletes, programSites, programs, registrations, scholarshipRequests, seasons, users } from "@/db/schema";
import { sendHtmlEmail, sendScholarshipRequestEmail } from "@/lib/email";
import { formatCents } from "@/lib/format";
import {
  METHOD_LABELS,
  receiptNumberFor,
  renderRegistrationEmail,
  safeAccent,
  type EmailTheme,
  type RegistrationEmailData,
  type RegistrationEmailKind,
} from "@/lib/registration-email";
import { paymentRouteFor } from "@/lib/stripe";
import { programAdminEmails } from "./program-contacts";
import { getBranding } from "./settings";

/**
 * Family-facing registration emails (confirmation, payment receipt, refund notice),
 * themed per program. System actor: called after commit by the registration flow, the
 * Stripe webhook and the offline-payment DAL. Every function here NEVER throws; a mail
 * failure must not undo or fail a registration, a payment or a webhook.
 *
 * Theme = the program's home-page "Look" (accent color + logo) and contact details from
 * program_sites, falling back to the organization branding. Edit them on the program's
 * site editor; nothing extra to configure.
 */

type Sender = (args: { to: string; subject: string; html: string; text?: string; replyTo?: string }) => Promise<void>;
let sender: Sender = sendHtmlEmail;

/** Test seam: capture outgoing mail instead of sending. Pass null to restore. */
export function __setRegistrationEmailSenderForTests(fn: Sender | null): void {
  sender = fn ?? sendHtmlEmail;
}

const EMAIL_RE = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/;

function appBaseUrl(): string {
  return (process.env.BETTER_AUTH_URL ?? process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(/\/+$/, "");
}

interface Loaded {
  to: string;
  replyTo: string | null;
  theme: EmailTheme;
  data: RegistrationEmailData;
  paymentStatus: (typeof registrations.$inferSelect)["paymentStatus"];
  feeCents: number;
  onlinePaymentsReady: boolean;
}

async function load(registrationId: string): Promise<Loaded | null> {
  const [r] = await db
    .select({
      id: registrations.id,
      feeCents: registrations.feeCents,
      paymentStatus: registrations.paymentStatus,
      paymentMethod: registrations.paymentMethod,
      amountPaidCents: registrations.amountPaidCents,
      paidAt: registrations.paidAt,
      athleteFirst: athletes.firstName,
      athleteLast: athletes.lastName,
      seasonName: seasons.name,
      programId: programs.id,
      programName: programs.name,
      isIndependentPartner: programs.isIndependentPartner,
      stripeAccountId: programs.stripeAccountId,
      stripeOnboardingComplete: programs.stripeOnboardingComplete,
      recipientName: users.name,
      recipientEmail: users.email,
      recipientBounced: users.emailBounced,
      recipientDeletedAt: users.deletedAt,
      accentColor: programSites.accentColor,
      logoUpdatedAt: programSites.logoUpdatedAt,
      siteContactEmail: programSites.contactEmail,
      siteContactPhone: programSites.contactPhone,
    })
    .from(registrations)
    .innerJoin(users, eq(users.id, registrations.registeredByUserId))
    .innerJoin(athletes, eq(athletes.id, registrations.athleteId))
    .innerJoin(seasons, eq(seasons.id, registrations.seasonId))
    .innerJoin(programs, eq(programs.id, seasons.programId))
    .leftJoin(programSites, eq(programSites.programId, programs.id))
    .where(eq(registrations.id, registrationId))
    .limit(1);
  if (!r) return null;
  if (r.recipientDeletedAt || r.recipientBounced) {
    console.log("[registration-email] skipped: recipient is deleted or has bounced", { registrationId });
    return null;
  }

  const base = appBaseUrl();
  const branding = await getBranding();
  const logoUrl = r.logoUpdatedAt
    ? `${base}/brand/program/${r.programId}/logo?v=${r.logoUpdatedAt.getTime()}`
    : branding.logoUrl
      ? `${base}${branding.logoUrl}`
      : null;
  const contactEmail = [r.siteContactEmail, branding.supportEmail].find((x) => !!x && EMAIL_RE.test(x)) ?? null;

  return {
    to: r.recipientEmail,
    replyTo: contactEmail,
    paymentStatus: r.paymentStatus,
    feeCents: r.feeCents,
    onlinePaymentsReady: paymentRouteFor(r).ready,
    theme: {
      programName: r.programName,
      orgName: branding.orgName,
      orgDesignation: branding.legalDesignation || null,
      accentColor: safeAccent(r.accentColor),
      logoUrl,
      contactEmail,
      contactPhone: r.siteContactPhone || null,
    },
    data: {
      recipientName: r.recipientName,
      athleteName: `${r.athleteFirst} ${r.athleteLast}`.trim(),
      programName: r.programName,
      seasonName: r.seasonName,
      receiptNumber: receiptNumberFor(r.id),
      feeCents: r.feeCents,
      amountPaidCents: r.amountPaidCents,
      paidAt: r.paidAt,
      methodLabel: r.paymentMethod ? (METHOD_LABELS[r.paymentMethod] ?? null) : null,
      registrationsUrl: `${base}/registrations`,
    },
  };
}

async function deliver(registrationId: string, loaded: Loaded, kind: RegistrationEmailKind): Promise<void> {
  const { subject, html, text } = renderRegistrationEmail(kind, loaded.data, loaded.theme);
  await sender({ to: loaded.to, subject, html, text, ...(loaded.replyTo ? { replyTo: loaded.replyTo } : {}) });
  console.log("[registration-email] sent", { registrationId, kind });
}

async function safely(registrationId: string, what: string, fn: () => Promise<void>): Promise<void> {
  try {
    await fn();
  } catch (err) {
    console.error("[registration-email] failed", { registrationId, what, message: (err as Error).message });
  }
}

/** Right after a registration is submitted: confirmation (free) or "payment due" (online or offline). */
export async function notifyRegistrationSubmitted(registrationId: string): Promise<void> {
  await safely(registrationId, "submitted", async () => {
    const l = await load(registrationId);
    if (!l) return;
    let kind: RegistrationEmailKind;
    if (l.paymentStatus === "waived_scholarship") kind = "fee_waived";
    else if (l.paymentStatus === "paid" && l.feeCents === 0) kind = "registered_free";
    else if (l.paymentStatus === "unpaid") kind = l.onlinePaymentsReady ? "registered_pay_online" : "registered_pay_offline";
    else return;
    await deliver(registrationId, l, kind);
  });
}

/** After money is recorded (card via webhook, or cash/check/scholarship by staff): the receipt. */
export async function notifyPaymentReceived(registrationId: string): Promise<void> {
  await safely(registrationId, "payment", async () => {
    const l = await load(registrationId);
    if (!l) return;
    if (l.paymentStatus === "waived_scholarship") await deliver(registrationId, l, "fee_waived");
    else if (l.paymentStatus === "paid" && (l.data.amountPaidCents ?? 0) > 0) await deliver(registrationId, l, "payment_receipt");
  });
}

/** After Stripe reports a new refund. `amountCents` is only the newly refunded amount. */
export async function notifyRefund(
  registrationId: string,
  refund: { amountCents: number; totalRefundedCents: number; fully: boolean }
): Promise<void> {
  await safely(registrationId, "refund", async () => {
    const l = await load(registrationId);
    if (!l || refund.amountCents <= 0) return;
    l.data.refund = refund;
    l.data.methodLabel = "Original payment method";
    await deliver(registrationId, l, "refund");
  });
}

/** The family asked for fee help: tell the program's admins (board if none). Never throws. */
export async function notifyScholarshipRequested(requestId: string): Promise<void> {
  try {
    const [r] = await db
      .select({
        registrationId: scholarshipRequests.registrationId,
        programId: scholarshipRequests.programId,
        feeCents: registrations.feeCents,
        athleteFirst: athletes.firstName,
        athleteLast: athletes.lastName,
        seasonId: seasons.id,
        seasonName: seasons.name,
        programName: programs.name,
        programSlug: programs.slug,
      })
      .from(scholarshipRequests)
      .innerJoin(registrations, eq(registrations.id, scholarshipRequests.registrationId))
      .innerJoin(athletes, eq(athletes.id, registrations.athleteId))
      .innerJoin(seasons, eq(seasons.id, registrations.seasonId))
      .innerJoin(programs, eq(programs.id, seasons.programId))
      .where(eq(scholarshipRequests.id, requestId))
      .limit(1);
    if (!r) return;
    const to = await programAdminEmails(db, r.programId);
    await sendScholarshipRequestEmail({
      to,
      programName: r.programName,
      athleteName: `${r.athleteFirst} ${r.athleteLast}`.trim(),
      seasonName: r.seasonName,
      feeText: formatCents(r.feeCents),
      rosterUrl: `${appBaseUrl()}/programs/${r.programSlug}/seasons/${r.seasonId}/registrations?filter=requests`,
    });
    console.log("[registration-email] sent", { registrationId: r.registrationId, kind: "scholarship_requested" });
  } catch (err) {
    console.error("[registration-email] failed", { requestId, what: "scholarship_requested", message: (err as Error).message });
  }
}

/** A request was declined: neutral note to the family that the fee is still due. Never throws. */
export async function notifyFeeHelpDeclined(registrationId: string): Promise<void> {
  await safely(registrationId, "fee_help_declined", async () => {
    const l = await load(registrationId);
    if (!l) return;
    await deliver(registrationId, l, "fee_help_declined");
  });
}
