import { Nuntly } from "@nuntly/sdk";
import { formatDate, formatDateTime } from "@/lib/format";
import { linkifyLine } from "@/lib/site-text";

let client: Nuntly | null = null;

function getClient(): Nuntly | null {
  if (!process.env.NUNTLY_API_KEY) return null;
  client ??= new Nuntly({ apiKey: process.env.NUNTLY_API_KEY });
  return client;
}

function fromAddress() {
  return (
    process.env.NUNTLY_FROM_EMAIL ?? "Gold Beach Youth Sports <noreply@goldbeachyouthsports.org>"
  );
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

async function sendEmail({
  to,
  subject,
  html,
  text,
  replyTo,
}: {
  to: string;
  subject: string;
  html: string;
  text?: string;
  replyTo?: string;
}) {
  const nuntly = getClient();
  if (!nuntly) {
    // No API key configured (local dev / CI): log instead of sending.
    console.log(`[EMAIL not sent: NUNTLY_API_KEY missing] to=${to} subject="${subject}"\n${html}`);
    return;
  }
  await nuntly.emails.send({
    from: fromAddress(),
    to,
    subject,
    html,
    ...(text ? { text } : {}),
    ...(replyTo ? { reply_to: replyTo } : {}),
  });
}

/**
 * Generic HTML email for feature modules that build their own templates
 * (finance invoices, donation receipts, registration receipts). Callers must
 * escape every interpolated value with escapeHtml. `text` is an optional plain-text
 * alternative and `replyTo` a single address. Logs instead of sending when
 * NUNTLY_API_KEY is missing.
 */
export async function sendHtmlEmail(args: {
  to: string;
  subject: string;
  html: string;
  text?: string;
  replyTo?: string;
}): Promise<void> {
  await sendEmail(args);
}

function layout(body: string) {
  return `<div style="font-family: sans-serif; max-width: 480px; margin: 0 auto;">${body}</div>`;
}

function button(href: string, label: string) {
  return `<p style="margin: 24px 0;"><a href="${escapeHtml(href)}" style="background: #0f172a; color: #ffffff; padding: 12px 20px; border-radius: 6px; text-decoration: none; font-weight: 600;">${escapeHtml(label)}</a></p>`;
}

export async function sendMagicLinkEmail({ to, url }: { to: string; url: string }) {
  return sendEmail({
    to,
    subject: "Sign in to Gold Beach Youth Sports",
    html: layout(`
        <h2>Gold Beach Youth Sports</h2>
        <p>Click the button below to sign in to your account:</p>
        ${button(url, "Sign In to GBYS")}
        <p style="color: #64748b; font-size: 13px;">This link expires in 10 minutes. If you didn't request this email, you can safely ignore it.</p>
    `),
  });
}

export async function sendCredentialExpiringEmail({
  to,
  volunteerName,
  credentialName,
  expiresAtDate,
}: {
  to: string;
  volunteerName: string;
  credentialName: string;
  expiresAtDate: string;
}) {
  return sendEmail({
    to,
    subject: `Action Needed: Your ${credentialName} expires on ${expiresAtDate}`,
    html: layout(`
        <h2>Volunteer Clearance Reminder</h2>
        <p>Hi ${escapeHtml(volunteerName)},</p>
        <p>Your <strong>${escapeHtml(credentialName)}</strong> on file with Gold Beach Youth Sports is scheduled to expire on <strong>${escapeHtml(expiresAtDate)}</strong>.</p>
        <p>Please renew your clearance through your league partner portal and upload your updated confirmation receipt in the GBYS Volunteer Portal so there is no interruption to your coaching or volunteer eligibility.</p>
    `),
  });
}

export async function sendGuardianInviteEmail({
  to,
  inviterName,
  athleteNames,
  acceptUrl,
}: {
  to: string;
  inviterName: string;
  athleteNames: string[];
  acceptUrl: string;
}) {
  const names = athleteNames.map(escapeHtml).join(", ");
  return sendEmail({
    to,
    subject: `${inviterName} invited you to join their household on GBYS`,
    html: layout(`
        <h2>Gold Beach Youth Sports</h2>
        <p><strong>${escapeHtml(inviterName)}</strong> has invited you to be a guardian for <strong>${names}</strong> on the GBYS platform.</p>
        <p>Sign in with this email address (${escapeHtml(to)}) and accept the invitation:</p>
        ${button(acceptUrl, "View Invitation")}
        <p style="color: #64748b; font-size: 13px;">This invitation expires in 7 days. If you weren't expecting it, you can safely ignore this email.</p>
    `),
  });
}

export async function sendCredentialReviewedEmail({
  to,
  name,
  credentialName,
  decision,
  notes,
}: {
  to: string;
  name: string;
  credentialName: string;
  decision: "verified" | "rejected";
  notes?: string;
}) {
  const approved = decision === "verified";
  return sendEmail({
    to,
    subject: approved
      ? `Your ${credentialName} has been verified`
      : `Action needed: your ${credentialName} was not accepted`,
    html: layout(`
        <h2>Volunteer Clearance Update</h2>
        <p>Hi ${escapeHtml(name)},</p>
        ${
          approved
            ? `<p>Your <strong>${escapeHtml(credentialName)}</strong> has been reviewed and <strong>verified</strong>. Thank you!</p>`
            : `<p>Your <strong>${escapeHtml(credentialName)}</strong> was reviewed but could <strong>not be accepted</strong>. Please review the notes below and upload a new submission in the GBYS Volunteer Portal.</p>`
        }
        ${notes ? `<p style="background: #f1f5f9; padding: 12px; border-radius: 6px;">${escapeHtml(notes)}</p>` : ""}
    `),
  });
}

export async function sendComplianceLapseAlertEmail({
  to,
  recipientName,
  coachName,
  programName,
  credentialName,
  expiredAt,
}: {
  to: string;
  recipientName: string;
  coachName: string;
  programName: string;
  credentialName: string;
  expiredAt: Date;
}) {
  // Dates are always rendered in America/Los_Angeles (invariant 9).
  const expiredOn = formatDate(expiredAt);
  return sendEmail({
    to,
    subject: `Compliance lapse: ${coachName} (${programName}) - ${credentialName} expired`,
    html: layout(`
        <h2>Coach Compliance Lapse</h2>
        <p>Hi ${escapeHtml(recipientName)},</p>
        <p><strong>${escapeHtml(coachName)}</strong>, a coach in <strong>${escapeHtml(programName)}</strong>, no longer has a current <strong>${escapeHtml(credentialName)}</strong>. It expired on <strong>${escapeHtml(expiredOn)}</strong>, and this credential is required for the program.</p>
        <p>Please follow up with the coach to renew and upload their updated clearance in the GBYS Volunteer Portal before they continue coaching.</p>
    `),
  });
}

/** Notice that a director's vote is requested on an action without a meeting. */
export async function sendBoardVoteRequestEmail({
  to,
  recipientName,
  motionTitle,
  closesAt,
  voteUrl,
}: {
  to: string;
  recipientName: string;
  motionTitle: string;
  closesAt: Date;
  voteUrl: string;
}) {
  // Dates are always rendered in America/Los_Angeles (invariant 9).
  const deadline = formatDateTime(closesAt);
  return sendEmail({
    to,
    subject: `Board vote requested: ${motionTitle}`,
    html: layout(`
        <h2>Board action without a meeting</h2>
        <p>Hi ${escapeHtml(recipientName)},</p>
        <p>Your vote is requested on <strong>${escapeHtml(motionTitle)}</strong>. Voting closes <strong>${escapeHtml(deadline)}</strong> (Pacific time).</p>
        <p>An action without a meeting passes only if <strong>every</strong> eligible director votes yes. Any no or abstain vote, or a missing vote at the deadline, means it does not pass. Your vote is final once recorded.</p>
        ${button(voteUrl, "Review and vote")}
    `),
  });
}

/**
 * Notifies staff of a public contact-form submission. Reply-to is the submitter (so "Reply"
 * works); there is deliberately no auto-reply to the submitter. Every submitted value is escaped.
 */
export async function sendContactSubmissionEmail({
  to,
  replyTo,
  formTitle,
  programName,
  name,
  email,
  phone,
  message,
  answers,
  inboxUrl,
}: {
  to: string[];
  replyTo: string;
  formTitle: string;
  programName?: string | null;
  name: string;
  email: string;
  phone?: string | null;
  message: string;
  answers: { label: string; value: string }[];
  inboxUrl: string;
}) {
  if (to.length === 0) return;
  // Header-safe subject: collapse control characters/newlines, cap the length.
  const clean = (s: string, max: number) => s.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, max);
  const subject = `New message: ${clean(formTitle, 100)} — ${clean(name, 80)}`;
  const row = (label: string, valueHtml: string) =>
    `<p style="margin: 0 0 10px;"><span style="color: #64748b; font-size: 12px;">${escapeHtml(label)}</span><br>${valueHtml}</p>`;
  const multiline = (s: string) => escapeHtml(s).replace(/\r?\n/g, "<br>");
  const html = layout(`
        <h2>New contact form message</h2>
        <p style="color: #64748b; font-size: 13px;">${escapeHtml(formTitle)}${programName ? ` · ${escapeHtml(programName)}` : ""}</p>
        ${row("From", `<strong>${escapeHtml(name)}</strong> &lt;${escapeHtml(email)}&gt;`)}
        ${phone ? row("Phone", escapeHtml(phone)) : ""}
        <p style="margin: 16px 0 4px; color: #64748b; font-size: 12px;">Message</p>
        <p style="background: #f1f5f9; padding: 12px; border-radius: 6px; margin-top: 0;">${multiline(message)}</p>
        ${answers.map((a) => row(a.label, multiline(a.value))).join("")}
        ${button(inboxUrl, "Open inbox")}
        <p style="color: #64748b; font-size: 13px;">Reply to this email to answer ${escapeHtml(name)} directly (${escapeHtml(email)}). Nothing was sent to the submitter automatically.</p>
    `);
  const nuntly = getClient();
  if (!nuntly) {
    console.log(`[EMAIL not sent: NUNTLY_API_KEY missing] to=${to.join(",")} reply_to=${replyTo} subject="${subject}"\n${html}`);
    return;
  }
  await nuntly.emails.send({ from: fromAddress(), to, subject, html, reply_to: replyTo });
}

