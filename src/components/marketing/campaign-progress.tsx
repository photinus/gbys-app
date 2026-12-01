"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { Button, Modal, useToast } from "@/components/ui";
import { cancelCampaignAction } from "@/app/(admin)/admin/marketing/actions";
import type { CampaignRow } from "@/lib/dal/marketing-campaigns";

const REFRESH_MS = 8000;

/** Read-only view for queued / sending / sent / cancelled campaigns: live counts plus Cancel (queued only). */
export function CampaignProgress({ campaign: c }: { campaign: CampaignRow }) {
  const toast = useToast();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const inFlight = c.status === "queued" || c.status === "sending";
  useEffect(() => {
    if (!inFlight) return;
    const t = setInterval(() => router.refresh(), REFRESH_MS);
    return () => clearInterval(t);
  }, [inFlight, router]);

  const total = c.recipientCount;
  const done = c.liveSent + c.liveFailed + c.liveSkipped;
  const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;

  const cancel = () => {
    setError(null);
    start(async () => {
      const res = await cancelCampaignAction(c.id);
      if (res.ok) {
        setConfirm(false);
        toast.success("Campaign cancelled");
        router.refresh();
      } else setError(res.error);
    });
  };

  const stats: { label: string; value: number; testid: string }[] = [
    { label: "Recipients", value: total, testid: "stat-recipients" },
    { label: "Sent", value: c.liveSent, testid: "stat-sent" },
    { label: "Failed", value: c.liveFailed, testid: "stat-failed" },
    { label: "Skipped", value: c.liveSkipped, testid: "stat-skipped" },
    { label: "Waiting", value: c.livePending, testid: "stat-pending" },
  ];

  return (
    <div className="space-y-4 text-sm">
      {total > 0 ? (
        <div>
          <div className="flex items-center justify-between text-xs text-stone-500">
            <span>
              {done.toLocaleString()} of {total.toLocaleString()} processed
            </span>
            <span className="tabular-nums">{pct}%</span>
          </div>
          <div
            className="mt-1.5 h-2 overflow-hidden rounded-full bg-stone-100"
            role="progressbar"
            aria-valuenow={pct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Send progress"
          >
            <div className="h-full rounded-full bg-charcoal transition-all" style={{ width: `${pct}%` }} />
          </div>
        </div>
      ) : null}

      <dl className="grid grid-cols-2 gap-4 sm:grid-cols-5">
        {stats.map((s) => (
          <div key={s.label}>
            <dt className="text-xs text-stone-500">{s.label}</dt>
            <dd className="text-xl font-bold tabular-nums text-charcoal" data-testid={s.testid}>
              {s.value.toLocaleString()}
            </dd>
          </div>
        ))}
      </dl>

      {inFlight ? (
        <p className="text-xs text-stone-500">
          This page refreshes automatically. Skipped means the person unsubscribed, bounced or changed areas after the
          list was fixed.
        </p>
      ) : null}

      {c.status === "queued" ? (
        <div className="flex justify-end">
          <Button variant="danger" onClick={() => setConfirm(true)}>
            Cancel campaign
          </Button>
        </div>
      ) : null}

      <Modal
        open={confirm}
        onClose={() => setConfirm(false)}
        title="Cancel this campaign?"
        description="Emails not yet sent are skipped. Emails already delivered cannot be recalled."
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirm(false)} disabled={pending}>
              Keep sending
            </Button>
            <Button variant="danger" onClick={cancel} disabled={pending}>
              {pending ? "Cancelling..." : "Cancel campaign"}
            </Button>
          </>
        }
      >
        {error ? (
          <p role="alert" className="text-xs font-medium text-rose-900">
            {error}
          </p>
        ) : (
          <p className="text-sm text-stone-600">
            {c.livePending.toLocaleString()} {c.livePending === 1 ? "email is" : "emails are"} still waiting to go out.
          </p>
        )}
      </Modal>
    </div>
  );
}
