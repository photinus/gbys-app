# Gold Beach Youth Sports (GBYS) App

Volunteer-run youth sports management platform: households and athletes, volunteer
credential vault and board compliance queue (Sprint 1); volunteer shifts with kiosk
check-in, the grant-auditable hours ledger, grant exports, program roles and the
daily compliance cron (Sprint 2); seasons with a custom form builder, public
registration with versioned waiver e-signatures, offline (cash/check/scholarship)
payments and an offline-capable coach emergency sheet (Sprint 3a); admin overview, user management,
org settings and branding, credential types, an audit log viewer and a grouped,
collapsible sidebar (Admin & Navigation); volunteer roles with expected hours per
season or year, sign-up/approval and grant commitment reporting (Volunteer Roles); board of directors, photos and public
contact forms; teams with team-scoped coach access, facility booking with approvals,
team/parent schedules with calendar feeds, and insurance roster exports (Phase 2). See `AGENT_HANDOFF.md` for the
product spec and invariants, `ARCHITECTURE.md` for the layout, and `docs/SPRINT1_PLAN.md`
`docs/SPRINT2_PLAN.md` `docs/SPRINT3A_PLAN.md` `docs/ADMIN_NAV_PLAN.md` `docs/VOLUNTEER_ROLES_PLAN.md`, `docs/PHASE1_POLISH_PHOTOS_BOARD_PLAN.md`,
`docs/CONTACT_FORMS_PLAN.md` and `docs/PHASE2_TEAMS_SCHEDULING_PLAN.md` for the sprint implementation plans. UI reference: `assets/ui-mockup.html`.

## Local development

```bash
cp .env.example .env        # set DATABASE_URL, BETTER_AUTH_SECRET (32+ chars), BETTER_AUTH_URL
npm install
npm run db:migrate          # apply drizzle/ migrations
npm run db:seed             # credential definitions + sample facilities (idempotent)
npm run dev
```

In development, magic-link sign-in URLs are printed to the server console
(`[DEV MAGIC LINK]`). Promote your first super admin with SQL (after that, use `/admin/users`):

```sql
update users set org_role = 'super_admin' where email = 'you@example.org';
```

Checks: `npm run typecheck` and `npm run build`.

## Sign in with Apple setup

Optional. The button appears only when `APPLE_CLIENT_ID`, `APPLE_TEAM_ID`, `APPLE_KEY_ID` and
`APPLE_PRIVATE_KEY` are all set.

1. In the Apple Developer account, go to Certificates, Identifiers & Profiles, then Identifiers.
   Create an **App ID** with the "Sign in with Apple" capability enabled.
2. Create a **Services ID** (this identifier is `APPLE_CLIENT_ID`). Enable "Sign in with Apple" and
   Configure it: primary App ID = the App ID above; Domains = `web-production-3f2daa3d.up.railway.app`
   (plus any custom domain); Return URL = `https://<domain>/api/auth/callback/apple`
   (one per domain).
3. Under Keys, create a key with "Sign in with Apple" (choose the App ID). Download the `.p8` once;
   Apple will not show it again. The Key ID is `APPLE_KEY_ID`; your Team ID (top right of the
   developer account, or Membership) is `APPLE_TEAM_ID`.
4. On Railway set `APPLE_PRIVATE_KEY` to the `.p8` contents (multi-line paste works, or one line with
   `\n` for newlines). The app mints Apple's ES256 client secret from it at startup, so there is
   nothing to rotate; every redeploy regenerates it (a process that runs more than ~180 days needs a
   restart). `APPLE_APP_BUNDLE_ID` is only needed for a native iOS app.
5. Apple does not accept `localhost` or `http` return URLs, so test on the Railway domain.

**Hide My Email:** users who choose it get an `@privaterelay.appleid.com` address. Mail to that address
is dropped unless the sender is registered: in Apple Developer, go to Sign in with Apple for Email
Communication and add the sending domain/address (the domain of `NUNTLY_FROM_EMAIL`), with SPF and DKIM
set up for it. Without this, magic links and notifications never reach those users.

## Environments and release flow

Railway project `gbys-app` has two environments:

| Environment | `web` builds from | URL | Purpose |
|---|---|---|---|
| `staging` | `staging` branch | `test-app.goldbeachyouthsports.org` | Test builds before they reach real users |
| `production` | `main` branch | production domain | Live site |

Flow: merge or push feature work to `staging`, let Railway deploy it, test there (sign-in, registration,
payments in Stripe test mode, emails), then merge `staging` into `main` to release. Staging has its own
`web`, `Postgres`, cron services and variables, so set every variable (`DATABASE_URL`,
`BETTER_AUTH_URL`, `CRON_SECRET`, `S3_*`, Stripe/Nuntly keys) per environment; never copy production
secrets or live Stripe keys into staging. Apple Sign in needs the staging domain added to its allowed domains.

