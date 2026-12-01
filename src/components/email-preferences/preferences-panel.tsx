"use client";

import Link from "next/link";
import { startTransition, useActionState, useState, type FormEvent } from "react";
import { Button } from "@/components/ui";
import type { ActionResult } from "@/lib/dal/context";
import type { TokenPreferencesView } from "@/lib/dal/email-preferences";

type Saved = { kind: "unsubscribed" | "saved" };
type Action = (prev: ActionResult<Saved> | null, formData: FormData) => Promise<ActionResult<Saved>>;

function ErrorNote({ state }: { state: ActionResult<Saved> | null }) {
  if (!state || state.ok) return null;
  return (
    <p role="alert" className="rounded-xl bg-coral/25 px-3.5 py-2.5 text-xs font-medium text-rose-900">
      {state.error}
    </p>
  );
}

function submitVia(formAction: (fd: FormData) => void) {
  return (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    startTransition(() => formAction(fd));
  };
}

export function PreferencesPanel({
  token,
  view,
  unsubscribeAction,
  saveAreasAction,
}: {
  token: string;
  view: TokenPreferencesView;
  unsubscribeAction: Action;
  saveAreasAction: Action;
}) {
  const [unsubState, unsubFormAction, unsubPending] = useActionState(unsubscribeAction, null);
  const [saveState, saveFormAction, savePending] = useActionState(saveAreasAction, null);
  const [scope, setScope] = useState<"all" | "selected">(view.allAreas ? "all" : "selected");

  const justUnsubscribed = unsubState?.ok === true;

  if (justUnsubscribed || !view.marketingOptIn) {
    return (
      <div role="status">
        <h1 className="text-2xl font-bold tracking-tight text-charcoal">
          {justUnsubscribed ? "You've been unsubscribed" : "You're unsubscribed"}
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-stone-600">
          {view.maskedEmail} will no longer receive marketing email from Gold Beach Youth Sports. You may still get
          messages about your account, registrations and teams.
        </p>
        <p className="mt-3 text-sm leading-relaxed text-stone-600">
          Changed your mind? Sign in and turn marketing email back on from your profile on the{" "}
          <Link href="/household" className="font-semibold text-charcoal underline underline-offset-2">
            household page
          </Link>
          . This link cannot resubscribe you.
        </p>
      </div>
    );
  }

  return (
    <div>
      <h1 className="text-2xl font-bold tracking-tight text-charcoal">Email preferences</h1>
      <p className="mt-2 text-sm leading-relaxed text-stone-600">
        Marketing email from Gold Beach Youth Sports to <span className="font-semibold text-charcoal">{view.maskedEmail}</span>.
      </p>

      <form onSubmit={submitVia(unsubFormAction)} className="mt-6 space-y-3">
        <input type="hidden" name="token" value={token} />
        <Button type="submit" disabled={unsubPending} className="w-full sm:w-auto">
          {unsubPending ? "Unsubscribing…" : "Unsubscribe from all GBYS marketing email"}
        </Button>
        <ErrorNote state={unsubState} />
      </form>

      {view.areas.length > 0 ? (
        <form onSubmit={submitVia(saveFormAction)} className="mt-8 space-y-4 border-t border-line/80 pt-6">
          <input type="hidden" name="token" value={token} />
          <fieldset className="space-y-3">
            <legend className="text-sm font-semibold text-charcoal">Or choose what you hear about</legend>
            <label className="flex items-center gap-2.5 text-sm text-stone-700">
              <input
                type="radio"
                name="scope"
                value="all"
                checked={scope === "all"}
                onChange={() => setScope("all")}
                className="h-4 w-4 accent-charcoal"
              />
              All areas
            </label>
            <label className="flex items-center gap-2.5 text-sm text-stone-700">
              <input
                type="radio"
                name="scope"
                value="selected"
                checked={scope === "selected"}
                onChange={() => setScope("selected")}
                className="h-4 w-4 accent-charcoal"
              />
              Only these areas
            </label>
            <div className="space-y-2 pl-6">
              {view.areas.map((a) => (
                <label key={a.id} className="flex items-center gap-2.5 text-sm text-stone-700">
                  <input
                    type="checkbox"
                    name="areaId"
                    value={a.id}
                    defaultChecked={view.areaIds.includes(a.id)}
                    disabled={scope !== "selected"}
                    className="h-4 w-4 accent-charcoal"
                  />
                  {a.name}
                </label>
              ))}
            </div>
          </fieldset>
          <Button type="submit" variant="secondary" disabled={savePending}>
            {savePending ? "Saving…" : "Save preferences"}
          </Button>
          <ErrorNote state={saveState} />
          {saveState?.ok ? (
            <p role="status" className="rounded-xl bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-900">
              Your preferences were saved.
            </p>
          ) : null}
        </form>
      ) : null}
    </div>
  );
}
