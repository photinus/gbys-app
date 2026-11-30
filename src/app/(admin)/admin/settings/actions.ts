"use server";

import { revalidatePath } from "next/cache";
import { runAction, type ActionResult } from "@/lib/dal/context";
import { createServiceArea, deactivateServiceArea, updateServiceArea } from "@/lib/dal/service-areas";
import { removeLogo, setMailingAddress, updateOrgSettings, uploadLogo } from "@/lib/dal/settings";

// Authorization (board-only) is enforced inside the DAL; inputs are validated again there.
// Uploaded logos (<= 512 KB + multipart overhead) fit Next's default 1 MB server action body limit.

const str = (fd: FormData, key: string) => {
  const v = fd.get(key);
  return typeof v === "string" ? v : "";
};

function revalidateBranding() {
  revalidatePath("/", "layout"); // org name / logo appear on every page
}

export async function updateSettingsAction(
  _prev: ActionResult<unknown> | null,
  formData: FormData
): Promise<ActionResult<{ changed: string[] }>> {
  const section = str(formData, "section");
  const res = await runAction((ctx) =>
    updateOrgSettings(
      ctx,
      section === "valuation"
        ? {
            section: "valuation",
            inKindRateDollars: str(formData, "inKindRateDollars"),
            inKindRateSource: str(formData, "inKindRateSource"),
          }
        : {
            section: "profile",
            orgName: str(formData, "orgName"),
            shortName: str(formData, "shortName"),
            legalDesignation: str(formData, "legalDesignation"),
            ein: str(formData, "ein"),
            supportEmail: str(formData, "supportEmail"),
            websiteUrl: str(formData, "websiteUrl"),
          }
    )
  );
  if (res.ok) revalidateBranding();
  return res;
}

export async function uploadLogoAction(
  _prev: ActionResult<unknown> | null,
  formData: FormData
): Promise<ActionResult> {
  const res = await runAction(async (ctx) => {
    await uploadLogo(ctx, formData);
  });
  if (res.ok) revalidateBranding();
  return res;
}

export async function removeLogoAction(): Promise<ActionResult> {
  const res = await runAction(async (ctx) => {
    await removeLogo(ctx);
  });
  if (res.ok) revalidateBranding();
  return res;
}

// ---------------------------------------------------------------------------
// Marketing email: mailing address + service areas (board only, enforced in the DAL)
// ---------------------------------------------------------------------------
function revalidateMarketingSettings() {
  revalidatePath("/admin/settings");
  revalidatePath("/admin/marketing", "layout"); // area names / mailing-address state show on campaign pages
}

export async function saveMailingAddressAction(
  _prev: ActionResult<unknown> | null,
  formData: FormData
): Promise<ActionResult<{ changed: boolean }>> {
  const res = await runAction(async (ctx) => ({ changed: await setMailingAddress(ctx, str(formData, "mailingAddress")) }));
  if (res.ok) revalidateMarketingSettings();
  return res;
}

const num = (fd: FormData, key: string) => {
  const raw = str(fd, key).trim();
  return raw === "" ? 0 : Number(raw);
};

export async function createServiceAreaAction(
  _prev: ActionResult<unknown> | null,
  formData: FormData
): Promise<ActionResult<{ id: string }>> {
  const res = await runAction((ctx) =>
    createServiceArea(ctx, { name: str(formData, "name"), slug: str(formData, "slug"), sortOrder: num(formData, "sortOrder") })
  );
  if (res.ok) revalidateMarketingSettings();
  return res;
}

export async function updateServiceAreaAction(
  _prev: ActionResult<unknown> | null,
  formData: FormData
): Promise<ActionResult> {
  const id = str(formData, "id");
  const res = await runAction(async (ctx) => {
    await updateServiceArea(ctx, id, {
      name: str(formData, "name"),
      sortOrder: num(formData, "sortOrder"),
      isActive: str(formData, "isActive") === "true",
    });
  });
  if (res.ok) revalidateMarketingSettings();
  return res;
}

export async function setServiceAreaActiveAction(
  id: string,
  active: boolean,
  current: { name: string; sortOrder: number }
): Promise<ActionResult> {
  const res = await runAction(async (ctx) => {
    if (active) await updateServiceArea(ctx, id, { name: current.name, sortOrder: current.sortOrder, isActive: true });
    else await deactivateServiceArea(ctx, id);
  });
  if (res.ok) revalidateMarketingSettings();
  return res;
}
