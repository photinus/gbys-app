import { escapeHtml } from "@/lib/email";
import { formatCents, formatDate, formatDateTime } from "@/lib/format";

/**
 * Registration / payment emails, themed per program. Pure rendering: callers load the data and
 * the theme (see dal/registration-notifications.ts). EVERY interpolated value is escaped, the
 * accent color is re-validated here before it reaches a style attribute, and all CSS is inline
 * (email clients). Money and dates are formatted in America/Los_Angeles by lib/format.
 */

const e = escapeHtml;

export const DEFAULT_ACCENT = "#0f172a";
const ACCENT_RE = /^#[0-9a-f]{6}$/i;

export interface EmailTheme {
  programName: string;
  orgName: string;
  /** e.g. "501(c)(3) nonprofit"; shown in the footer when present. */
  orgDesignation: string | null;
  /** #rrggbb. Anything else falls back to DEFAULT_ACCENT. */
  accentColor: string;
  /** Absolute https URL (email clients cannot load relative paths); null shows the program name instead. */
  logoUrl: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
}

export type RegistrationEmailKind =
  | "registered_free" // registered, nothing to pay
  | "registered_pay_online" // registered, card payment due
  | "registered_pay_offline" // registered, pay the program by cash/check
  | "payment_receipt" // money received (card, cash or check)
  | "fee_waived" // scholarship recorded
  | "fee_help_declined" // a fee-help request was reviewed; the fee is still due
  | "refund"; // a refund was issued

