// Run: npx tsx --conditions=react-server --test src/lib/stripe.test.ts
// (the condition lets the `server-only` import load outside Next)
import assert from "node:assert/strict";
import { test } from "node:test";
import Stripe from "stripe";
import { stripeRequestOptions } from "./stripe";

test("connected-account charges carry the stripeAccount option", () => {
  assert.deepEqual(stripeRequestOptions("acct_123"), { stripeAccount: "acct_123" });
});

test("platform charges return no options object at all", () => {
  assert.equal(stripeRequestOptions(null), undefined);
});

// Regression: an empty `{}` options argument made stripe-node throw "Unknown arguments", which
// 500'd every platform-account charge.refunded webhook. Point the client at a closed local port so
// nothing leaves the machine: a connection error means the arguments were accepted.
test("stripe-node accepts the platform options on list and retrieve calls", async () => {
  const stripe = new Stripe("sk_test_dummy", { host: "127.0.0.1", port: 9, protocol: "http", maxNetworkRetries: 0 });
  const notAnArgumentError = (err: unknown) => {
    assert.doesNotMatch(String((err as Error).message), /Unknown arguments/);
    return true;
  };
  await assert.rejects(stripe.refunds.list({ charge: "ch_x", limit: 100 }, stripeRequestOptions(null)), notAnArgumentError);
  await assert.rejects(stripe.charges.retrieve("ch_x", {}, stripeRequestOptions(null)), notAnArgumentError);
  await assert.rejects(stripe.checkout.sessions.retrieve("cs_x", {}, stripeRequestOptions(null)), notAnArgumentError);
});
