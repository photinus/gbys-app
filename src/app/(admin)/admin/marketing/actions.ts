"use server";

import { revalidatePath } from "next/cache";
import { runAction, type ActionResult } from "@/lib/dal/context";
import {
  cancelCampaign,
  createCampaign,
  previewRecipientCount,
  queueCampaign,
  updateCampaign,
  type AudiencePreview,
} from "@/lib/dal/marketing-campaigns";
import { sendCampaignTestEmail } from "@/lib/dal/marketing-delivery";

// Authorization (board only, canSendMarketing) is enforced inside the DAL; inputs are validated
// with zod there. Every action returns an ActionResult (DalError / ZodError become friendly text).

const str = (fd: FormData, key: string) => {
  const v = fd.get(key);
  return typeof v === "string" ? v : "";
};

function revalidateCampaign(id: string) {
  revalidatePath("/admin/marketing");
  revalidatePath(`/admin/marketing/${id}`);
}

export async function createCampaignAction(
  _prev: ActionResult<{ id: string }> | null,
  formData: FormData
): Promise<ActionResult<{ id: string }>> {
  const res = await runAction((ctx) =>
    createCampaign(ctx, {
      subject: str(formData, "subject"),
      bodyText: str(formData, "bodyText"),
      targetAreaId: str(formData, "targetAreaId") || null,
    })
  );
  if (res.ok) revalidatePath("/admin/marketing");
  return res;
}

export async function updateCampaignAction(
  id: string,
  input: { subject: string; bodyText: string; targetAreaId: string | null }
): Promise<ActionResult> {
  const res = await runAction(async (ctx) => {
    await updateCampaign(ctx, id, input);
  });
  if (res.ok) revalidateCampaign(id);
  return res;
}

/** Live recipient count for the audience select (null = everyone opted in). */
export async function previewAudienceAction(areaId: string | null): Promise<ActionResult<AudiencePreview>> {
  return runAction((ctx) => previewRecipientCount(ctx, areaId || null));
}

export async function sendTestAction(id: string): Promise<ActionResult<{ email: string }>> {
  const res = await runAction((ctx) => sendCampaignTestEmail(ctx, id));
  if (res.ok) revalidatePath(`/admin/marketing/${id}`);
  return res;
}

export async function queueCampaignAction(id: string): Promise<ActionResult<{ recipientCount: number }>> {
  const res = await runAction((ctx) => queueCampaign(ctx, id));
  if (res.ok) revalidateCampaign(id);
  return res;
}

export async function cancelCampaignAction(id: string): Promise<ActionResult> {
  const res = await runAction(async (ctx) => {
    await cancelCampaign(ctx, id);
  });
  if (res.ok) revalidateCampaign(id);
  return res;
}
