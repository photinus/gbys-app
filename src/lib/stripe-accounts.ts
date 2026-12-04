import "server-only";
import { createHash } from "node:crypto";
import type Stripe from "stripe";
import { getStripe, STRIPE_V2_API_VERSION } from "./stripe";

/**
 * The Accounts v2 calls behind partner-league onboarding (no database here).
 * Status sync is deliberately not here: v2 accounts stay readable through the v1
 * Accounts API and keep sending v1 `account.updated`, so one code path in
 * dal/stripe-connect.ts covers both old and new `acct_` ids.
 */

/** Every partner league is a US business or organization. */
const ACCOUNT_COUNTRY = "us";

export interface NewConnectAccount {
  programId: string;
  programName: string;
  email: string;
}

/**
 * The v2 equivalent of a v1 Standard account: the league is merchant of record,
 * has the full Stripe Dashboard, pays Stripe's processing fees, and Stripe (not
 * GBYS) collects requirements and carries negative-balance liability.
 * `dashboard` and `responsibilities` can never be changed after creation.
 */
export function connectAccountParams(input: NewConnectAccount): Stripe.V2.Core.AccountCreateParams {
  return {
    contact_email: input.email,
    display_name: input.programName,
    dashboard: "full",
    // entity_type is left out so the league picks it during Stripe-hosted onboarding.
    identity: { country: ACCOUNT_COUNTRY },
    configuration: { merchant: { capabilities: { card_payments: { requested: true } } } },
    defaults: { responsibilities: { fees_collector: "stripe", losses_collector: "stripe" } },
    metadata: { programId: input.programId },
  };
}

/**
 * The digest of the parameters matters: v2 remembers a key for 30 days and rejects
 * it with different parameters, so a retry by another admin (new email) after a
 * failed save would otherwise be stuck for a month.
 */
function accountIdempotencyKey(programId: string, params: Stripe.V2.Core.AccountCreateParams): string {
  const digest = createHash("sha256").update(JSON.stringify(params)).digest("hex").slice(0, 16);
  return `connect-account-v2:${programId}:${digest}`;
}

/** Creates the league's connected account and returns its `acct_` id. */
export async function createConnectAccount(input: NewConnectAccount): Promise<string> {
  const params = connectAccountParams(input);
  const account = await getStripe().v2.core.accounts.create(params, {
    apiVersion: STRIPE_V2_API_VERSION,
    idempotencyKey: accountIdempotencyKey(input.programId, params),
  });
  return account.id;
}

/** Stripe understood the request and said no (as opposed to an outage, rate limit or bad key). */
function isRejectedRequest(err: unknown): boolean {
  const status = (err as { statusCode?: number } | null)?.statusCode;
  return status === 400 || status === 404;
}

/**
 * Returns a single-use Stripe-hosted onboarding URL. Uses v2 Account Links; if
 * Stripe rejects the account there, falls back to v1 Account Links so a program
 * whose `acct_` id was created through Accounts v1 can still finish setup.
 */
export async function createOnboardingLink(accountId: string, urls: { refreshUrl: string; returnUrl: string }): Promise<string> {
  const redirects = { refresh_url: urls.refreshUrl, return_url: urls.returnUrl };
  const stripe = getStripe();
  try {
    const link = await stripe.v2.core.accountLinks.create(
      { account: accountId, use_case: { type: "account_onboarding", account_onboarding: redirects } },
      { apiVersion: STRIPE_V2_API_VERSION }
    );
    return link.url;
  } catch (err) {
    if (!isRejectedRequest(err)) throw err;
    console.warn("[stripe-connect] v2 account link rejected, trying v1", { accountId, message: (err as Error).message });
    const link = await stripe.accountLinks.create({ account: accountId, type: "account_onboarding", ...redirects });
    return link.url;
  }
}
