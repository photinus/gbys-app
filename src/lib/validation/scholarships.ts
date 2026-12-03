import { z } from "zod";

/** Family request. The note is optional and free text: keep it light, never ask for income details. */
export const scholarshipRequestSchema = z.object({
  note: z.string().trim().max(1000, "Keep the note under 1000 characters.").default(""),
});
export type ScholarshipRequestInput = z.input<typeof scholarshipRequestSchema>;

/** Staff decision. Approving may carry an optional note; declining requires a short reason for the record. */
export const scholarshipDecisionSchema = z
  .object({
    decision: z.enum(["approve", "decline"]),
    note: z.string().trim().max(500, "Keep the note under 500 characters.").default(""),
  })
  .superRefine((v, ctx) => {
    if (v.decision === "decline" && v.note.length < 3) {
      ctx.addIssue({ code: "custom", path: ["note"], message: "Add a short reason for declining." });
    }
  });
export type ScholarshipDecisionInput = z.input<typeof scholarshipDecisionSchema>;
