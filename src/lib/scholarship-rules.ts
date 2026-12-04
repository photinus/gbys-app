/**
 * Pure rules for scholarship (fee help) requests. No I/O, so they are unit-tested and shared by the
 * DAL (authoritative), the family list (to decide whether to show the button) and the roster.
 */

export type PaymentStatus = "unpaid" | "pending" | "paid" | "waived_scholarship" | "refunded";
export type RequestStatus = "pending" | "approved" | "declined" | "withdrawn";

/** Why a family cannot (or does not need to) request fee help right now; null = they can. */
export function scholarshipIneligibleReason(r: {
  cancelled: boolean;
  canRegister: boolean;
  paymentStatus: PaymentStatus;
  feeCents: number;
  hasPendingRequest: boolean;
}): string | null {
  if (!r.canRegister) return "Only a guardian who can register this athlete can ask for fee help.";
  if (r.cancelled) return "That registration was cancelled.";
  if (r.feeCents <= 0) return "This registration does not have a fee.";
  if (r.paymentStatus !== "unpaid") return "This registration does not have a balance due.";
  if (r.hasPendingRequest) return "A request is already waiting for the program to review.";
  return null;
}

/**
 * Reference stored as the scholarship note on the registration when staff approve a request:
 * the decision note when there is one, else a generic line. Never includes the family's own
 * note (kept on the request row), trimmed to the 200 characters the payment note allows.
 */
export function buildScholarshipReference(decisionNote: string): string {
  const note = decisionNote.replace(/\s+/g, " ").trim();
  const text = note ? `Approved request: ${note}` : "Approved request";
  return text.slice(0, 200);
}

/**
 * What a family sees about their request. Deliberately avoids the word "scholarship" (they ask
 * for "fee help"), and says nothing at all once a request was approved: the registration then
 * simply shows "Nothing due".
 */
export function familyRequestMessage(status: RequestStatus | null): string | null {
  switch (status) {
    case "pending":
      return "Your request was sent. The program will follow up. You can still pay at any time.";
    case "declined":
      return "The program reviewed your request. The fee is still due.";
    default:
      return null;
  }
}
