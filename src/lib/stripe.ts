import "server-only";
import Stripe from "stripe";

/**
 * Shared Stripe contract (orchestrator-owned). Decisions:
 * - GBYS-run programs charge on the GBYS platform account.
 * - Independent partner programs use DIRECT charges on their own connected
 *   account ({ stripeAccount: acct_… }; full Stripe Dashboard, created through
 *   Accounts v2, or v1 Standard for older ids); the league is merchant of record
 *   and GBYS may take a board-configured application fee.
 * - Programs absorb Stripe processing fees (families pay the posted fee).
 * Without STRIPE_SECRET_KEY the app stays offline-payments-only.
 */
/** API version of every /v1 call, and of the webhook destinations in the Stripe Dashboard. */
export const STRIPE_API_VERSION = "2025-02-24.acacia" as const;

/**
 * Sent per request on /v2 calls only (Accounts v2, see stripe-accounts.ts). Moving
 * STRIPE_API_VERSION here too is a separate change: it renames Checkout's
 * `ui_mode: "embedded"` and needs new webhook destinations.
 */
export const STRIPE_V2_API_VERSION = "2026-11-18.endive" as const;

let client: Stripe | null = null;

export function isStripeEnabled(): boolean {
  return !!process.env.STRIPE_SECRET_KEY;
}

/**
 * Publishable key for Stripe.js (embedded checkout). Read at request time through a
 * variable key so Next does not freeze it into the bundle at build time.
 */
export function getPublishableKey(): string | null {
  const name = "NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY";
  const key = (process.env[name] ?? process.env.STRIPE_PUBLISHABLE_KEY ?? "").trim();
  return /^pk_(test|live)_/.test(key) ? key : null;
}

/** A client with the app's settings; `overrides` lets tests point it at a local server. */
export function createStripeClient(key: string, overrides: Pick<Stripe.StripeConfig, "host" | "port" | "protocol" | "maxNetworkRetries"> = {}): Stripe {
  return new Stripe(key, {
    // @ts-expect-error stripe-node types only its newest API version; /v1 deliberately stays on STRIPE_API_VERSION.
    apiVersion: STRIPE_API_VERSION,
    typescript: true,
    maxNetworkRetries: 2,
    ...overrides,
  });
}

/** Lazily constructed client; throws only when called without a key. */
export function getStripe(): Stripe {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error("Stripe is not configured (STRIPE_SECRET_KEY missing).");
  client ??= createStripeClient(key);
  return client;
}

/** Test seam: workers' tests inject a fake client. */
export function __setStripeForTests(fake: Stripe | null): void {
  client = fake;
}

/**
 * GBYS application fee for a partner registration: flat + bps of the amount,
 * rounded to the cent, never negative and always strictly below the amount
 * (so the league always receives something). Zero for non-partner programs.
 */
export function computePlatformFeeCents(
  amountCents: number,
  program: { isIndependentPartner: boolean; platformFeeCents: number; platformFeeBps: number }
): number {
  if (!program.isIndependentPartner || amountCents <= 0) return 0;
  const fee = program.platformFeeCents + Math.round((amountCents * program.platformFeeBps) / 10_000);
  return Math.max(0, Math.min(fee, amountCents - 1));
}

export type PaymentRoute =
  | { ready: true; stripeAccountId: string | null } // null = platform account
  | { ready: false; reason: "stripe_disabled" | "partner_not_connected" | "partner_not_ready" };

/** Where a program's card payments go, and whether they can be taken right now. */
export function paymentRouteFor(program: {
  isIndependentPartner: boolean;
  stripeAccountId: string | null;
  stripeOnboardingComplete: boolean;
}): PaymentRoute {
  if (!isStripeEnabled()) return { ready: false, reason: "stripe_disabled" };
  if (!program.isIndependentPartner) return { ready: true, stripeAccountId: null };
  if (!program.stripeAccountId) return { ready: false, reason: "partner_not_connected" };
  if (!program.stripeOnboardingComplete) return { ready: false, reason: "partner_not_ready" };
  return { ready: true, stripeAccountId: program.stripeAccountId };
}

/**
 * Request options for a direct charge on a connected account (or the platform).
 * Platform charges return `undefined`, never `{}`: stripe-node does not recognise an empty
 * object as an options hash and rejects it as a stray argument ("Unknown arguments"), which
 * made every platform-account `refunds.list` / `retrieve` call throw.
 */
export function stripeRequestOptions(stripeAccountId: string | null): Stripe.RequestOptions | undefined {
  return stripeAccountId ? { stripeAccount: stripeAccountId } : undefined;
}
