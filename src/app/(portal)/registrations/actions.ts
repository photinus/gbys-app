"use server";

import { revalidatePath } from "next/cache";
import { DalError, runAction, type ActionResult } from "@/lib/dal/context";
import { createCheckoutForRegistration } from "@/lib/dal/stripe-checkout";
import { getPublishableKey } from "@/lib/stripe";
import { getSignedWaiver, withdrawRegistration, type SignedWaiverView } from "@/lib/dal/registrations";

export async function withdrawRegistrationAction(registrationId: string): Promise<ActionResult> {
  const res = await runAction((ctx) => withdrawRegistration(ctx, String(registrationId)));
  if (res.ok) {
    revalidatePath("/registrations");
    revalidatePath("/register/[slug]", "page");
  }
  return res;
}

export async function fetchSignedWaiverAction(registrationId: string): Promise<ActionResult<SignedWaiverView>> {
  return runAction((ctx) => getSignedWaiver(ctx, String(registrationId)));
}

export interface CheckoutStart {
  clientSecret: string;
  sessionId: string;
  publishableKey: string;
  stripeAccountId: string | null;
}

/** Starts embedded Stripe Checkout for a registration; the client mounts it in a modal. */
export async function startCheckoutAction(registrationId: string): Promise<ActionResult<CheckoutStart>> {
  return runAction(async (ctx) => {
    const publishableKey = getPublishableKey();
    if (!publishableKey) throw new DalError("INVALID", "Online payment is not available right now. Pay by cash or check.");
    const { clientSecret, sessionId, stripeAccountId } = await createCheckoutForRegistration(ctx, String(registrationId));
    // Sanity check only: Stripe owns the exact secret format, so do not constrain its characters.
    if (!clientSecret.startsWith("cs_") || !clientSecret.includes("_secret_") || !sessionId.startsWith("cs_")) {
      console.error("[checkout] unexpected embedded session shape", { sessionId: sessionId.slice(0, 12) });
      throw new DalError("INVALID", "Could not start checkout. Please try again.");
    }
    return { clientSecret, sessionId, publishableKey, stripeAccountId };
  });
}
