# Partner-league onboarding on Stripe Accounts v2

**Why:** on 2026-12-03 Stripe rejected `accounts.create({ type: "standard" })` on staging: new Connect
integrations must create connected accounts with `POST /v2/core/accounts` unless Accounts v1 support is
enabled in the Dashboard (the short-term workaround).

## Account model (unchanged)

| Behaviour | Accounts v1 | Accounts v2 |
|---|---|---|
| Stripe Dashboard | `type: "standard"` | `dashboard: "full"` |
| Who pays Stripe fees | the league | `defaults.responsibilities.fees_collector: "stripe"` (Stripe collects from the league) |
| Negative balance liability | Stripe | `defaults.responsibilities.losses_collector: "stripe"` |
| Requirements collection | Stripe-hosted | derived by Stripe from the above |
| Card payments | implicit | `configuration.merchant.capabilities.card_payments.requested: true` |
| Name, email, metadata | `business_profile.name`, `email`, `metadata` | `display_name`, `contact_email`, `metadata` |
| Country | platform default | `identity.country: "us"` |

`dashboard` and `responsibilities` cannot be changed after an account is created. Direct charges, the
application fee, refunds and Checkout are untouched. No `customer` configuration is requested: GBYS
never charges a league as a customer. Stripe publishes no "Standard equals" table for v2; the mapping
above comes from its v1 controller-property mapping, so confirm it with sandbox checks 2 and 3 below.

## SDK and API version

| | Before | Now |
|---|---|---|
| `stripe` (stripe-node) | 17.7.0 | 23.2.0 (typed Accounts v2; needs Node 20+, which `sharp` already requires) |
| `/v1` calls and webhooks | `2025-02-24.acacia` | unchanged |
| `/v2` calls | none | `2026-11-18.endive`, sent per request |

Accounts v2 resources arrived in stripe-node 20.1.0, and 23.x matches the request shapes in Stripe's
current docs (Account Links no longer take `configurations`). The SDK types only its newest API version,
so `createStripeClient` carries one `@ts-expect-error` to keep `/v1` on acacia. Consequence: **v1 types
now describe endive while responses are acacia.** Existing code compiles unchanged; check new field
accesses against the acacia reference until the follow-up below.

## What changed in the app

- **Create** (`src/lib/stripe-accounts.ts`): `v2.core.accounts.create`. The idempotency key is new
  (`connect-account-v2:<program>:<parameter digest>`) because v2 keeps keys for 30 days and rejects
  reuse with different parameters.
- **Onboarding link:** `v2.core.accountLinks.create` (`use_case.type: "account_onboarding"`, same return
  and refresh routes). If Stripe rejects the request (400 or 404), one v1 `accountLinks.create` follows.
  Outages, rate limits and key problems do not fall back.
- **Status sync:** `refreshAccountStatus` and `handleAccountUpdated` are unchanged. Stripe returns v2
  accounts in v1 shape from `/v1/accounts`, and they keep sending v1 `account.updated`, so
  `charges_enabled && details_submitted` still decides readiness for old and new ids.

## Webhooks

**No change.** Keep the two Snapshot destinations on `2025-02-24.acacia`; `account.updated` must stay
selected on **Connected accounts**. Accounts v2 also emits thin `v2.core.account[...]` events, which would
need a third (Thin) destination, its own signing secret and new handler code. Stripe recommends moving to
them but gives no deadline, so they are not subscribed.

## Existing `acct_` ids

No data migration and no schema change. A program with a stored id never creates a second account. Status
sync and payments use the same v1 calls as before. "Continue setup" tries a v2 Account Link first; Stripe's
docs do not say whether that accepts a v1-created account, which is what the v1 fallback covers. A
`[stripe-connect] v2 account link rejected, trying v1` log line shows it was used.

## Deploy and verify

Automated tests run the real SDK against a local stand-in server. **Nothing here has been run against
Stripe.** Do the README "Stripe Connect setup" steps in the sandbox / test mode first, deploy to staging,
then check:

| # | Step | Expected |
|---|---|---|
| 1 | New partner program, **Connect Stripe** | Stripe-hosted onboarding opens; no `[stripe-connect]` error. If test mode refuses `/v2` calls, use a Sandbox's keys and webhook secrets |
| 2 | Open the new account in the platform Dashboard | Full Dashboard access; Stripe collects fees from the account and is liable for losses |
| 3 | Finish onboarding with test data, return to the app | "Ready for payments"; `account.updated` delivered `200` on Connected accounts |
| 4 | Pay a partner registration, then refund it | Charge on the league's account, GBYS application fee collected, Stripe fee paid by the league |
| 5 | Leave onboarding half done, **Continue setup** | A fresh link opens |
| 6 | Program connected under v1, if any: **Check status** and **Continue setup** | Same status as before; link opens (note whether the fallback was logged) |

Once production runs this release, the Accounts v1 support workaround is no longer needed to create
accounts. **Rollback:** redeploying the previous build restores v1 creation (which needs that setting).
Status sync and payments for accounts already created through v2 keep working with it; whether its v1
Account Links accept them is not documented.

## Later, separately

1. **Move `/v1` to endive too.** Needs `ui_mode: "embedded"` renamed to `"embedded_page"` in
   `stripe-checkout.ts` (both places), a review of the basil, clover, dahlia and endive changelogs, new
   webhook destinations on the new version (new signing secrets), removal of the `@ts-expect-error`, and a
   full payment retest.
2. **Adopt v2 account events** if Stripe sets a date for retiring v1 `account.updated` for v2 accounts.

## Sources

- <https://docs.stripe.com/connect/accounts-v2> and <https://docs.stripe.com/connect/accounts-v2/migrate-integration>
- <https://docs.stripe.com/api/v2/core/accounts/create>, <https://docs.stripe.com/api/v2/core/account-links/create>
- <https://docs.stripe.com/api-v2-overview> (idempotency)
- <https://github.com/stripe/stripe-node/blob/master/CHANGELOG.md>
