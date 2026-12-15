import { z } from "zod";

export const LESSON_NOTE_LIMIT = 20_000;
export const LESSON_NOTE_ERROR = `Shorten this note to ${LESSON_NOTE_LIMIT.toLocaleString("en-ZA")} characters or fewer before saving.`;
export const lessonStatusSchema = z.enum(["scheduled", "attended", "canceled_rescheduled", "no_show"]);
export const billingOverrideSchema = z.enum(["default", "billable", "non_billable"]);

export const lessonSchema = z.object({
  id: z.string(),
  studentId: z.string(),
  studentName: z.string(),
  startsAt: z.string(),
  durationMinutes: z.number(),
  rateCents: z.number(),
  status: lessonStatusSchema,
  billingOverride: billingOverrideSchema,
  notes: z.string(),
  version: z.number(),
  syncRevision: z.number(),
  invoiced: z.boolean().optional(),
});

export const lessonPatchSchema = z.object({
  notes: z.string().max(LESSON_NOTE_LIMIT).optional(),
  status: lessonStatusSchema.optional(),
  billingOverride: billingOverrideSchema.optional(),
}).refine((patch) => Object.values(patch).some((value) => value !== undefined));

export const syncOperationSchema = z.object({
  id: z.string().uuid(),
  lessonId: z.string().uuid(),
  baseVersion: z.number().int().min(1),
  patch: lessonPatchSchema,
  clientTimestamp: z.string().datetime(),
});
