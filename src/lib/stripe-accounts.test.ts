// Run: npx tsx --conditions=react-server --test src/lib/stripe-accounts.test.ts
// The real stripe-node client talks to a local server, so these assert what actually goes on the wire.
import assert from "node:assert/strict";
import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";
import { __setStripeForTests, createStripeClient, getStripe, STRIPE_API_VERSION, STRIPE_V2_API_VERSION } from "./stripe";
import { createConnectAccount, createOnboardingLink } from "./stripe-accounts";

interface Seen {
  method: string;
  path: string;
  headers: IncomingHttpHeaders;
  body: string;
}
type Reply = { status: number; body: object };

let server: Server;
let seen: Seen[] = [];
let replies: Record<string, Reply> = {};

const urls = {
  refreshUrl: "https://app.test/programs/hoops/payments/refresh",
  returnUrl: "https://app.test/programs/hoops/payments/return",
};
const league = { programId: "6b1e0000-0000-4000-8000-000000000001", programName: "Hoops League", email: "admin@league.test" };

before(async () => {
  process.env.STRIPE_SECRET_KEY = "sk_test_dummy"; // getStripe() checks it even with an injected client
  server = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      const path = req.url ?? "";
      seen.push({ method: req.method ?? "", path, headers: req.headers, body });
      const reply = replies[path.split("?")[0]!] ?? { status: 500, body: { error: { message: "unexpected path" } } };
      res.writeHead(reply.status, { "content-type": "application/json" });
      res.end(JSON.stringify(reply.body));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  __setStripeForTests(createStripeClient("sk_test_dummy", { host: "127.0.0.1", port, protocol: "http", maxNetworkRetries: 0 }));
});

after(() => {
  __setStripeForTests(null);
  delete process.env.STRIPE_SECRET_KEY;
  server.closeAllConnections();
  server.close();
});

beforeEach(() => {
  seen = [];
  replies = {
    "/v2/core/accounts": { status: 200, body: { id: "acct_new", object: "v2.core.account" } },
    "/v2/core/account_links": { status: 200, body: { object: "v2.core.account_link", url: "https://connect.stripe.test/v2" } },
    "/v1/account_links": { status: 200, body: { object: "account_link", url: "https://connect.stripe.test/v1" } },
    "/v1/accounts/acct_old": { status: 200, body: { id: "acct_old", object: "account", charges_enabled: true, details_submitted: true } },
  };
});

test("creates a v2 account equivalent to a v1 Standard account", async () => {
  assert.equal(await createConnectAccount(league), "acct_new");
  assert.equal(seen.length, 1);
  const [req] = seen;
  assert.equal(`${req!.method} ${req!.path}`, "POST /v2/core/accounts");
  assert.equal(req!.headers["stripe-version"], STRIPE_V2_API_VERSION);
  assert.equal(req!.headers["stripe-account"], undefined);
  assert.deepEqual(JSON.parse(req!.body), {
    contact_email: "admin@league.test",
    display_name: "Hoops League",
    dashboard: "full",
    identity: { country: "us" },
    configuration: { merchant: { capabilities: { card_payments: { requested: true } } } },
    defaults: { responsibilities: { fees_collector: "stripe", losses_collector: "stripe" } },
    metadata: { programId: league.programId },
  });
});

test("the create idempotency key repeats for identical retries and changes with the parameters", async () => {
  await createConnectAccount(league);
  await createConnectAccount(league);
  await createConnectAccount({ ...league, email: "other@league.test" });
  const [first, retry, otherAdmin] = seen.map((r) => String(r.headers["idempotency-key"]));
  assert.match(first!, new RegExp(`^connect-account-v2:${league.programId}:[0-9a-f]{16}$`));
  assert.equal(retry, first);
  assert.notEqual(otherAdmin, first);
});

test("onboarding links come from v2 Account Links", async () => {
  assert.equal(await createOnboardingLink("acct_new", urls), "https://connect.stripe.test/v2");
  assert.deepEqual(seen.map((r) => r.path), ["/v2/core/account_links"]);
  assert.equal(seen[0]!.headers["stripe-version"], STRIPE_V2_API_VERSION);
  assert.deepEqual(JSON.parse(seen[0]!.body), {
    account: "acct_new",
    use_case: { type: "account_onboarding", account_onboarding: { refresh_url: urls.refreshUrl, return_url: urls.returnUrl } },
  });
});

for (const status of [400, 404]) {
  test(`an account that v2 Account Links rejects (${status}) gets a v1 link on the v1 API version`, async () => {
    replies["/v2/core/account_links"] = { status, body: { error: { code: "rejected", message: "not for this account" } } };
    assert.equal(await createOnboardingLink("acct_old", urls), "https://connect.stripe.test/v1");
    assert.deepEqual(seen.map((r) => r.path), ["/v2/core/account_links", "/v1/account_links"]);
    const v1 = seen[1]!;
    assert.equal(v1.headers["stripe-version"], STRIPE_API_VERSION);
    assert.deepEqual(Object.fromEntries(new URLSearchParams(v1.body)), {
      account: "acct_old",
      type: "account_onboarding",
      refresh_url: urls.refreshUrl,
      return_url: urls.returnUrl,
    });
  });
}

for (const status of [401, 403, 429, 500]) {
  test(`a ${status} from v2 Account Links is not retried through v1`, async () => {
    replies["/v2/core/account_links"] = { status, body: { error: { message: "nope" } } };
    await assert.rejects(createOnboardingLink("acct_new", urls));
    assert.deepEqual(seen.map((r) => r.path), ["/v2/core/account_links"]);
  });
}

test("when v1 also rejects the account, its error is thrown", async () => {
  replies["/v2/core/account_links"] = { status: 400, body: { error: { message: "v2 says no" } } };
  replies["/v1/account_links"] = { status: 400, body: { error: { type: "invalid_request_error", message: "v1 says no" } } };
  await assert.rejects(createOnboardingLink("acct_old", urls), /v1 says no/);
});

test("status sync still reads accounts through v1 on the v1 API version", async () => {
  const account = await getStripe().accounts.retrieve("acct_old");
  assert.equal(account.charges_enabled && account.details_submitted, true);
  assert.equal(seen[0]!.headers["stripe-version"], STRIPE_API_VERSION);
});