/**
 * Tells program admins a card dispute (chargeback) was opened. Every interpolated
 * value is escaped; links to the program's payments ledger.
 */
export async function sendPaymentDisputeEmail({
  to,
  programName,
  athleteName,
  amountText,
  reason,
  ledgerUrl,
}: {
  to: string[];
  programName: string;
  athleteName: string;
  amountText: string;
  reason: string;
  ledgerUrl: string;
}) {
  if (to.length === 0) return;
  const clean = (s: string, max: number) => s.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, max);
  const subject = `Payment dispute opened: ${clean(programName, 80)}`;
  const html = layout(`
        <h2>A card payment was disputed</h2>
        <p>A family disputed a card payment for <strong>${escapeHtml(athleteName)}</strong> in <strong>${escapeHtml(programName)}</strong>.</p>
        <p style="background: #f1f5f9; padding: 12px; border-radius: 6px;">Amount: <strong>${escapeHtml(amountText)}</strong><br>Reason given: ${escapeHtml(reason)}</p>
        <p>Respond with evidence in the Stripe dashboard before the deadline Stripe shows there. You can review the payment history in the ledger.</p>
        ${button(ledgerUrl, "Open payments ledger")}
    `);
  const nuntly = getClient();
  if (!nuntly) {
    console.log(`[EMAIL not sent: NUNTLY_API_KEY missing] to=${to.join(",")} subject="${subject}"\n${html}`);
    return;
  }
  await nuntly.emails.send({ from: fromAddress(), to, subject, html });
}