export interface RegistrationEmailData {
  recipientName: string;
  athleteName: string;
  programName: string;
  seasonName: string;
  /** Short, human-friendly reference printed on the receipt. */
  receiptNumber: string;
  feeCents: number;
  amountPaidCents: number | null;
  paidAt: Date | null;
  /** "Credit or debit card", "Cash", ... */
  methodLabel: string | null;
  /** Link to the family's registrations page. */
  registrationsUrl: string;
  /** Only for kind "refund". */
  refund?: { amountCents: number; totalRefundedCents: number; fully: boolean };
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

export function receiptNumberFor(registrationId: string): string {
  return `REG-${registrationId.replace(/-/g, "").slice(0, 8).toUpperCase()}`;
}

export const METHOD_LABELS: Record<string, string> = {
  stripe: "Credit or debit card",
  cash: "Cash",
  check: "Check",
  scholarship: "Scholarship (fee waived)",
};

// ---------------------------------------------------------------------------
// Color helpers
// ---------------------------------------------------------------------------
export function safeAccent(color: string | null | undefined): string {
  return color && ACCENT_RE.test(color) ? color.toLowerCase() : DEFAULT_ACCENT;
}

/** Black or white, whichever is more readable on `hex` (WCAG relative luminance). */
export function readableTextOn(hex: string): "#ffffff" | "#111111" {
  const h = safeAccent(hex).slice(1);
  const lin = [0, 2, 4].map((i) => {
    const c = parseInt(h.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
  return luminance > 0.4 ? "#111111" : "#ffffff";
}

/** Header-safe single line (no control characters), capped. */
function oneLine(s: string, max: number): string {
  return s.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

// ---------------------------------------------------------------------------
// Copy per kind
// ---------------------------------------------------------------------------
interface Copy {
  subject: string;
  heading: string;
  intro: string[];
  button: { label: string } | null;
  note: string | null;
}

function copyFor(kind: RegistrationEmailKind, d: RegistrationEmailData): Copy {
  const who = oneLine(d.athleteName, 80);
  const program = oneLine(d.programName, 80);
  const fee = d.feeCents > 0 ? formatCents(d.feeCents) : "";
  switch (kind) {
    case "registered_free":
      return {
        subject: `Registration confirmed: ${who} - ${program}`,
        heading: "You're registered!",
        intro: [`${d.athleteName} is registered for ${d.programName} (${d.seasonName}). There is no fee for this program.`],
        button: { label: "View registration" },
        note: "Keep this email for your records.",
      };
    case "registered_pay_online":
      return {
        subject: `Registration received, payment due: ${who} - ${program}`,
        heading: "Registration received",
        intro: [
          `We saved ${d.athleteName}'s registration for ${d.programName} (${d.seasonName}).`,
          `Your registration is not complete until the ${fee} fee is paid. You can pay online by card at any time from your registrations page.`,
        ],
        button: { label: "Complete payment" },
        note: "If you already paid, you can ignore this email; a receipt will follow once the payment is confirmed.",
      };
    case "registered_pay_offline":
      return {
        subject: `Registration received, payment due: ${who} - ${program}`,
        heading: "Registration received",
        intro: [
          `We saved ${d.athleteName}'s registration for ${d.programName} (${d.seasonName}).`,
          `The ${fee} fee is paid directly to the program by cash or check. A coordinator will record your payment and you will get a receipt by email.`,
        ],
        button: { label: "View registration" },
        note: null,
      };
    case "payment_receipt":
      return {
        subject: `Receipt: ${who} - ${program}${d.amountPaidCents ? ` (${formatCents(d.amountPaidCents)})` : ""}`,
        heading: "Payment received",
        intro: [
          `Thank you! We received your payment for ${d.athleteName}'s registration in ${d.programName} (${d.seasonName}). ${d.athleteName} is all set.`,
        ],
        button: { label: "View registration" },
        note: "This is your receipt. Keep it for your records.",
      };
    case "fee_waived":
      return {
        subject: `Registration confirmed: ${who} - ${program} (fee waived)`,
        heading: "You're registered!",
        intro: [`${d.athleteName} is registered for ${d.programName} (${d.seasonName}). Your registration fee has been waived.`],
        button: { label: "View registration" },
        note: "Keep this email for your records.",
      };
    case "fee_help_declined":
      return {
        subject: `Update on your fee request: ${who} - ${program}`,
        heading: "Your request was reviewed",
        intro: [
          `We reviewed your request about the registration fee for ${d.athleteName} in ${d.programName} (${d.seasonName}). The ${fee || "registration"} fee is still due.`,
          "If your situation changes or you have questions, please contact the program.",
        ],
        button: { label: "View registration" },
        note: null,
      };
    case "refund": {
      const r = d.refund;
      const amt = r ? formatCents(r.amountCents) : "";
      return {
        subject: `Refund issued: ${who} - ${program}${amt ? ` (${amt})` : ""}`,
        heading: "Refund issued",
        intro: [
          r?.fully
            ? `We refunded your registration payment for ${d.athleteName} in ${d.programName} (${d.seasonName}).`
            : `We issued a partial refund on ${d.athleteName}'s registration in ${d.programName} (${d.seasonName}).`,
          "Refunds usually appear on your card statement within 5 to 10 business days, depending on your bank.",
        ],
        button: { label: "View registration" },
        note: null,
      };
    }
  }
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------
interface Row {
  label: string;
  value: string;
  strong?: boolean;
}

function detailRows(kind: RegistrationEmailKind, d: RegistrationEmailData): Row[] {
  const rows: Row[] = [
    { label: "Athlete", value: d.athleteName },
    { label: "Program", value: d.programName },
    { label: "Season", value: d.seasonName },
    { label: "Reference", value: d.receiptNumber },
  ];
  if (kind === "payment_receipt") {
    rows.push({ label: "Amount paid", value: formatCents(d.amountPaidCents ?? d.feeCents), strong: true });
    if (d.paidAt) rows.push({ label: "Date", value: formatDateTime(d.paidAt) });
    if (d.methodLabel) rows.push({ label: "Payment method", value: d.methodLabel });
  } else if (kind === "fee_waived") {
    rows.push({ label: "Registration fee", value: `${formatCents(d.feeCents)} (waived)` });
    rows.push({ label: "Amount due", value: formatCents(0), strong: true });
    if (d.paidAt) rows.push({ label: "Date", value: formatDate(d.paidAt) });
  } else if (kind === "refund" && d.refund) {
    rows.push({ label: "Refunded now", value: formatCents(d.refund.amountCents), strong: true });
    if (d.refund.totalRefundedCents !== d.refund.amountCents) {
      rows.push({ label: "Total refunded", value: formatCents(d.refund.totalRefundedCents) });
    }
    if (d.amountPaidCents != null) rows.push({ label: "Original payment", value: formatCents(d.amountPaidCents) });
    if (d.methodLabel) rows.push({ label: "Refunded to", value: d.methodLabel });
  } else {
    rows.push({
      label: kind === "registered_free" ? "Registration fee" : "Amount due",
      value: d.feeCents > 0 ? formatCents(d.feeCents) : "Free",
      strong: true,
    });
  }
  return rows;
}

export function renderRegistrationEmail(
  kind: RegistrationEmailKind,
  d: RegistrationEmailData,
  theme: EmailTheme
): RenderedEmail {
  const accent = safeAccent(theme.accentColor);
  const onAccent = readableTextOn(accent);
  const copy = copyFor(kind, d);
  const rows = detailRows(kind, d);

  const header = theme.logoUrl
    ? `<img src="${e(theme.logoUrl)}" alt="${e(theme.programName)}" height="48" style="display:block;height:48px;max-width:240px;border:0;">`
    : `<span style="font-size:20px;font-weight:700;color:${accent};">${e(theme.programName)}</span>`;

  const detail = rows
    .map(
      (r) =>
        `<tr><td style="padding:7px 0;border-bottom:1px solid #e7e5e4;font-size:14px;color:#57534e;width:42%;vertical-align:top;">${e(r.label)}</td><td style="padding:7px 0;border-bottom:1px solid #e7e5e4;font-size:14px;color:#1c1917;${r.strong ? "font-weight:700;" : ""}vertical-align:top;">${e(r.value)}</td></tr>`
    )
    .join("");

  const button = copy.button
    ? `<p style="margin:24px 0 8px;"><a href="${e(d.registrationsUrl)}" style="display:inline-block;background:${accent};color:${onAccent};padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:700;font-size:14px;">${e(copy.button.label)}</a></p>`
    : "";

  const contact = [
    theme.contactEmail ? `<a href="mailto:${e(theme.contactEmail)}" style="color:${accent};">${e(theme.contactEmail)}</a>` : "",
    theme.contactPhone ? e(theme.contactPhone) : "",
  ].filter(Boolean);
  const contactLine = contact.length
    ? `<p style="margin:0 0 10px;font-size:13px;color:#44403c;">Questions? Contact ${e(theme.programName)}: ${contact.join(" &middot; ")}</p>`
    : "";

  const orgLine = `${e(theme.orgName)}${theme.orgDesignation ? ` &middot; ${e(theme.orgDesignation)}` : ""}`;

  const html = `<div style="background:#f5f5f4;padding:24px 12px;font-family:Arial,Helvetica,sans-serif;color:#1c1917;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${e(copy.heading)} - ${e(oneLine(d.athleteName, 80))}, ${e(oneLine(d.programName, 80))}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e7e5e4;">
<tr><td style="height:6px;line-height:6px;font-size:0;background:${accent};">&nbsp;</td></tr>
<tr><td style="padding:22px 28px 0;">${header}</td></tr>
<tr><td style="padding:18px 28px 8px;">
<h1 style="margin:0 0 14px;font-size:22px;line-height:1.25;color:#1c1917;">${e(copy.heading)}</h1>
<p style="margin:0 0 12px;font-size:14px;line-height:1.55;">Hi ${e(d.recipientName)},</p>
${copy.intro.map((p) => `<p style="margin:0 0 12px;font-size:14px;line-height:1.55;">${e(p)}</p>`).join("")}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:16px 0 4px;border-top:2px solid ${accent};">${detail}</table>
${button}
${copy.note ? `<p style="margin:12px 0 0;font-size:12px;color:#78716c;">${e(copy.note)}</p>` : ""}
</td></tr>
<tr><td style="padding:20px 28px 24px;">
${contactLine}<p style="margin:0;font-size:12px;color:#78716c;">${orgLine}</p>
</td></tr>
</table>
</div>`;

  const text = [
    copy.heading,
    "",
    `Hi ${d.recipientName},`,
    "",
    ...copy.intro.flatMap((p) => [p, ""]),
    ...rows.map((r) => `${r.label}: ${r.value}`),
    "",
    `${copy.button?.label ?? "View registration"}: ${d.registrationsUrl}`,
    ...(copy.note ? ["", copy.note] : []),
    "",
    ...(theme.contactEmail || theme.contactPhone
      ? [`Questions? Contact ${theme.programName}: ${[theme.contactEmail, theme.contactPhone].filter(Boolean).join(" | ")}`]
      : []),
    `${theme.orgName}${theme.orgDesignation ? ` - ${theme.orgDesignation}` : ""}`,
  ].join("\n");

  return { subject: copy.subject, html, text };
}
