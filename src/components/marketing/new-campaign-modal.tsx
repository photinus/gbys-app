"use client";

import { Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button, Field, Input, Modal, Select, Textarea, useToast } from "@/components/ui";
import { createCampaignAction } from "@/app/(admin)/admin/marketing/actions";
import { FormError } from "@/components/household/form-error";
import { useActionForm } from "@/components/household/use-action-form";
import type { ServiceAreaRow } from "@/lib/dal/service-areas";
import { BODY_MAX, SUBJECT_MAX } from "@/lib/validation/marketing";

export function NewCampaignButton({ areas }: { areas: ServiceAreaRow[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>
        <Plus className="h-4 w-4" /> New campaign
      </Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="New campaign"
        description="Saved as a draft. You can edit it, send a test and preview the audience before queueing."
      >
        <NewCampaignForm areas={areas} onDone={() => setOpen(false)} />
      </Modal>
    </>
  );
}

function NewCampaignForm({ areas, onDone }: { areas: ServiceAreaRow[]; onDone: () => void }) {
  const toast = useToast();
  const router = useRouter();
  const { state, pending, onSubmit } = useActionForm(createCampaignAction);

  useEffect(() => {
    if (!state?.ok) return;
    toast.success("Draft created");
    onDone();
    router.push(`/admin/marketing/${state.data.id}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  return (
    <form onSubmit={onSubmit} className="space-y-4 text-sm">
      <Field label="Subject">
        <Input name="subject" required maxLength={SUBJECT_MAX} placeholder="Spring registration is open" />
      </Field>
      <Field label="Message" hint="Plain text. Links are made clickable automatically; HTML is not supported.">
        <Textarea name="bodyText" required rows={8} maxLength={BODY_MAX} />
      </Field>
      <Field label="Audience">
        <Select name="targetAreaId" defaultValue="">
          <option value="">All opted-in families</option>
          {areas.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </Select>
      </Field>
      <FormError state={state} />
      <div className="flex justify-end gap-2.5 pt-1">
        <Button variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? "Creating..." : "Create draft"}
        </Button>
      </div>
    </form>
  );
}
