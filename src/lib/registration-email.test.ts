// Run: npx tsx --test src/lib/registration-email.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEFAULT_ACCENT,
  readableTextOn,
  receiptNumberFor,
  renderRegistrationEmail,
  safeAccent,
  type EmailTheme,
  type RegistrationEmailData,
} from "./registration-email";

const theme: EmailTheme = {
  programName: "Gold Beach Wrestling",
  orgName: "Gold Beach Youth Sports",
  orgDesignation: "501(c)(3) nonprofit",
  accentColor: "#b91c1c",
  logoUrl: "https://app.example.org/brand/program/abc/logo?v=1",
  contactEmail: "coach@example.org",
  contactPhone: "(541) 555-0123",
};

const data: RegistrationEmailData = {
  recipientName: "Pat Parent",
  athleteName: "Sam Kid",
  programName: "Gold Beach Wrestling",
  seasonName: "Winter 2027",
  receiptNumber: receiptNumberFor("c83da5fc-3ec1-42ea-a79a-7def7afd9dbe"),
  feeCents: 6500,
  amountPaidCents: 6500,
  paidAt: new Date("2027-01-15T20:30:00Z"),
  methodLabel: "Credit or debit card",
  registrationsUrl: "https://app.example.org/registrations",
};

test("receipt number is short, stable and human-friendly", () => {
  assert.equal(receiptNumberFor("c83da5fc-3ec1-42ea-a79a-7def7afd9dbe"), "REG-C83DA5FC");
});

test("accent colors: only #rrggbb is accepted, anything else falls back", () => {
  assert.equal(safeAccent("#B91C1C"), "#b91c1c");
  assert.equal(safeAccent("red"), DEFAULT_ACCENT);
  assert.equal(safeAccent('#fff;background:url("//evil")'), DEFAULT_ACCENT);
  assert.equal(safeAccent("#abc"), DEFAULT_ACCENT);
  assert.equal(safeAccent(null), DEFAULT_ACCENT);
});

test("button text is readable on light and dark accents", () => {
  assert.equal(readableTextOn("#ffff00"), "#111111");
  assert.equal(readableTextOn("#facc15"), "#111111");
  assert.equal(readableTextOn("#0f172a"), "#ffffff");
  assert.equal(readableTextOn("#b91c1c"), "#ffffff");
});

test("themes apply: accent color, logo, contact details", () => {
  const { html, text } = renderRegistrationEmail("payment_receipt", data, theme);
  assert.match(html, /background:#b91c1c/);
  assert.match(html, /<img src="https:\/\/app\.example\.org\/brand\/program\/abc\/logo\?v=1"/);
  assert.match(html, /mailto:coach@example\.org/);
  assert.match(html, /\(541\) 555-0123/);
  assert.match(text, /coach@example\.org/);
  assert.match(html, /Gold Beach Youth Sports/);
});

test("without a logo the program name is the header; without contacts no contact line", () => {
  const { html } = renderRegistrationEmail(
    "registered_free",
    data,
    { ...theme, logoUrl: null, contactEmail: null, contactPhone: null }
  );
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /color:#b91c1c;">Gold Beach Wrestling<\/span>/);
  assert.doesNotMatch(html, /Questions\?/);
});

test("two programs render with different themes", () => {
  const a = renderRegistrationEmail("payment_receipt", data, theme).html;
  const b = renderRegistrationEmail("payment_receipt", data, { ...theme, accentColor: "#1d4ed8", logoUrl: null }).html;
  assert.match(a, /#b91c1c/);
  assert.doesNotMatch(a, /#1d4ed8/);
  assert.match(b, /#1d4ed8/);
  assert.doesNotMatch(b, /#b91c1c/);
});

test("every interpolated value is escaped (names, program, theme, urls)", () => {
  const evil = `<script>alert(1)</script>`;
  const { html, text } = renderRegistrationEmail(
    "payment_receipt",
    {
      ...data,
      recipientName: evil,
      athleteName: `"><img src=x onerror=alert(1)>`,
      programName: evil,
      seasonName: evil,
      registrationsUrl: `https://x.test/"><script>1</script>`,
    },
    { ...theme, programName: evil, orgName: evil, contactEmail: `a"><b>@x.test`, contactPhone: evil, logoUrl: `https://x.test/"><b>` }
  );
  assert.doesNotMatch(html, /<script>/);
  assert.doesNotMatch(html, /<img src=x/);
  assert.doesNotMatch(html, /"><b>/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  // plain text is not HTML, so it keeps the raw text (harmless in text/plain)
  assert.match(text, /<script>/);
});

test("subjects are single-line even when names contain newlines or are huge", () => {
  const { subject } = renderRegistrationEmail(
    "registered_free",
    { ...data, athleteName: "Sam\r\nBcc: attacker@evil.test", programName: "x".repeat(500) },
    theme
  );
  assert.doesNotMatch(subject, /[\r\n]/);
  assert.ok(subject.length < 300);
});

test("each kind says the right thing", () => {
  const k = (kind: Parameters<typeof renderRegistrationEmail>[0], extra: Partial<RegistrationEmailData> = {}) =>
    renderRegistrationEmail(kind, { ...data, ...extra }, theme);

  const free = k("registered_free", { feeCents: 0, amountPaidCents: 0 });
  assert.match(free.subject, /Registration confirmed/);
  assert.match(free.html, /no fee/i);

  const online = k("registered_pay_online", { amountPaidCents: null, paidAt: null, methodLabel: null });
  assert.match(online.subject, /payment due/);
  assert.match(online.html, /Complete payment/);
  assert.match(online.html, /\$65\.00/);

  const offline = k("registered_pay_offline", { amountPaidCents: null, paidAt: null, methodLabel: null });
  assert.match(offline.html, /cash or check/);

  const receipt = k("payment_receipt");
  assert.match(receipt.subject, /Receipt: Sam Kid - Gold Beach Wrestling \(\$65\.00\)/);
  assert.match(receipt.html, /Amount paid/);
  assert.match(receipt.html, /REG-C83DA5FC/);
  assert.match(receipt.html, /Credit or debit card/);
  assert.match(receipt.html, /Jan 15, 2027/);

  const waived = k("fee_waived", { amountPaidCents: 0, methodLabel: "Scholarship (fee waived)" });
  assert.match(waived.html, /waived/);
  assert.match(waived.html, /\$0\.00/);

  const declined = k("fee_help_declined", { amountPaidCents: null, paidAt: null, methodLabel: null });
  assert.match(declined.subject, /Update on your fee request/);
  assert.match(declined.html, /still due/);
  assert.match(declined.html, /\$65\.00/);
  assert.doesNotMatch(declined.html + declined.subject, /scholarship/i);

  const partial = k("refund", {
    methodLabel: "Original payment method",
    refund: { amountCents: 2000, totalRefundedCents: 2000, fully: false },
  });
  assert.match(partial.subject, /Refund issued/);
  assert.match(partial.html, /partial refund/);
  assert.match(partial.html, /\$20\.00/);
  const full = k("refund", { refund: { amountCents: 4500, totalRefundedCents: 6500, fully: true } });
  assert.match(full.html, /Total refunded/);
  assert.match(full.html, /\$65\.00/);
});
