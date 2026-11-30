import "server-only";
import { APIError } from "@nuntly/sdk";
import { writeAudit } from "@/lib/audit";
import { sendMarketingEmail } from "@/lib/email";
import { primaryOrigin } from "@/lib/site-hosts";
import { DalError, type SessionContext } from "./context";
import {
  claimSendBatch,
  finalizeFinishedCampaigns,
  issueSendUnsubscribeToken,
  markSendFailed,
  markSendSent,
  sendTestCampaign,
} from "./marketing-campaigns";
import { getBranding, getMailingAddressForEmail } from "./settings";

/**
 * Marketing email delivery: the cron worker batch and the board's "send me a test".
 * Marketing mail only ever goes to recipients claimSendBatch re-verified as opted in; the
 * unsubscribe token is minted per send and only its hash is stored.
 */

const DEFAULT_BATCH_SIZE = 50;
const SEND_SPACING_MS = 200;

function batchSize(): number {
  const n = Number.parseInt(process.env.MARKETING_BATCH_SIZE ?? "", 10);
  return Number.isFinite(n) && n > 0 ? Math.min(n, 500) : DEFAULT_BATCH_SIZE;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function linksFor(token: string): { preferencesUrl: string; oneClickUrl: string } {
  const base = primaryOrigin();
  return {
    preferencesUrl: `${base}/email-preferences/${token}`,
    oneClickUrl: `${base}/api/unsubscribe/${token}`,
  };
}

/** Obvious bad-recipient/bad-request provider answers are permanent; everything else is retried. */
function classify(err: unknown): { message: string; permanent: boolean } {
  if (err instanceof APIError) {
    const status = typeof err.status === "number" ? err.status : undefined;
    return {
      message: `Nuntly ${status ?? "error"}: ${err.message}`,
      permanent: status === 400 || status === 422,
    };
  }
  return { message: err instanceof Error ? err.message : "Send failed", permanent: false };
}

export async function runMarketingSendBatch(): Promise<{
  claimed: number;
  sent: number;
  failed: number;
  finalized: number;
}> {
  const batch = await claimSendBatch(batchSize());
  let sent = 0;
  let failed = 0;

  if (batch.length > 0) {
    const [mailingAddress, branding] = await Promise.all([getMailingAddressForEmail(), getBranding()]);
    for (let i = 0; i < batch.length; i++) {
      const row = batch[i];
      if (i > 0) await sleep(SEND_SPACING_MS);
      try {
        if (!mailingAddress) {
          // CAN-SPAM requires the postal address in every email; never send without it.
          await markSendFailed(row.sendId, "Organization mailing address is not set", { permanent: true });
          failed++;
          continue;
        }
        const token = await issueSendUnsubscribeToken(row.sendId);
        await sendMarketingEmail({
          to: row.email,
          subject: row.subject,
          bodyText: row.bodyText,
          ...linksFor(token),
          mailingAddress,
          orgName: branding.orgName,
        });
        await markSendSent(row.sendId);
        sent++;
      } catch (err) {
        const { message, permanent } = classify(err);
        console.error("[cron-marketing] send failed", row.sendId, message);
        try {
          const outcome = await markSendFailed(row.sendId, message, { permanent });
          if (outcome === "failed") failed++;
        } catch (e) {
          console.error("[cron-marketing] could not record failure", row.sendId, e);
        }
      }
    }
  }

  const finished = await finalizeFinishedCampaigns();
  const summary = { claimed: batch.length, sent, failed, finalized: finished.length };
  if (summary.claimed > 0 || summary.finalized > 0) {
    await writeAudit({
      actorUserId: null,
      action: "cron.marketing_run",
      targetType: "cron",
      targetId: "marketing",
      metadata: { ...summary, finalizedCampaignIds: finished.map((f) => f.id) },
    });
  }
  return summary;
}

/** Sends the campaign to the requesting board member only, with a real unsubscribe link. */
export async function sendCampaignTestEmail(ctx: SessionContext, campaignId: string): Promise<{ email: string }> {
  const ticket = await sendTestCampaign(ctx, campaignId);
  try {
    const [mailingAddress, branding] = await Promise.all([getMailingAddressForEmail(), getBranding()]);
    if (!mailingAddress) {
      throw new DalError("INVALID", "Add the organization's mailing address in Settings before sending marketing email.");
    }
    await sendMarketingEmail({
      to: ticket.email,
      subject: `[TEST] ${ticket.subject}`,
      bodyText: ticket.bodyText,
      ...linksFor(ticket.token),
      mailingAddress,
      orgName: branding.orgName,
    });
    await markSendSent(ticket.sendId);
    return { email: ticket.email };
  } catch (err) {
    const { message } = classify(err);
    await markSendFailed(ticket.sendId, message, { permanent: true }).catch(() => undefined);
    if (err instanceof DalError) throw err;
    console.error("[marketing] test send failed", err);
    throw new DalError("INVALID", "The test email could not be sent. Please try again in a moment.");
  }
}
