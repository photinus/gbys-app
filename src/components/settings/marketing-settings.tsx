"use client";

import { Plus } from "lucide-react";
import { useEffect, useRef, useState, useTransition } from "react";
import { Badge, Button, Field, Input, Textarea, useToast } from "@/components/ui";
import {
  createServiceAreaAction,
  saveMailingAddressAction,
  setServiceAreaActiveAction,
  updateServiceAreaAction,
} from "@/app/(admin)/admin/settings/actions";
import { FormError } from "@/components/household/form-error";
import { useActionForm } from "@/components/household/use-action-form";
import { slugify } from "@/components/programs/slugify";
import type { ServiceAreaRow } from "@/lib/dal/service-areas";

export function MailingAddressForm({ address }: { address: string | null }) {
  const toast = useToast();
  const { state, pending, onSubmit } = useActionForm(saveMailingAddressAction);
  useEffect(() => {
    if (state?.ok) toast.success(state.data.changed ? "Mailing address saved" : "No changes to save");
  }, [state, toast]);

  return (
    <form onSubmit={onSubmit} className="space-y-4 text-sm">
      <Field
        label="Mailing address"
        hint="Required by CAN-SPAM. It appears in the footer of every marketing email, and queueing a campaign is blocked until it is set. Use a real street address or PO box. Leave blank to clear it."
      >
        <Textarea
          name="mailingAddress"
          rows={3}
          maxLength={500}
          defaultValue={address ?? ""}
          placeholder={"Gold Beach Youth Sports\nPO Box 123\nGold Beach, OR 97444"}
        />
      </Field>
      {!address ? (
        <p role="note" className="rounded-xl bg-amber-soft/45 px-3.5 py-2.5 text-xs font-medium text-amber-950">
          Not set yet: marketing campaigns cannot be queued.
        </p>
      ) : null}
      <FormError state={state} />
      <div className="flex justify-end">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving..." : "Save mailing address"}
        </Button>
      </div>
    </form>
  );
}

export function ServiceAreasManager({ areas }: { areas: ServiceAreaRow[] }) {
  const nextOrder = areas.reduce((m, a) => Math.max(m, a.sortOrder), 0) + 1;
  return (
    <div className="space-y-5 text-sm">
      <p className="text-xs text-stone-500">
        Families choose which areas they want to hear about, and programs and seasons can be tagged with one. Areas are
        never deleted (that would orphan people&apos;s choices); deactivate one to retire it. The slug can&apos;t be
        changed after creation.
      </p>
      {areas.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-line bg-alabaster/50 px-4 py-6 text-center text-xs text-stone-500">
          No service areas yet. Add the first one below.
        </p>
      ) : (
        <ul className="divide-y divide-line-soft" data-testid="service-area-list">
          {areas.map((a) => (
            <AreaRow key={`${a.id}-${a.name}-${a.sortOrder}-${a.isActive}`} area={a} />
          ))}
        </ul>
      )}
      <AddAreaForm defaultOrder={nextOrder} />
    </div>
  );
}

function AreaRow({ area }: { area: ServiceAreaRow }) {
  const toast = useToast();
  const { state, pending, onSubmit } = useActionForm(updateServiceAreaAction);
  const [toggling, startToggle] = useTransition();
  const [toggleError, setToggleError] = useState<string | null>(null);

  useEffect(() => {
    if (state?.ok) toast.success("Area saved");
  }, [state, toast]);

  const toggle = () => {
    setToggleError(null);
    startToggle(async () => {
      const res = await setServiceAreaActiveAction(area.id, !area.isActive, { name: area.name, sortOrder: area.sortOrder });
      if (res.ok) toast.success(area.isActive ? "Area deactivated" : "Area reactivated");
      else setToggleError(res.error);
    });
  };

  return (
    <li className="space-y-2 py-3" data-testid="service-area-row">
      <form onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-[1fr_6rem_auto] sm:items-end">
        <input type="hidden" name="id" value={area.id} />
        <input type="hidden" name="isActive" value={String(area.isActive)} />
        <Field
          label={
            <span className="inline-flex flex-wrap items-center gap-2">
              Name <span className="font-mono text-[11px] font-normal text-stone-400">{area.slug}</span>
              {area.isActive ? null : <Badge tone="neutral">Inactive</Badge>}
            </span>
          }
        >
          <Input name="name" required maxLength={80} defaultValue={area.name} />
        </Field>
        <Field label="Order">
          <Input name="sortOrder" type="number" inputMode="numeric" min={0} max={1000} step={1} defaultValue={area.sortOrder} />
        </Field>
        <div className="flex gap-2">
          <Button type="submit" size="sm" variant="secondary" disabled={pending}>
            {pending ? "Saving..." : "Save"}
          </Button>
          <Button size="sm" variant={area.isActive ? "danger" : "secondary"} onClick={toggle} disabled={toggling}>
            {area.isActive ? "Deactivate" : "Reactivate"}
          </Button>
        </div>
      </form>
      <FormError state={state} />
      {toggleError ? (
        <p role="alert" className="rounded-xl bg-coral/25 px-3.5 py-2.5 text-xs font-medium text-rose-900">
          {toggleError}
        </p>
      ) : null}
    </li>
  );
}

function AddAreaForm({ defaultOrder }: { defaultOrder: number }) {
  const toast = useToast();
  const formRef = useRef<HTMLFormElement>(null);
  const { state, pending, onSubmit } = useActionForm(createServiceAreaAction);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);

  useEffect(() => {
    if (!state?.ok) return;
    toast.success("Service area added");
    formRef.current?.reset();
    setName("");
    setSlug("");
    setSlugTouched(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  return (
    <form ref={formRef} onSubmit={onSubmit} className="space-y-3 rounded-2xl bg-alabaster/60 p-4" data-testid="add-area-form">
      <h3 className="text-sm font-bold text-charcoal">Add a service area</h3>
      <div className="grid gap-3 sm:grid-cols-[1fr_1fr_6rem]">
        <Field label="Name">
          <Input
            name="name"
            required
            maxLength={80}
            placeholder="Gold Beach"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (!slugTouched) setSlug(slugify(e.target.value));
            }}
          />
        </Field>
        <Field label="Slug" hint="Lowercase, hyphens. Permanent.">
          <Input
            name="slug"
            required
            minLength={2}
            maxLength={60}
            placeholder="gold-beach"
            value={slug}
            onChange={(e) => {
              setSlugTouched(true);
              setSlug(e.target.value);
            }}
          />
        </Field>
        <Field label="Order">
          <Input name="sortOrder" type="number" inputMode="numeric" min={0} max={1000} step={1} defaultValue={defaultOrder} />
        </Field>
      </div>
      <FormError state={state} />
      <div className="flex justify-end">
        <Button type="submit" size="sm" disabled={pending}>
          <Plus className="h-4 w-4" /> {pending ? "Adding..." : "Add area"}
        </Button>
      </div>
    </form>
  );
}
