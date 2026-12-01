"use server";

import { ZodError } from "zod";
import type { ActionResult } from "@/lib/dal/context";
import { DalError } from "@/lib/dal/context";
import { unsubscribeByToken, updatePreferencesByToken } from "@/lib/dal/email-preferences";

// Public (token-authorized) actions: the unguessable per-email token IS the credential. They can only
// opt OUT or narrow areas, never opt anyone in. runAction() is not used because there is no session.

const str = (fd: FormData, key: string) => {
  const v = fd.get(key);
  return typeof v === "string" ? v : "";
};

export type PreferencesSaved = { kind: "unsubscribed" | "saved" };

async function run(fn: () => Promise<PreferencesSaved>): Promise<ActionResult<PreferencesSaved>> {
  try {
    return { ok: true, data: await fn() };
  } catch (err) {
    if (err instanceof DalError) return { ok: false, error: err.message };
    if (err instanceof ZodError) return { ok: false, error: err.issues[0]?.message ?? "Invalid input." };
    console.error("[email-preferences] action failed", err);
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}

export async function unsubscribeAllAction(
  _prev: ActionResult<PreferencesSaved> | null,
  formData: FormData
): Promise<ActionResult<PreferencesSaved>> {
  return run(async () => {
    await unsubscribeByToken(str(formData, "token"), "link");
    return { kind: "unsubscribed" };
  });
}

export async function saveAreasAction(
  _prev: ActionResult<PreferencesSaved> | null,
  formData: FormData
): Promise<ActionResult<PreferencesSaved>> {
  return run(async () => {
    const allAreas = str(formData, "scope") !== "selected";
    const areaIds = formData.getAll("areaId").filter((v): v is string => typeof v === "string");
    await updatePreferencesByToken(str(formData, "token"), { allAreas, areaIds }, "link");
    return { kind: "saved" };
  });
}
