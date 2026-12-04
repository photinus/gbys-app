"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { requestFeeHelpAction, withdrawFeeHelpAction } from "@/app/(portal)/registrations/actions";
import { Button, Field, Modal, Textarea, useToast } from "@/components/ui";
import { familyRequestMessage, type RequestStatus } from "@/lib/scholarship-rules";

type FeeHelpState = { id: string; status: Extract<RequestStatus, "pending" | "declined"> } | null;

/**
 * "Need help with the fee?" for a family with a balance due. Quiet by design: a text link, an
 * optional note, and neutral messages. Families never see the word "scholarship": staff see
 * the request on the roster, and an approved request simply shows "Nothing due".
 * Pay now stays available the whole time; paying closes any waiting request.
 */
export function FeeHelp({
  registrationId,
  canRequest,
  feeHelp,
}: {
  registrationId: string;
  canRequest: boolean;
  feeHelp: FeeHelpState;
}) {
  const router = useRouter();
  const toast = useToast();
  const [request, setRequest] = useState<FeeHelpState>(feeHelp);
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  // Follow the server after a refresh (e.g. staff answered while the page was open).
  useEffect(() => {
    setRequest(feeHelp);
  }, [feeHelp?.id, feeHelp?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  function send() {
    setError(null);
    startTransition(async () => {
      const res = await requestFeeHelpAction(registrationId, note);
      if (res.ok) {
        setRequest({ id: res.data.requestId, status: "pending" });
        setOpen(false);
        setNote("");
        toast.success("Request sent", "The program will follow up.");
        router.refresh();
      } else setError(res.error);
    });
  }

  function withdraw() {
    if (!request) return;
    setError(null);
    startTransition(async () => {
      const res = await withdrawFeeHelpAction(request.id);
      if (res.ok) {
        setRequest(null);
        router.refresh();
      } else setError(res.error);
    });
  }

  const message = familyRequestMessage(request?.status ?? null);
  const showAsk = canRequest && request?.status !== "pending";
  if (!message && !showAsk) return null;

  return (
    <div className="flex min-w-0 flex-col items-start gap-1" data-testid="fee-help">
      {message ? (
        <p className="text-xs text-stone-500" data-testid="fee-help-status">
          {message}
        </p>
      ) : null}
      {request?.status === "pending" ? (
        <button
          type="button"
          onClick={withdraw}
          disabled={pending}
          className="text-xs font-semibold text-stone-600 underline underline-offset-2 hover:text-charcoal disabled:opacity-60"
        >
          {pending ? "Cancelling..." : "Cancel request"}
        </button>
      ) : null}
      {showAsk ? (
        <button
          type="button"
          onClick={() => {
            setError(null);
            setOpen(true);
          }}
          className="text-xs font-semibold text-indigo-700 underline underline-offset-2 hover:text-indigo-900"
          data-testid="fee-help-open"
        >
          {request?.status === "declined" ? "Ask again" : "Need help with the fee?"}
        </button>
      ) : null}
      {error && !open ? (
        <span role="alert" className="break-words text-xs font-medium text-rose-800">
          {error}
        </span>
      ) : null}

      <Modal
        open={open}
        onClose={() => !pending && setOpen(false)}
        title="Need help with the fee?"
        description="Tell the program a little if you would like. They will follow up with you."
      >
        <div className="space-y-4">
          <Field label="Anything you would like the program to know (optional)">
            <Textarea
              rows={4}
              maxLength={1000}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              disabled={pending}
              data-testid="fee-help-note"
            />
          </Field>
          <p className="text-xs text-stone-500">
            Only the program&apos;s administrators see this. You can still pay at any time, and a payment closes the request.
          </p>
          {error ? (
            <p role="alert" className="text-xs font-medium text-rose-800">
              {error}
            </p>
          ) : null}
          <div className="flex items-center justify-end gap-2.5">
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
              Not now
            </Button>
            <Button onClick={send} disabled={pending} data-testid="fee-help-send">
              {pending ? "Sending..." : "Send request"}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
