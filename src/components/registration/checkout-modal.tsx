"use client";

import { EmbeddedCheckout, EmbeddedCheckoutProvider } from "@stripe/react-stripe-js";
import { loadStripe } from "@stripe/stripe-js/pure";
import { useRouter } from "next/navigation";
import { useCallback, useMemo, useState } from "react";
import type { CheckoutStart } from "@/app/(portal)/registrations/actions";
import { Modal } from "@/components/ui";
import { formatCents } from "@/lib/format";

/**
 * Stripe Embedded Checkout inside a modal. Finishing the form never marks anything paid:
 * we only send the parent to the registrations page, whose banner waits for the signed webhook.
 * Closing the modal leaves the Checkout Session open, so "Pay now" resumes it.
 */
export function CheckoutModal({
  checkout,
  amountCents,
  onClose,
}: {
  /** Null while closed. */
  checkout: CheckoutStart | null;
  amountCents?: number;
  onClose: () => void;
}) {
  return (
    <Modal
      open={checkout !== null}
      onClose={onClose}
      wide
      title="Pay by card"
      description={amountCents ? `${formatCents(amountCents)} · secure payment by Stripe` : "Secure payment by Stripe"}
    >
      {checkout ? <CheckoutForm key={checkout.sessionId} checkout={checkout} onClose={onClose} /> : null}
    </Modal>
  );
}

function CheckoutForm({ checkout, onClose }: { checkout: CheckoutStart; onClose: () => void }) {
  const router = useRouter();
  const [loadError, setLoadError] = useState(false);

  // Direct charges on a partner's connected account need Stripe.js initialised with that account.
  const stripePromise = useMemo(() => {
    const p = loadStripe(
      checkout.publishableKey,
      checkout.stripeAccountId ? { stripeAccount: checkout.stripeAccountId } : undefined,
    );
    p.catch(() => setLoadError(true));
    return p;
  }, [checkout.publishableKey, checkout.stripeAccountId]);

  const onComplete = useCallback(() => {
    onClose();
    router.push(`/registrations?checkout=success&session_id=${encodeURIComponent(checkout.sessionId)}`);
  }, [onClose, router, checkout.sessionId]);

  if (loadError) {
    return (
      <p role="alert" className="text-sm font-medium text-rose-800">
        We could not load the secure payment form. Check your connection and try again, or pay by cash or check.
      </p>
    );
  }

  return (
    <div data-testid="embedded-checkout">
      <EmbeddedCheckoutProvider stripe={stripePromise} options={{ clientSecret: checkout.clientSecret, onComplete }}>
        <EmbeddedCheckout />
      </EmbeddedCheckoutProvider>
    </div>
  );
}
