"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { PhotoAvatar } from "@/components/photos/photo-avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { FormError } from "@/components/household/form-error";
import { useActionForm } from "@/components/household/use-action-form";
import type { RosterRow } from "@/lib/dal/rosters";
import { formatCents, formatDate, formatDateTime } from "@/lib/format";
import { formatPhone } from "@/lib/validation/household";
import { dollarsToCents, OFFLINE_METHOD_LABELS, OFFLINE_METHODS, type RosterFilter } from "@/lib/validation/rosters";
import { cn } from "@/lib/utils";
import {
  cancelRegistrationAction,
  decideScholarshipAction,
  recordPaymentAction,
  refundRegistrationAction,
  voidPaymentAction,
} from "@/app/(portal)/programs/[slug]/seasons/[seasonId]/registrations/actions";
import { PaymentBadge } from "./payment-badge";

const FILTERS: { id: RosterFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "unpaid", label: "Unpaid" },
  { id: "paid", label: "Paid" },
  { id: "cancelled", label: "Cancelled" },
  { id: "requests", label: "Requests" },
];

/** Card payments taken in the app with a refundable balance left. */
function canRefund(r: RosterRow): boolean {
  return (
    r.paymentMethod === "stripe" &&
    r.paymentStatus === "paid" &&
    (r.amountPaidCents ?? 0) - r.refundedCents > 0
  );
}

/** Fully refunded, yet still a live registration: on the roster, team and emergency sheet. */
function refundedStillLive(r: RosterRow): boolean {
  return !r.cancelledAt && r.paymentStatus === "refunded";
}

type Dialog = { kind: "pay" | "cancel" | "void" | "refund" | "scholarship"; row: RosterRow } | null;

