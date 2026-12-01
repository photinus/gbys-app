"use client";

import { useState, useTransition } from "react";
import { Button, Card, CardHeader, useToast } from "@/components/ui";
import { updateEmailPreferencesAction } from "@/app/(portal)/household/actions";
import { formatDate } from "@/lib/format";
import { FormError } from "./form-error";

export interface EmailPreferencesCardProps {
  prefs: {
    marketingOptIn: boolean;
    allAreas: boolean;
    areaIds: string[];
    consentedAt: string | null;
    unsubscribedAt: string | null;
    areas: { id: string; name: string }[];
  };
}

export function EmailPreferencesCard({ prefs }: EmailPreferencesCardProps) {
  const toast = useToast();
  const [pending, startTransition] = useTransition();
  const [optIn, setOptIn] = useState(prefs.marketingOptIn);
  const [allAreas, setAllAreas] = useState(prefs.allAreas);
  const [areaIds, setAreaIds] = useState<string[]>(prefs.areaIds);
  const [error, setError] = useState<string | null>(null);

  const areaError = optIn && !allAreas && areaIds.length === 0 ? "Choose at least one area, or choose all areas." : null;

  const status = prefs.marketingOptIn
    ? prefs.consentedAt
      ? `Subscribed since ${formatDate(prefs.consentedAt)}`
      : "Subscribed"
    : prefs.unsubscribedAt
      ? `Unsubscribed on ${formatDate(prefs.unsubscribedAt)}`
      : "Not subscribed";

  function toggleArea(id: string, checked: boolean) {
    setAreaIds((cur) => (checked ? [...new Set([...cur, id])] : cur.filter((x) => x !== id)));
  }

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (areaError) return;
    setError(null);
    startTransition(async () => {
      const res = await updateEmailPreferencesAction({
        marketingOptIn: optIn,
        allAreas,
        areaIds: optIn && !allAreas ? areaIds : [],
      });
      if (res.ok) toast.success("Email preferences saved");
      else setError(res.error);
    });
  }

  return (
    <Card>
      <CardHeader
        title="Email preferences"
        description="Optional news from GBYS. This only affects marketing emails."
      />
      <form onSubmit={onSubmit} className="space-y-4" data-testid="email-preferences">
        <p className="text-xs font-medium text-stone-500" data-testid="email-preferences-status">
          {status}
        </p>
        <label className="flex items-start gap-3 text-sm text-charcoal">
          <input
            type="checkbox"
            checked={optIn}
            onChange={(e) => setOptIn(e.target.checked)}
            className="mt-0.5 h-4 w-4 shrink-0 accent-charcoal"
          />
          <span>Email me news about new GBYS programs and events</span>
        </label>

        {optIn ? (
          <fieldset className="space-y-3 rounded-xl border border-line bg-alabaster/60 px-4 py-3">
            <legend className="px-1 text-xs font-semibold text-charcoal">Which areas?</legend>
            <label className="flex items-center gap-3 text-sm text-charcoal">
              <input
                type="radio"
                name="areaMode"
                checked={allAreas}
                onChange={() => setAllAreas(true)}
                className="h-4 w-4 shrink-0 accent-charcoal"
              />
              All areas
            </label>
            <label className="flex items-center gap-3 text-sm text-charcoal">
              <input
                type="radio"
                name="areaMode"
                checked={!allAreas}
                onChange={() => setAllAreas(false)}
                className="h-4 w-4 shrink-0 accent-charcoal"
              />
              Only these areas
            </label>
            {!allAreas ? (
              <div className="ml-7 space-y-2">
                {prefs.areas.map((a) => (
                  <label key={a.id} className="flex items-center gap-3 text-sm text-charcoal">
                    <input
                      type="checkbox"
                      checked={areaIds.includes(a.id)}
                      onChange={(e) => toggleArea(a.id, e.target.checked)}
                      className="h-4 w-4 shrink-0 accent-charcoal"
                    />
                    {a.name}
                  </label>
                ))}
                {areaError ? (
                  <p role="alert" className="text-xs font-medium text-rose-700">
                    {areaError}
                  </p>
                ) : null}
              </div>
            ) : null}
          </fieldset>
        ) : null}

        <p className="text-xs text-stone-500">
          This is optional and only affects marketing emails. You will still receive account, registration and
          volunteer emails. You can unsubscribe at any time.
        </p>
        <FormError state={error ? { ok: false, error } : null} />
        <div className="flex justify-end">
          <Button type="submit" disabled={pending || !!areaError}>
            {pending ? "Saving..." : "Save email preferences"}
          </Button>
        </div>
      </form>
    </Card>
  );
}
