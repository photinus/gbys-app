"use client";

import { CreditCard } from "lucide-react";
import { useState, useTransition } from "react";
import { startCheckoutAction, type CheckoutStart } from "@/app/(portal)/registrations/actions";
import { Button, type ButtonVariant } from "@/components/ui";
import { formatCents } from "@/lib/format";
import { CheckoutModal } from "./checkout-modal";

/** Starts embedded Stripe Checkout and shows it in a modal. Never marks anything paid itself. */
export function PayNowButton({
  registrationId,
  amountCents,
  size = "sm",
  variant = "primary",
}: {
  registrationId: string;
  amountCents?: number;
  size?: "sm" | "md";
  variant?: ButtonVariant;
}) {
  const [error, setError] = useState<string | null>(null);
  const [checkout, setCheckout] = useState<CheckoutStart | null>(null);
  const [pending, startTransition] = useTransition();

  function pay() {
    setError(null);
    startTransition(async () => {
      const res = await startCheckoutAction(registrationId);
      if (res.ok) setCheckout(res.data);
      else setError(res.error);
    });
  }

  return (
    <>
      <span className="inline-flex min-w-0 flex-col items-start gap-1.5">
        <Button size={size} variant={variant} onClick={pay} disabled={pending} data-testid="pay-now">
          <CreditCard className="h-4 w-4" aria-hidden />
          {pending ? "Opening checkout..." : amountCents ? `Pay now ${formatCents(amountCents)}` : "Pay now"}
        </Button>
        {error ? (
          <span role="alert" className="break-words text-xs font-medium text-rose-800">
            {error}
          </span>
        ) : null}
      </span>
      <CheckoutModal checkout={checkout} amountCents={amountCents} onClose={() => setCheckout(null)} />
    </>
  );
}