export function RosterTable({
  rows,
  filter,
  basePath,
  canManage,
  isBoard,
  requestCount = 0,
}: {
  rows: RosterRow[];
  filter: RosterFilter;
  basePath: string;
  canManage: boolean;
  isBoard: boolean;
  /** Scholarship requests waiting for an answer in this season. */
  requestCount?: number;
}) {
  const [dialog, setDialog] = useState<Dialog>(null);
  const close = () => setDialog(null);

  return (
    <>
      {requestCount > 0 && filter !== "requests" ? (
        <div
          className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-amber-soft/40 px-4 py-3 text-sm text-amber-950"
          data-testid="scholarship-requests-banner"
        >
          <span>
            {requestCount === 1 ? "1 scholarship request is" : `${requestCount} scholarship requests are`} waiting for a decision.
          </span>
          <Link href={`${basePath}?filter=requests`} className="font-semibold underline underline-offset-2">
            Review
          </Link>
        </div>
      ) : null}
      <div className="flex flex-wrap gap-2 pb-4" role="tablist" aria-label="Filter registrations">
        {FILTERS.filter((f) => f.id !== "requests" || requestCount > 0 || filter === "requests").map((f) => (
          <Link
            key={f.id}
            role="tab"
            aria-selected={filter === f.id}
            href={f.id === "all" ? basePath : `${basePath}?filter=${f.id}`}
            className={cn(
              "rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors",
              filter === f.id ? "bg-charcoal text-white" : "bg-alabaster text-stone-600 hover:text-charcoal"
            )}
          >
            {f.label}
            {f.id === "requests" && requestCount > 0 ? ` (${requestCount})` : ""}
          </Link>
        ))}
      </div>

      {rows.length === 0 ? (
        <EmptyState title="No registrations here" description="Nothing matches this filter yet." />
      ) : (
        <Table className="min-w-[980px]">
          <THead>
            <tr>
              <TH>Athlete</TH>
              <TH>Guardian</TH>
              <TH>Answers</TH>
              <TH>Payment</TH>
              <TH>Waiver</TH>
              {canManage ? <TH className="text-right">Actions</TH> : null}
            </tr>
          </THead>
          <TBody>
            {rows.map((r) => (
              <TR key={r.registrationId} className="align-top">
                <TD>
                  <div className="flex items-center gap-3">
                    <PhotoAvatar name={r.athleteName} src={r.photoUrl} size="sm" />
                    <div className="min-w-0">
                      <div className="font-semibold text-charcoal">{r.athleteName}</div>
                      <div className="text-xs text-stone-500">{r.age !== null ? `Age ${r.age}` : ""}</div>
                    </div>
                  </div>
                  {r.scholarshipRequest ? (
                    <div className="mt-1" data-testid="scholarship-requested">
                      <Badge tone="info">Scholarship requested</Badge>
                      {canManage ? (
                        <div className="mt-1.5">
                          <Button size="sm" variant="secondary" onClick={() => setDialog({ kind: "scholarship", row: r })}>
                            Review request
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                  {refundedStillLive(r) ? (
                    <div className="mt-1" data-testid="refunded-still-live">
                      <Badge tone="warning">Refunded, still on roster</Badge>
                      {canManage ? (
                        <div className="mt-1.5">
                          <Button size="sm" variant="secondary" onClick={() => setDialog({ kind: "cancel", row: r })}>
                            Cancel registration
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                  {r.cancelledAt ? (
                    <div className="mt-1">
                      <Badge tone="danger">Cancelled {formatDate(r.cancelledAt)}</Badge>
                      {r.cancellationReason ? (
                        <div className="mt-1 text-xs text-stone-500">{r.cancellationReason}</div>
                      ) : null}
                    </div>
                  ) : null}
                </TD>
                <TD>
                  <div className="text-charcoal">{r.guardianName}</div>
                  <a href={`mailto:${r.guardianEmail}`} className="block text-xs text-stone-500 hover:underline">
                    {r.guardianEmail}
                  </a>
                  {r.guardianPhone ? (
                    <a href={`tel:${r.guardianPhone}`} className="block text-xs text-stone-500 hover:underline">
                      {formatPhone(r.guardianPhone)}
                    </a>
                  ) : null}
                </TD>
                <TD className="max-w-[240px]">
                  {r.answers.length === 0 ? (
                    <span className="text-xs text-stone-400">None</span>
                  ) : (
                    <dl className="space-y-0.5 text-xs">
                      {r.answers.map((a) => (
                        <div key={a.label}>
                          <dt className="inline text-stone-500">{a.label}: </dt>
                          <dd className="inline text-charcoal">{a.value}</dd>
                        </div>
                      ))}
                    </dl>
                  )}
                </TD>
                <TD>
                  <div className="flex flex-wrap gap-1">
                    <PaymentBadge status={r.paymentStatus} />
                    {r.disputedAt ? <Badge tone="danger">Disputed</Badge> : null}
                  </div>
                  <div className="mt-1 text-xs text-stone-500">
                    {r.paymentMethod ? `${OFFLINE_METHOD_LABELS[r.paymentMethod as keyof typeof OFFLINE_METHOD_LABELS] ?? "Online"}` : ""}
                    {r.amountPaidCents !== null && (r.paymentStatus === "paid" || r.paymentStatus === "refunded")
                      ? ` · ${formatCents(r.amountPaidCents)}`
                      : ` · fee ${formatCents(r.feeCents)}`}
                  </div>
                  {r.refundedCents > 0 ? (
                    <div className="text-xs font-medium text-rose-800" data-testid="refunded-amount">
                      Refunded {formatCents(r.refundedCents)}
                    </div>
                  ) : null}
                  {r.reference ? <div className="text-xs text-stone-500">{r.reference}</div> : null}
                  {r.paidAt ? <div className="text-xs text-stone-400">{formatDate(r.paidAt)}</div> : null}
                </TD>
                <TD>
                  {r.waiver ? (
                    <>
                      <Badge tone="success">Signed {r.waiver.version}</Badge>
                      <div className="mt-1 text-xs text-stone-400">{formatDateTime(r.waiver.signedAt)}</div>
                    </>
                  ) : (
                    <Badge tone="warning">Not on file</Badge>
                  )}
                </TD>
                {canManage ? (
                  <TD className="text-right">
                    <div className="flex flex-wrap justify-end gap-1.5">
                      {canRefund(r) ? (
                        <Button size="sm" variant="secondary" onClick={() => setDialog({ kind: "refund", row: r })}>
                          Refund
                        </Button>
                      ) : null}
                      {r.cancelledAt ? null : (
                        <>
                        {r.paymentStatus === "unpaid" ? (
                          <Button size="sm" onClick={() => setDialog({ kind: "pay", row: r })}>
                            Record payment
                          </Button>
                        ) : null}
                        {isBoard &&
                        r.paymentMethod &&
                        r.paymentMethod !== "stripe" &&
                        (r.paymentStatus === "paid" || r.paymentStatus === "waived_scholarship") ? (
                          <Button size="sm" variant="secondary" onClick={() => setDialog({ kind: "void", row: r })}>
                            Void payment
                          </Button>
                        ) : null}
                        <Button size="sm" variant="ghost" onClick={() => setDialog({ kind: "cancel", row: r })}>
                          Cancel
                        </Button>
                        </>
                      )}
                    </div>
                  </TD>
                ) : null}
              </TR>
            ))}
          </TBody>
        </Table>
      )}

      <Modal
        open={dialog?.kind === "pay"}
        onClose={close}
        title="Record payment"
        description={dialog ? `${dialog.row.athleteName} · fee ${formatCents(dialog.row.feeCents)}` : undefined}
      >
        {dialog?.kind === "pay" ? <PayForm row={dialog.row} basePath={basePath} onDone={close} /> : null}
      </Modal>
      <Modal
        open={dialog?.kind === "cancel"}
        onClose={close}
        title="Cancel registration"
        description={dialog?.row.athleteName}
      >
        {dialog?.kind === "cancel" ? <CancelForm row={dialog.row} basePath={basePath} onDone={close} /> : null}
      </Modal>
      <Modal
        open={dialog?.kind === "refund"}
        onClose={close}
        title="Refund payment"
        description={dialog ? `${dialog.row.athleteName} · paid ${formatCents(dialog.row.amountPaidCents ?? 0)}` : undefined}
      >
        {dialog?.kind === "refund" ? <RefundForm row={dialog.row} basePath={basePath} onDone={close} /> : null}
      </Modal>
      <Modal
        open={dialog?.kind === "scholarship"}
        onClose={close}
        title="Scholarship request"
        description={dialog ? `${dialog.row.athleteName} · fee ${formatCents(dialog.row.feeCents)}` : undefined}
      >
        {dialog?.kind === "scholarship" ? <ScholarshipForm row={dialog.row} basePath={basePath} onDone={close} /> : null}
      </Modal>
      <Modal
        open={dialog?.kind === "void"}
        onClose={close}
        title="Void payment"
        description={dialog?.row.athleteName}
      >
        {dialog?.kind === "void" ? <VoidForm row={dialog.row} basePath={basePath} onDone={close} /> : null}
      </Modal>
    </>
  );
}

function PayForm({ row, basePath, onDone }: { row: RosterRow; basePath: string; onDone: () => void }) {
  const toast = useToast();
  const router = useRouter();
  const { state, pending, onSubmit } = useActionForm(recordPaymentAction);
  const [method, setMethod] = useState<string>("cash");

  useEffect(() => {
    if (state?.ok) {
      toast.success("Payment recorded");
      router.refresh();
      onDone();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  return (
    <form onSubmit={onSubmit} className="space-y-4" aria-busy={pending}>
      <input type="hidden" name="registrationId" value={row.registrationId} />
      <input type="hidden" name="path" value={basePath} />
      <Field label="Method">
        <Select name="method" value={method} onChange={(e) => setMethod(e.target.value)} disabled={pending}>
          {OFFLINE_METHODS.map((m) => (
            <option key={m} value={m}>
              {OFFLINE_METHOD_LABELS[m]}
            </option>
          ))}
        </Select>
      </Field>
      {method !== "scholarship" ? (
        <Field label="Amount received ($)" hint={`Must equal the fee of ${formatCents(row.feeCents)}.`}>
          <Input
            name="amount"
            inputMode="decimal"
            defaultValue={(row.feeCents / 100).toFixed(2)}
            disabled={pending}
            required
          />
        </Field>
      ) : null}
      <Field
        label={method === "check" ? "Check number" : method === "scholarship" ? "Scholarship note" : "Note (optional)"}
      >
        <Input name="reference" maxLength={200} disabled={pending} required={method !== "cash"} />
      </Field>
      <FormError state={state} />
      <div className="flex items-center justify-end gap-2.5">
        <Button variant="ghost" onClick={onDone} disabled={pending}>
          Close
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving..." : "Record payment"}
        </Button>
      </div>
    </form>
  );
}

function CancelForm({ row, basePath, onDone }: { row: RosterRow; basePath: string; onDone: () => void }) {
  const toast = useToast();
  const router = useRouter();
  const { state, pending, onSubmit } = useActionForm(cancelRegistrationAction);

  useEffect(() => {
    if (state?.ok) {
      if (state.data.warning) toast.error("Registration cancelled", state.data.warning);
      else toast.success("Registration cancelled");
      router.refresh();
      onDone();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  const refunded = row.paymentStatus === "refunded";
  const paid = row.paymentStatus !== "unpaid" && !refunded;
  return (
    <form onSubmit={onSubmit} className="space-y-4" aria-busy={pending}>
      <input type="hidden" name="registrationId" value={row.registrationId} />
      <input type="hidden" name="path" value={basePath} />
      {refunded ? (
        <p className="rounded-xl bg-alabaster px-3.5 py-2.5 text-xs font-medium text-stone-700">
          This payment was already refunded. Cancelling removes {row.athleteName} from the roster, their team and the emergency sheet.
        </p>
      ) : null}
      {paid ? (
        <p className="rounded-xl bg-amber-soft/40 px-3.5 py-2.5 text-xs font-medium text-amber-950">
          {row.paymentMethod === "stripe"
            ? "This registration was paid by card. Cancelling does not refund it; use Refund on the roster to return the money."
            : "This registration was paid offline. Cancelling does not return the money; refund the family outside the app."}
        </p>
      ) : null}
      <Field label="Reason">
        <Textarea name="reason" rows={3} maxLength={500} required disabled={pending} defaultValue={refunded ? "Refunded in full" : undefined} />
      </Field>
      <FormError state={state} />
      <div className="flex items-center justify-end gap-2.5">
        <Button variant="ghost" onClick={onDone} disabled={pending}>
          Keep registration
        </Button>
        <Button type="submit" variant="danger" disabled={pending}>
          {pending ? "Cancelling..." : "Cancel registration"}
        </Button>
      </div>
    </form>
  );
}

function VoidForm({ row, basePath, onDone }: { row: RosterRow; basePath: string; onDone: () => void }) {
  const toast = useToast();
  const router = useRouter();
  const { state, pending, onSubmit } = useActionForm(voidPaymentAction);

  useEffect(() => {
    if (state?.ok) {
      toast.success("Payment voided", "The registration is unpaid again.");
      router.refresh();
      onDone();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  return (
    <form onSubmit={onSubmit} className="space-y-4" aria-busy={pending}>
      <input type="hidden" name="registrationId" value={row.registrationId} />
      <input type="hidden" name="path" value={basePath} />
      <p className="text-xs text-stone-500">
        Returns this registration to unpaid. The previous payment details are kept in the audit log.
      </p>
      <Field label="Reason">
        <Textarea name="reason" rows={3} maxLength={500} required disabled={pending} />
      </Field>
      <FormError state={state} />
      <div className="flex items-center justify-end gap-2.5">
        <Button variant="ghost" onClick={onDone} disabled={pending}>
          Close
        </Button>
        <Button type="submit" variant="danger" disabled={pending}>
          {pending ? "Voiding..." : "Void payment"}
        </Button>
      </div>
    </form>
  );
}

function RefundForm({ row, basePath, onDone }: { row: RosterRow; basePath: string; onDone: () => void }) {
  const toast = useToast();
  const router = useRouter();
  const { state, pending, onSubmit } = useActionForm(refundRegistrationAction);
  const remaining = (row.amountPaidCents ?? 0) - row.refundedCents;
  const [amount, setAmount] = useState((remaining / 100).toFixed(2));
  // Until staff touch the box, it follows the amount: on for a full refund, off for a partial one.
  const [cancelOverride, setCancelOverride] = useState<boolean | null>(null);
  const isFull = dollarsToCents(amount.trim()) === remaining;
  const cancelToo = cancelOverride ?? isFull;

  useEffect(() => {
    if (state?.ok) {
      const { cancelled, cancelError } = state.data;
      if (cancelError) toast.error("Refund submitted, but not cancelled", cancelError);
      else if (cancelled) toast.success("Refund submitted and registration cancelled", "The refund will appear here once Stripe confirms.");
      else toast.success("Refund submitted", "It will appear here once Stripe confirms.");
      router.refresh();
      onDone();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  return (
    <form onSubmit={onSubmit} className="space-y-4" aria-busy={pending}>
      <input type="hidden" name="registrationId" value={row.registrationId} />
      <input type="hidden" name="path" value={basePath} />
      <Field
        label="Refund amount ($)"
        hint={`Up to ${formatCents(remaining)}. Partial refunds are fine; any platform fee is returned proportionally.`}
      >
        <Input
          name="amount"
          inputMode="decimal"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          disabled={pending}
          required
        />
      </Field>
      <Field label="Reason (kept in the audit log)">
        <Textarea name="reason" rows={3} maxLength={500} required disabled={pending} />
      </Field>
      {row.cancelledAt ? null : (
        <label className="flex items-start gap-3 text-sm text-charcoal">
          <input
            type="checkbox"
            name="cancelToo"
            checked={cancelToo}
            onChange={(e) => setCancelOverride(e.target.checked)}
            disabled={pending}
            className="mt-0.5 h-4 w-4 shrink-0 accent-charcoal"
            data-testid="refund-cancel-too"
          />
          <span>
            Also cancel this registration
            <span className="mt-0.5 block text-xs text-stone-500">
              Removes {row.athleteName} from the roster, their team and the emergency sheet. Leave unchecked for a partial refund or if they are still taking part.
            </span>
          </span>
        </label>
      )}
      <FormError state={state} />
      <div className="flex items-center justify-end gap-2.5">
        <Button variant="ghost" onClick={onDone} disabled={pending}>
          Close
        </Button>
        <Button type="submit" variant="danger" disabled={pending}>
          {pending ? "Submitting..." : cancelToo && !row.cancelledAt ? "Refund and cancel" : "Refund"}
        </Button>
      </div>
    </form>
  );
}

function ScholarshipForm({ row, basePath, onDone }: { row: RosterRow; basePath: string; onDone: () => void }) {
  const toast = useToast();
  const router = useRouter();
  const { state, pending, onSubmit } = useActionForm(decideScholarshipAction);
  const formRef = useRef<HTMLFormElement>(null);
  const decisionRef = useRef<HTMLInputElement>(null);
  const req = row.scholarshipRequest;

  useEffect(() => {
    if (state?.ok) {
      if (state.data.decision === "approve") toast.success("Request approved", "The fee is waived and the family was emailed.");
      else toast.success("Request declined", "The family was told the fee is still due.");
      router.refresh();
      onDone();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  // The shared form hook reads a plain FormData, so the clicked button is passed through a hidden field.
  function decide(decision: "approve" | "decline") {
    if (decisionRef.current) decisionRef.current.value = decision;
    formRef.current?.requestSubmit();
  }

  if (!req) return <p className="text-sm text-stone-600">This request is no longer waiting.</p>;
  return (
    <form ref={formRef} onSubmit={onSubmit} className="space-y-4" aria-busy={pending}>
      <input type="hidden" name="requestId" value={req.id} />
      <input type="hidden" name="path" value={basePath} />
      <input type="hidden" name="decision" ref={decisionRef} defaultValue="approve" />
      <div className="rounded-xl bg-alabaster px-3.5 py-3 text-sm">
        <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">
          From {row.guardianName} · {formatDate(req.requestedAt)}
        </p>
        <p className="mt-1 whitespace-pre-line break-words text-charcoal" data-testid="scholarship-family-note">
          {req.note ? req.note : "No note was added."}
        </p>
      </div>
      <p className="text-xs text-stone-500">
        Approving waives the full {formatCents(row.feeCents)} fee and emails the family a confirmation. Declining tells them
        the fee is still due. They can ask again.
      </p>
      <Field label="Note for the record (required to decline)" hint="Kept in the audit trail. The family does not see it.">
        <Textarea name="note" rows={3} maxLength={500} disabled={pending} />
      </Field>
      <FormError state={state} />
      <div className="flex items-center justify-end gap-2.5">
        <Button variant="ghost" onClick={onDone} disabled={pending}>
          Close
        </Button>
        <Button variant="secondary" onClick={() => decide("decline")} disabled={pending} data-testid="scholarship-decline">
          Decline
        </Button>
        <Button onClick={() => decide("approve")} disabled={pending} data-testid="scholarship-approve">
          {pending ? "Saving..." : "Approve"}
        </Button>
      </div>
    </form>
  );
}