## Deploying (Railway)

- `web` builds from `main` in production and from `staging` in the staging environment. Set the pre-deploy command to `npm run db:migrate:prod`
  (runs `scripts/migrate.mjs` using production dependencies only).
- Required variables: `DATABASE_URL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `CRON_SECRET`,
  `S3_*`. Optional until configured: `GOOGLE_CLIENT_ID/SECRET` (Google button is hidden
  without it), `APPLE_*` (see below; Apple button is hidden unless all four are set) and `NUNTLY_API_KEY` (emails are logged to the console without it).
- The S3 bucket needs a CORS rule allowing `PUT` from the app origin (browser proof uploads).
- `cron-compliance` POSTs to `http://$WEB_PRIVATE_DOMAIN:<web port>/api/cron/compliance` with
  `Authorization: Bearer $CRON_SECRET` (same `CRON_SECRET` on both services). The port must
  match the port `web` listens on (currently 8080).
- Waivers: the editor's pre-filled text is a DRAFT TEMPLATE and cannot be saved unedited.
  Have counsel approve the waiver before opening registration. Saved waiver versions and
  signatures are immutable; changing a waiver creates a new version.
- The coach emergency sheet is cached on the device by `public/sw.js` for offline use
  (14-day expiry, purged on sign-out). No other page or API response is cached.
- Feature flags (server env): `FEATURE_VOLUNTEER_SHIFTS=true` re-enables shift scheduling
  (sign-up, manage shifts, kiosk check-in). Off by default; volunteer roles replace it.

## Stripe Connect setup (partner leagues)

Partner leagues are connected accounts created through **Accounts v2** (`POST /v2/core/accounts`):
full Stripe Dashboard, Stripe-hosted onboarding, direct charges with the GBYS application fee, and
the league pays Stripe's fees. Accounts v1 support does not need to be enabled for this. Leagues
that already have a v1 `acct_` id keep it.

Do this once in each Stripe environment (live, and the sandbox or test mode that staging uses):

1. Activate Connect on the GBYS platform account and complete the platform profile questionnaire
   (<https://dashboard.stripe.com/connect>).
2. In the Connect settings, set the brand name, color and icon
   (<https://dashboard.stripe.com/account/applications/settings>). Stripe-hosted onboarding requires them.
3. Create the two webhook destinations below. Accounts v2 adds none: connected accounts still send the
   v1 `account.updated` event to the **Connected accounts** destination, so no Thin destination is needed.

Every `/v1` call and both webhook destinations use API version `2025-02-24.acacia`
(`STRIPE_API_VERSION`); only the `/v2` onboarding calls send `2026-11-18.endive`
(`STRIPE_V2_API_VERSION`). `stripe-node` needs Node 20 or newer.

If **Connect Stripe** fails, search the `web` logs for `[stripe-connect]`. A rejected account
creation usually means step 1 is unfinished, or Stripe has not enabled Accounts v2 for the platform
(`accounts_v2_access_blocked`; ask Stripe support). Background and test checklist:
[`docs/STRIPE_ACCOUNTS_V2_PLAN.md`](docs/STRIPE_ACCOUNTS_V2_PLAN.md).

## Stripe webhooks and family receipts

Create two Stripe webhook destinations, both pointing at `https://<app>/api/webhooks/stripe`,
with **Snapshot** payloads (the handler reads `event.data.object`; Thin events are not supported),
**Select events** (not "All events"), and API version `2025-02-24.acacia` (matches `STRIPE_API_VERSION`):

| Destination | Listen to | Env var for its signing secret |
|---|---|---|
| Your account | `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired`, `charge.refunded`, `charge.dispute.created`, `charge.dispute.closed`, `payout.paid`, `payout.failed`, `payout.canceled`, `payout.updated`, `account.updated` | `STRIPE_WEBHOOK_SECRET` |
| Connected accounts | `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired`, `charge.refunded`, `charge.dispute.created`, `charge.dispute.closed`, `account.updated` | `STRIPE_CONNECT_WEBHOOK_SECRET` |

Families get themed emails from `src/lib/dal/registration-notifications.ts`: a confirmation (or
"payment due") when they register, a receipt when a card, cash or check payment is recorded (or a
fee-waived confirmation for a scholarship), and a notice when a refund is issued. The look comes from
the program's home-page settings (accent color, logo, contact email and phone) and falls back to the
organization branding, so there is nothing separate to configure. Reply-To is the program's contact email.
Unit tests: `npx tsx --test src/lib/registration-email.test.ts`.