/**
 * Tells program admins a family asked for fee help on a registration. The family's note is
 * deliberately NOT in the email (it can be sensitive); admins read it on the roster.
 */
export async function sendScholarshipRequestEmail({
  to,
  programName,
  athleteName,
  seasonName,
  feeText,
  rosterUrl,
}: {
  to: string[];
  programName: string;
  athleteName: string;
  seasonName: string;
  feeText: string;
  rosterUrl: string;
}) {
  if (to.length === 0) return;
  const clean = (s: string, max: number) => s.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, max);
  const subject = `Scholarship request: ${clean(programName, 80)}`;
  const html = layout(`
        <h2>A family asked about the registration fee</h2>
        <p>A family requested a scholarship for <strong>${escapeHtml(athleteName)}</strong> in <strong>${escapeHtml(programName)}</strong> (${escapeHtml(seasonName)}).</p>
        <p style="background: #f1f5f9; padding: 12px; border-radius: 6px;">Fee: <strong>${escapeHtml(feeText)}</strong></p>
        <p>Open the season's registrations to read their note and approve or decline.</p>
        ${button(rosterUrl, "Review request")}
    `);
  const nuntly = getClient();
  if (!nuntly) {
    console.log(`[EMAIL not sent: NUNTLY_API_KEY missing] to=${to.join(",")} subject="${subject}"\n${html}`);
    return;
  }
  await nuntly.emails.send({ from: fromAddress(), to, subject, html });
}

