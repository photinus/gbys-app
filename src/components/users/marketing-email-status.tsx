"use client";

import { useState, useTransition } from "react";
import { Badge, Button, Modal, useToast } from "@/components/ui";
import { unsubscribeMarketingAction } from "@/app/(admin)/admin/users/[id]/actions";
import type { UserEmailConsentAdmin } from "@/lib/dal/email-preferences-admin";
import { formatDate } from "@/lib/format";

const CONSENT_SOURCE_LABEL: Record<string, string> = {
  registration: "registration form",
  profile: "their profile",
  preferences_page: "the preferences page",
};
const UNSUB_SOURCE_LABEL: Record<string, string> = {
  link: "email link",
  one_click: "one-click unsubscribe",
  profile: "their profile",
  admin: "an administrator",
  complaint: "spam complaint",
};

/**
 * Read-only status plus an Unsubscribe button (shown only while opted in). Admins can never opt
 * someone in: only the person themselves can, from their profile, preferences page or registration.
 */
export function MarketingEmailStatus({
  userId,
  name,
  consent,
}: {
  userId: string;
  name: string;
  consent: UserEmailConsentAdmin;
}) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const unsubscribe = () => {
    setError(null);
    start(async () => {
      const res = await unsubscribeMarketingAction(userId);
      if (res.ok) {
        toast.success("Unsubscribed from marketing email");
        setOpen(false);
      } else setError(res.error);
    });
  };

  let status: React.ReactNode;
  if (consent.optedIn) {
    status = (
      <>
        <Badge tone="success">Opted in</Badge>
        <span className="text-xs text-stone-500">
          {consent.consentedAt ? `since ${formatDate(consent.consentedAt)}` : ""}
          {consent.consentSource ? ` via ${CONSENT_SOURCE_LABEL[consent.consentSource] ?? consent.consentSource}` : ""}
        </span>
      </>
    );
  } else if (consent.unsubscribedAt) {
    status = (
      <>
        <Badge tone="warning">Unsubscribed</Badge>
        <span className="text-xs text-stone-500">
          on {formatDate(consent.unsubscribedAt)}
          {consent.unsubscribeSource ? ` via ${UNSUB_SOURCE_LABEL[consent.unsubscribeSource] ?? consent.unsubscribeSource}` : ""}
        </span>
      </>
    );
  } else {
    status = (
      <>
        <Badge tone="neutral">Never opted in</Badge>
        <span className="text-xs text-stone-500">Receives no marketing email.</span>
      </>
    );
  }

  return (
    <div className="space-y-3 text-sm" data-testid="marketing-email-status">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">{status}</div>
        {consent.optedIn ? (
          <Button variant="danger" size="sm" onClick={() => setOpen(true)}>
            Unsubscribe
          </Button>
        ) : null}
      </div>
      <p className="text-xs text-stone-500">
        Only the person can opt in (from their profile, the preferences page or the registration form). Admins can only
        unsubscribe. Transactional email such as receipts is unaffected.
      </p>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={`Unsubscribe ${name}?`}
        description="They will stop receiving marketing email. They can opt back in themselves later."
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
              Cancel
            </Button>
            <Button variant="danger" onClick={unsubscribe} disabled={pending}>
              {pending ? "Unsubscribing..." : "Unsubscribe"}
            </Button>
          </>
        }
      >
        {error ? (
          <p role="alert" className="text-xs font-medium text-rose-900">
            {error}
          </p>
        ) : (
          <p className="text-sm text-stone-600">This is recorded in the audit log.</p>
        )}
      </Modal>
    </div>
  );
}
