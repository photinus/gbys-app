// Run: npx tsx --test src/lib/scholarship-rules.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildScholarshipReference, familyRequestMessage, scholarshipIneligibleReason } from "./scholarship-rules";
import { scholarshipDecisionSchema, scholarshipRequestSchema } from "./validation/scholarships";
import { parseRosterFilter, recordPaymentSchema } from "./validation/rosters";

const eligible = { cancelled: false, canRegister: true, paymentStatus: "unpaid" as const, feeCents: 6500, hasPendingRequest: false };

test("a guardian with an unpaid, live, fee-bearing registration can ask for help", () => {
  assert.equal(scholarshipIneligibleReason(eligible), null);
});

test("every other state explains why not", () => {
  assert.match(scholarshipIneligibleReason({ ...eligible, canRegister: false }) ?? "", /guardian who can register/);
  assert.match(scholarshipIneligibleReason({ ...eligible, cancelled: true }) ?? "", /cancelled/);
  assert.match(scholarshipIneligibleReason({ ...eligible, feeCents: 0 }) ?? "", /does not have a fee/);
  assert.match(scholarshipIneligibleReason({ ...eligible, hasPendingRequest: true }) ?? "", /already waiting/);
  for (const paymentStatus of ["pending", "paid", "waived_scholarship", "refunded"] as const) {
    assert.match(scholarshipIneligibleReason({ ...eligible, paymentStatus }) ?? "", /balance due/);
  }
});

test("the guardian check wins over the other reasons (no state leak to non-guardians)", () => {
  assert.match(scholarshipIneligibleReason({ ...eligible, canRegister: false, cancelled: true, feeCents: 0 }) ?? "", /guardian/);
});

test("approval reference is always valid for the scholarship payment schema and capped at 200", () => {
  for (const note of ["", "   ", "Board approved at Nov meeting", "x".repeat(900), "multi\nline\n\nnote"]) {
    const reference = buildScholarshipReference(note);
    assert.ok(reference.length > 0 && reference.length <= 200);
    assert.doesNotMatch(reference, /\n/);
    assert.equal(recordPaymentSchema.safeParse({ method: "scholarship", amountCents: 0, reference }).success, true);
  }
  assert.equal(buildScholarshipReference(""), "Approved request");
  assert.equal(buildScholarshipReference("Board approved"), "Approved request: Board approved");
});

test("families never see the word scholarship, and an approved request shows nothing extra", () => {
  assert.match(familyRequestMessage("pending") ?? "", /follow up/);
  assert.match(familyRequestMessage("declined") ?? "", /still due/);
  assert.equal(familyRequestMessage("approved"), null);
  assert.equal(familyRequestMessage("withdrawn"), null);
  assert.equal(familyRequestMessage(null), null);
  for (const s of ["pending", "declined", "approved", "withdrawn", null] as const) {
    assert.doesNotMatch(familyRequestMessage(s) ?? "", /scholarship/i);
  }
});

test("family request note is optional, trimmed and capped", () => {
  assert.equal(scholarshipRequestSchema.parse({}).note, "");
  assert.equal(scholarshipRequestSchema.parse({ note: "  need help  " }).note, "need help");
  assert.equal(scholarshipRequestSchema.safeParse({ note: "x".repeat(1001) }).success, false);
});

test("declining needs a reason; approving does not", () => {
  assert.equal(scholarshipDecisionSchema.safeParse({ decision: "approve" }).success, true);
  assert.equal(scholarshipDecisionSchema.safeParse({ decision: "approve", note: "ok" }).success, true);
  assert.equal(scholarshipDecisionSchema.safeParse({ decision: "decline" }).success, false);
  assert.equal(scholarshipDecisionSchema.safeParse({ decision: "decline", note: "  " }).success, false);
  assert.equal(scholarshipDecisionSchema.safeParse({ decision: "decline", note: "Funds exhausted" }).success, true);
  assert.equal(scholarshipDecisionSchema.safeParse({ decision: "maybe", note: "hmm" }).success, false);
});

test("the roster accepts the requests filter and still rejects junk", () => {
  assert.equal(parseRosterFilter("requests"), "requests");
  assert.equal(parseRosterFilter("nope"), "all");
});