function marketingFromAddress() {
  return process.env.NUNTLY_MARKETING_FROM_EMAIL || fromAddress();
}

/** One plain-text line -> escaped HTML with http(s)/mailto/email links (reuses the site-text linkifier). */
function linkifiedHtml(line: string): string {
  return linkifyLine(line)
    .map((n) =>
      n.type === "text"
        ? escapeHtml(n.value)
        : `<a href="${escapeHtml(n.href)}" style="color: #0f172a;" rel="noopener noreferrer">${escapeHtml(n.label)}</a>`
    )
    .join("");
}

/** Plain text -> paragraphs on blank lines, single newlines as <br>. Every character is escaped. */
function plainTextToHtml(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .split(/\n[ \t]*\n+/)
    .map((p) => p.replace(/^\n+|\s+$/g, ""))
    .filter((p) => p.trim().length > 0)
    .map((p) => `<p style="margin: 0 0 16px; line-height: 1.5;">${p.split("\n").map(linkifiedHtml).join("<br>")}</p>`)
    .join("");
}

/**
 * Marketing (bulk) email. NEVER use for transactional mail, and callers must have verified
 * consent. `bodyText` is plain text: it is escaped, paragraph-split and auto-linked, never
 * treated as HTML. Adds the CAN-SPAM footer (reason, preferences/unsubscribe link, org name,
 * postal address) and RFC 8058 one-click List-Unsubscribe headers. Logs instead of sending
 * when NUNTLY_API_KEY is missing. Throws on provider errors so the caller can classify them.
 */
export async function sendMarketingEmail({
  to,
  subject,
  bodyText,
  preferencesUrl,
  oneClickUrl,
  mailingAddress,
  orgName = "Gold Beach Youth Sports",
}: {
  to: string;
  subject: string;
  bodyText: string;
  preferencesUrl: string;
  oneClickUrl: string;
  mailingAddress: string;
  orgName?: string;
}): Promise<void> {
  // Header-safe subject: collapse control characters/newlines.
  const cleanSubject = subject.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, 200);
  const address = mailingAddress.replace(/\r\n?/g, "\n").trim();
  const reason = `You are receiving this email because you opted in to marketing email from ${orgName}.`;

  const html = layout(`
        ${plainTextToHtml(bodyText)}
        <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 28px 0 16px;">
        <p style="color: #64748b; font-size: 12px; line-height: 1.5; margin: 0 0 8px;">${escapeHtml(reason)}</p>
        <p style="color: #64748b; font-size: 12px; line-height: 1.5; margin: 0 0 8px;"><a href="${escapeHtml(preferencesUrl)}" style="color: #64748b;">Manage preferences / unsubscribe</a></p>
        <p style="color: #64748b; font-size: 12px; line-height: 1.5; margin: 0;">${escapeHtml(orgName)}<br>${address.split("\n").map(escapeHtml).join("<br>")}</p>
    `);
  const text = [
    bodyText.replace(/\r\n?/g, "\n").trim(),
    "",
    "--",
    reason,
    `Manage preferences / unsubscribe: ${preferencesUrl}`,
    "",
    orgName,
    address,
  ].join("\n");

  const nuntly = getClient();
  if (!nuntly) {
    console.log(`[EMAIL not sent: NUNTLY_API_KEY missing] to=${to} subject="${cleanSubject}" marketing=true\n${text}`);
    return;
  }
  await nuntly.emails.send({
    from: marketingFromAddress(),
    to,
    subject: cleanSubject,
    html,
    text,
    headers: {
      "List-Unsubscribe": `<${oneClickUrl}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    },
  });
}
