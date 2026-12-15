"use client";

import Link from "next/link";
import { useState } from "react";
import { z } from "zod";
import { StatusChip } from "@/components/status-chip";
import { formatInWorkspaceTime } from "@/lib/timezone";
import type { Lesson } from "@/lib/types";

const lessonSchema = z.object({
  id: z.string(),
  studentId: z.string(),
  studentName: z.string(),
  startsAt: z.string(),
  durationMinutes: z.number(),
  rateCents: z.number(),
  status: z.enum(["scheduled", "attended", "canceled_rescheduled", "no_show"]),
  billingOverride: z.enum(["default", "billable", "non_billable"]),
  notes: z.string(),
  version: z.number(),
  syncRevision: z.number(),
  invoiced: z.boolean().optional(),
});

const lessonHistoryResponseSchema = z.object({
  lessons: z.array(lessonSchema),
  nextCursor: z.string().nullable(),
});

export function StudentLessonHistory({
  initialLessons,
  initialNextCursor,
  studentId,
  timezone,
  notesOnly = false,
}: {
  initialLessons: Lesson[];
  initialNextCursor: string | null;
  studentId: string;
  timezone: string;
  notesOnly?: boolean;
}) {
  const [lessons, setLessons] = useState(initialLessons);
  const [nextCursor, setNextCursor] = useState(initialNextCursor);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function loadOlder() {
    if (!nextCursor || loading) return;
    setLoading(true);
    setError("");
    try {
      const search = new URLSearchParams({ cursor: nextCursor });
      if (notesOnly) search.set("history", "notes");
      const response = await fetch(`/api/lesson-history/${encodeURIComponent(studentId)}?${search}`, {
        credentials: "same-origin",
      });
      if (!response.ok) throw new Error("History request failed");
      const parsedPage = lessonHistoryResponseSchema.safeParse(await response.json().catch(() => null));
      if (!parsedPage.success) throw new Error("History request failed");
      const page = parsedPage.data;
      setLessons((current) => {
        const knownIds = new Set(current.map((lesson) => lesson.id));
        return [...current, ...page.lessons.filter((lesson) => !knownIds.has(lesson.id))];
      });
      setNextCursor(page.nextCursor);
    } catch {
      setError("Older lessons could not be loaded. Try again.");
    } finally {
      setLoading(false);
    }
  }

  if (!lessons.length) {
    return <p className="empty-copy">{notesOnly ? "No previous lesson notes." : "No past lessons yet."}</p>;
  }

  return (
    <>
      <div className="note-timeline">
        {lessons.map((lesson) => {
          const date = formatInWorkspaceTime(lesson.startsAt, timezone, { day: "numeric", month: "short", year: "numeric" });
          const time = formatInWorkspaceTime(lesson.startsAt, timezone, { hour: "2-digit", minute: "2-digit" });
          return (
            <article key={lesson.id}>
              <time dateTime={lesson.startsAt}>{date}<br />{time}</time>
              <div>
                <div className="history-actions">
                  <StatusChip status={lesson.status} />
                  <Link href={`/lessons/${lesson.id}`} aria-label={`Open lesson on ${date} at ${time}`}>
                    Open lesson
                  </Link>
                </div>
                <p>{lesson.notes || "No lesson note."}</p>
              </div>
            </article>
          );
        })}
      </div>
      {nextCursor && (
        <button className="button-secondary full-width history-load-more" type="button" onClick={loadOlder} disabled={loading}>
          {loading ? "Loading…" : "Load older lessons"}
        </button>
      )}
      {error && <p className="history-load-error" role="alert">{error}</p>}
    </>
  );
}
