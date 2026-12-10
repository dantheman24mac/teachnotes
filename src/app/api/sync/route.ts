import { z } from "zod";
import { AuthorizationError, requireApprovedUser } from "@/lib/auth";
import { demoLessons } from "@/lib/demo-data";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/server";
import type { Lesson, SyncOperation, SyncRejection } from "@/lib/types";

const operationSchema = z.object({
  id: z.string().uuid(),
  lessonId: z.string().uuid(),
  baseVersion: z.number().int().min(1),
  patch: z.object({ notes: z.string().max(20000).optional(), status: z.enum(["scheduled", "attended", "canceled_rescheduled", "no_show"]).optional(), billingOverride: z.enum(["default", "billable", "non_billable"]).optional() }).refine((value) => Object.keys(value).length > 0),
  clientTimestamp: z.string().datetime(),
});

function isLessonNotFound(error: { code: string; message: string }) {
  // Matches the `raise exception 'lesson not found'` in
  // public.apply_lesson_operation (see 202609070001_lesson_field_lww.sql),
  // which PostgREST surfaces with code P0001.
  return error.code === "P0001" && error.message === "lesson not found";
}

function mapLesson(row: Record<string, unknown>): Lesson {
  const student = row.students as { display_name?: string } | null;
  return { id: String(row.id), studentId: String(row.student_id), studentName: student?.display_name ?? "Student", startsAt: String(row.starts_at), durationMinutes: Number(row.duration_minutes), rateCents: Number(row.rate_cents), status: row.status as Lesson["status"], billingOverride: row.billing_override as Lesson["billingOverride"], notes: String(row.notes ?? ""), version: Number(row.version), syncRevision: Number(row.sync_revision), invoiced: Boolean(row.invoiced_at) };
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const parsed = z.object({ operations: z.array(operationSchema).max(100) }).safeParse(body);
  if (!parsed.success) return Response.json({ error: "Invalid sync payload", details: parsed.error.flatten() }, { status: 400 });
  if (!isSupabaseConfigured()) {
    const requestLessons = new Map(demoLessons.map((lesson) => [lesson.id, lesson]));
    const applied: Array<{ operationId: string; lesson: Lesson }> = [];
    const rejected: SyncRejection[] = [];
    parsed.data.operations.forEach((operation, index) => {
      const existing = requestLessons.get(operation.lessonId);
      if (!existing) {
        rejected.push({ operationId: operation.id, lessonId: operation.lessonId, reason: "lesson_not_found" });
        return;
      }
      const updated = { ...existing, ...operation.patch, version: existing.version + 1, syncRevision: existing.syncRevision + 100 + index };
      requestLessons.set(operation.lessonId, updated);
      applied.push({ operationId: operation.id, lesson: updated });
    });
    return Response.json({ applied, conflicts: [], rejected }, { headers: { "cache-control": "private, no-store", "x-teachnotes-demo": "true" } });
  }
  try {
    await requireApprovedUser();
  } catch (error) {
    const status = error instanceof AuthorizationError ? error.status : 500;
    return Response.json({ error: status === 401 ? "Unauthorized" : "Forbidden" }, { status });
  }
  const supabase = await createClient();
  const applied: Array<{ operationId: string; lesson: Lesson }> = [];
  const conflicts: Array<{ operation: SyncOperation; serverLesson: Lesson }> = [];
  const rejected: SyncRejection[] = [];
  for (const operation of parsed.data.operations) {
    const { data, error } = await supabase.rpc("apply_lesson_operation", { p_operation_id: operation.id, p_lesson_id: operation.lessonId, p_base_version: operation.baseVersion, p_patch: { notes: operation.patch.notes, status: operation.patch.status, billing_override: operation.patch.billingOverride }, p_client_timestamp: operation.clientTimestamp });
    if (error) {
      // A lesson deleted on the server (for example by archiving its student)
      // can never accept this operation. Report it as rejected so one dead
      // operation cannot hold the rest of the outbox hostage. Any other
      // failure still fails the batch so it retries intact.
      if (isLessonNotFound(error)) {
        rejected.push({ operationId: operation.id, lessonId: operation.lessonId, reason: "lesson_not_found" });
        continue;
      }
      return Response.json({ error: "Sync operation failed" }, { status: 500 });
    }
    const result = data as { status: "applied" | "conflict"; lesson: Record<string, unknown> };
    const lesson = mapLesson(result.lesson);
    if (result.status === "conflict") conflicts.push({ operation, serverLesson: lesson }); else applied.push({ operationId: operation.id, lesson });
  }
  return Response.json({ applied, conflicts, rejected }, { headers: { "cache-control": "private, no-store" } });
}
