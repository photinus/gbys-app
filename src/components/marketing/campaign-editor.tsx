"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Button, Field, Input, Modal, Select, Textarea, useToast } from "@/components/ui";
import {
  cancelCampaignAction,
  previewAudienceAction,
  queueCampaignAction,
  sendTestAction,
  updateCampaignAction,
} from "@/app/(admin)/admin/marketing/actions";
import type { AudiencePreview, CampaignRow } from "@/lib/dal/marketing-campaigns";
import type { ServiceAreaRow } from "@/lib/dal/service-areas";
import { BODY_MAX, SUBJECT_MAX } from "@/lib/validation/marketing";
import { cn } from "@/lib/utils";
import { audienceLabel } from "./status-badge";

type Busy = "save" | "test" | "queue" | "cancel" | null;

export function CampaignEditor({
  campaign,
  areas,
  mailingAddressSet,
  initialPreview,
}: {
  campaign: CampaignRow;
  /** Active areas, plus the campaign's current area if it has since been deactivated. */
  areas: ServiceAreaRow[];
  mailingAddressSet: boolean;
  initialPreview: AudiencePreview | null;
}) {
  const toast = useToast();
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);

  const [subject, setSubject] = useState(campaign.subject);
  const [body, setBody] = useState(campaign.bodyText);
  const [areaId, setAreaId] = useState(campaign.targetAreaId ?? "");
  // Last saved values: the baseline for "unsaved changes" (tests and queueing use saved content).
  const [saved, setSaved] = useState({ subject: campaign.subject, body: campaign.bodyText, areaId: campaign.targetAreaId ?? "" });
  const dirty = subject.trim() !== saved.subject || body.trim() !== saved.body || areaId !== saved.areaId;

  const [preview, setPreview] = useState<AudiencePreview | null>(initialPreview);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const previewSeq = useRef(0);
  const firstRun = useRef(true);

  const [confirmQueue, setConfirmQueue] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [modalPreview, setModalPreview] = useState<AudiencePreview | null>(null);

  async function loadPreview(forArea: string): Promise<AudiencePreview | null> {
    const seq = ++previewSeq.current;
    setPreviewLoading(true);
    setPreviewError(null);
    const res = await previewAudienceAction(forArea || null);
    if (seq !== previewSeq.current) return null; // a newer request superseded this one
    setPreviewLoading(false);
    if (res.ok) {
      setPreview(res.data);
      return res.data;
    }
    setPreviewError(res.error);
    return null;
  }

  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      if (initialPreview) return;
    }
    void loadPreview(areaId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [areaId]);

  const run = (kind: Exclude<Busy, null>, fn: () => Promise<void>) => {
    setError(null);
    setBusy(kind);
    startTransition(async () => {
      try {
        await fn();
      } finally {
        setBusy(null);
      }
    });
  };

  const save = () =>
    run("save", async () => {
      const res = await updateCampaignAction(campaign.id, { subject, bodyText: body, targetAreaId: areaId || null });
      if (res.ok) {
        setSaved({ subject: subject.trim(), body: body.trim(), areaId });
        toast.success("Draft saved");
      } else setError(res.error);
    });

  const sendTest = () =>
    run("test", async () => {
      const res = await sendTestAction(campaign.id);
      if (res.ok) toast.success("Test email sent", `Sent to ${res.data.email}. Check your inbox (and spam).`);
      else {
        setError(res.error);
        toast.error("Test email not sent", res.error);
      }
    });

  const openQueue = async () => {
    setError(null);
    setModalPreview(null);
    setConfirmQueue(true);
    // Re-count right now so the dialog states the exact number that will be queued.
    const fresh = await loadPreview(saved.areaId);
    setModalPreview(fresh);
  };

  const queue = () =>
    run("queue", async () => {
      const res = await queueCampaignAction(campaign.id);
      if (res.ok) {
        setConfirmQueue(false);
        toast.success("Campaign queued", `${res.data.recipientCount} ${res.data.recipientCount === 1 ? "email" : "emails"} will be sent in batches.`);
        router.refresh();
      } else {
        setConfirmQueue(false);
        setError(res.error);
      }
    });

  const cancel = () =>
    run("cancel", async () => {
      const res = await cancelCampaignAction(campaign.id);
      if (res.ok) {
        setConfirmCancel(false);
        toast.success("Campaign cancelled");
        router.refresh();
      } else {
        setConfirmCancel(false);
        setError(res.error);
      }
    });

  const total = preview?.total ?? null;
  const queueBlocked = dirty || !mailingAddressSet || previewLoading || total === 0 || total === null || busy !== null;
  const bodyLen = body.length;
  const exactCount = modalPreview?.total ?? null;

  return (
    <div className="space-y-5 text-sm">
      {!mailingAddressSet ? (
        <div role="note" className="rounded-xl bg-amber-soft/45 px-3.5 py-2.5 text-xs font-medium text-amber-950" data-testid="no-mailing-address">
          Add your organization&apos;s mailing address in{" "}
          <Link href="/admin/settings" className="underline">
            Settings
          </Link>{" "}
          before sending. It is required in every marketing email footer, so queueing is blocked until it is set. You can
          still save drafts and send yourself a test.
        </div>
      ) : null}

      <Field label="Subject" hint={`${subject.length}/${SUBJECT_MAX}`}>
        <Input value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={SUBJECT_MAX} />
      </Field>

      <Field
        label="Message"
        hint={
          <>
            Plain text only. Links are made clickable automatically and HTML is not supported. An unsubscribe link and
            your mailing address are added to the footer for you.{" "}
            <span className={cn("tabular-nums", bodyLen > BODY_MAX * 0.95 && "font-semibold text-rose-700")} data-testid="body-counter">
              {bodyLen.toLocaleString()}/{BODY_MAX.toLocaleString()} characters
            </span>
          </>
        }
      >
        <Textarea value={body} onChange={(e) => setBody(e.target.value)} rows={14} maxLength={BODY_MAX} />
      </Field>

      <Field label="Audience">
        <Select value={areaId} onChange={(e) => setAreaId(e.target.value)} data-testid="audience-select">
          <option value="">All opted-in families</option>
          {areas.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
              {a.isActive ? "" : " (inactive)"}
            </option>
          ))}
        </Select>
      </Field>

      <div className="rounded-2xl border border-line bg-alabaster/60 p-4" data-testid="audience-preview" aria-live="polite">
        <p className="text-xs font-semibold uppercase tracking-wider text-stone-400">Recipients right now</p>
        {previewError ? (
          <p role="alert" className="mt-1 text-xs font-medium text-rose-900">
            {previewError}
          </p>
        ) : preview ? (
          <>
            <p className={cn("mt-1 text-2xl font-bold text-charcoal", previewLoading && "opacity-50")}>
              {preview.total.toLocaleString()}{" "}
              <span className="text-sm font-medium text-stone-500">
                {preview.total === 1 ? "person" : "people"} ({audienceLabel(areas.find((a) => a.id === areaId)?.name ?? null).toLowerCase()})
              </span>
            </p>
            {preview.byArea.length > 0 ? (
              <ul className={cn("mt-3 grid gap-x-6 gap-y-1 text-xs text-stone-600 sm:grid-cols-2", previewLoading && "opacity-50")}>
                {preview.byArea.map((a) => (
                  <li key={a.areaId} className="flex justify-between gap-3">
                    <span className={cn(a.areaId === areaId && "font-semibold text-charcoal")}>{a.name}</span>
                    <span className="tabular-nums">{a.count.toLocaleString()}</span>
                  </li>
                ))}
              </ul>
            ) : null}
            <p className="mt-3 text-xs text-stone-500">
              Counts people who are opted in, verified and not bounced. Per-area numbers overlap: someone who chose
              several areas appears in each. The final list is fixed when you queue.
            </p>
          </>
        ) : (
          <p className="mt-1 text-xs text-stone-500">Counting...</p>
        )}
      </div>

      {error ? (
        <p role="alert" className="rounded-xl bg-coral/25 px-3.5 py-2.5 text-xs font-medium text-rose-900">
          {error}
        </p>
      ) : null}
      {dirty ? (
        <p className="text-xs text-stone-500">You have unsaved changes. Save the draft before sending a test or queueing.</p>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <Button variant="danger" onClick={() => setConfirmCancel(true)} disabled={busy !== null}>
          Cancel campaign
        </Button>
        <div className="flex flex-wrap justify-end gap-2.5">
          <Button variant="secondary" onClick={save} disabled={!dirty || busy !== null}>
            {busy === "save" ? "Saving..." : "Save draft"}
          </Button>
          <Button variant="secondary" onClick={sendTest} disabled={dirty || busy !== null}>
            {busy === "test" ? "Sending test..." : "Send test to me"}
          </Button>
          <Button onClick={openQueue} disabled={queueBlocked}>
            Queue for sending
          </Button>
        </div>
      </div>

      <Modal
        open={confirmQueue}
        onClose={() => setConfirmQueue(false)}
        title="Queue this campaign?"
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmQueue(false)} disabled={busy === "queue"}>
              Go back
            </Button>
            <Button onClick={queue} disabled={busy !== null || exactCount === null || exactCount === 0}>
              {busy === "queue" ? "Queueing..." : exactCount ? `Queue ${exactCount.toLocaleString()} ${exactCount === 1 ? "email" : "emails"}` : "Queue"}
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-sm text-stone-700">
          {exactCount === null ? (
            <p>Counting recipients...</p>
          ) : (
            <p>
              <span className="font-semibold text-charcoal">&ldquo;{saved.subject}&rdquo;</span> will be sent to{" "}
              <span className="font-bold text-charcoal">
                {exactCount.toLocaleString()} {exactCount === 1 ? "person" : "people"}
              </span>{" "}
              ({audienceLabel(areas.find((a) => a.id === saved.areaId)?.name ?? null).toLowerCase()}).
            </p>
          )}
          <p className="rounded-xl bg-amber-soft/45 px-3.5 py-2.5 text-xs font-medium text-amber-950">
            Once queued, the subject, message and audience cannot be edited. You can still cancel while it is queued:
            emails not yet sent are skipped, but emails already delivered cannot be recalled.
          </p>
        </div>
      </Modal>

      <Modal
        open={confirmCancel}
        onClose={() => setConfirmCancel(false)}
        title="Cancel this campaign?"
        description="The draft is kept for reference but can no longer be edited or sent."
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmCancel(false)} disabled={busy === "cancel"}>
              Keep draft
            </Button>
            <Button variant="danger" onClick={cancel} disabled={busy !== null}>
              {busy === "cancel" ? "Cancelling..." : "Cancel campaign"}
            </Button>
          </>
        }
      >
        <p className="text-sm text-stone-600">Nothing has been sent, so no one is affected.</p>
      </Modal>
    </div>
  );
}
