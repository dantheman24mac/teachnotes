"use client";

import { Check, ChevronRight, Clock3, FileText, MoreHorizontal, UserRoundCheck, UserRoundX } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { cacheLessons, getCachedLessons, queueLessonPatch } from "@/lib/offline";
import { formatZar, STATUS_LABELS, isBillable } from "@/lib/domain";
import { formatInWorkspaceTime, getWorkspaceDateKey } from "@/lib/timezone";
import type { Lesson, LessonStatus } from "@/lib/types";
import { StatusChip } from "./status-chip";
import { LESSON_NOTE_ERROR, LESSON_NOTE_LIMIT } from "@/lib/lesson-schema";
import { useOffline } from "./offline-provider";

const statuses: LessonStatus[] = ["attended", "no_show", "canceled_rescheduled"];
const inlineStatuses: LessonStatus[] = ["attended", "no_show"];

type Props = {
  initialLessons: Lesson[];
  monthEarnings: number;
  completedCount: number;
  billableCount: number;
  timezone: string;
};

export function visibleTodayLessons(cached: Lesson[], initialLessons: Lesson[], online: boolean, timezone: string, now = new Date()) {
  const today = getWorkspaceDateKey(now, timezone);
  const onlineLessonIds = new Set(initialLessons.map((lesson) => lesson.id));
  return cached
    .filter((lesson) => getWorkspaceDateKey(lesson.startsAt, timezone) === today && (!online || onlineLessonIds.has(lesson.id)))
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.id.localeCompare(b.id));
}

export function TimezoneAwareTodayAgenda({ initialLessons, monthEarnings, completedCount, billableCount, timezone }: Props) {
  const [lessons, setLessons] = useState(initialLessons);
  const [editing, setEditing] = useState<string | null>(null);
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [savedNotes, setSavedNotes] = useState<Record<string, boolean>>({});
  const [saveError, setSaveError] = useState("");
  const { online, ready, syncNow, userId } = useOffline();

  const loadCachedLessons = useCallback(async () => {
    const cached = await getCachedLessons(userId);
    setLessons(visibleTodayLessons(cached, initialLessons, online, timezone));
  }, [initialLessons, online, timezone, userId]);

  useEffect(() => {
    if (!ready) return;
    void cacheLessons(userId, initialLessons).then(loadCachedLessons);
  }, [initialLessons, loadCachedLessons, ready, userId]);

  useEffect(() => {
    if (!ready) return;
    const refresh = () => void loadCachedLessons();
    window.addEventListener("teachnotes:sync", refresh);
    return () => window.removeEventListener("teachnotes:sync", refresh);
  }, [loadCachedLessons, ready]);

  async function updateLesson(lesson: Lesson, patch: Partial<Pick<Lesson, "status" | "notes" | "billingOverride">>) {
    if (!ready) return false;
    let updated: Lesson;
    try {
      updated = await queueLessonPatch(userId, lesson, patch);
    } catch {
      // Leave the lesson and any note draft untouched so the edit can be retried.
      setSaveError(patch.status
        ? "Attendance was not saved. Please select the status again."
        : "Could not save to this device. Your note is still here — try again.");
      return false;
    }
    setSaveError("");
    setLessons((current) => current.map((item) => item.id === lesson.id ? updated : item));
    if (online) void syncNow();
    return true;
  }

  async function saveNote(lesson: Lesson, notes: string) {
    if (notes === lesson.notes) return;
    if (!(await updateLesson(lesson, { notes }))) return;
    setNoteDrafts((current) => current[lesson.id] === notes ? Object.fromEntries(Object.entries(current).filter(([id]) => id !== lesson.id)) : current);
    setSavedNotes((current) => ({ ...current, [lesson.id]: true }));
    window.setTimeout(() => setSavedNotes((current) => ({ ...current, [lesson.id]: false })), 1800);
  }

  // Headline counts are month-wide server values; adjust them by how today's
  // lessons have changed locally since the server snapshot (initialLessons).
  const baselineById = useMemo(() => new Map(initialLessons.map((lesson) => [lesson.id, lesson])), [initialLessons]);
  let completedDelta = 0;
  let billableDelta = 0;
  let earningsDeltaCents = 0;
  for (const lesson of lessons) {
    const baseline = baselineById.get(lesson.id);
    if (!baseline) continue;
    completedDelta += (lesson.status === "attended" ? 1 : 0) - (baseline.status === "attended" ? 1 : 0);
    const billable = isBillable(lesson.status, lesson.billingOverride);
    const baselineBillable = isBillable(baseline.status, baseline.billingOverride);
    billableDelta += (billable ? 1 : 0) - (baselineBillable ? 1 : 0);
    earningsDeltaCents += (billable ? lesson.rateCents : 0) - (baselineBillable ? baseline.rateCents : 0);
  }
  const displayedCompletedCount = completedCount + completedDelta;
  const displayedBillableCount = billableCount + billableDelta;
  const displayedMonthEarnings = monthEarnings + earningsDeltaCents;

  return (
    <>
      <div className="page-heading">
        <div><p className="eyebrow">Your teaching day</p><h1>Today’s agenda</h1><p className="subtle">{formatInWorkspaceTime(new Date(), timezone, { weekday: "long", day: "numeric", month: "long" })}</p></div>
        <Link href="/calendar" className="button-secondary"><Clock3 size={17} /> View calendar</Link>
      </div>
      <section className="metric-grid" aria-label="Month overview">
        <article className="metric-card metric-featured"><span>Month-to-date</span><strong>{formatZar(displayedMonthEarnings)}</strong><small>{displayedBillableCount} billable lessons</small></article>
        <article className="metric-card"><span>Completed</span><strong>{displayedCompletedCount}</strong><small>lessons this month</small></article>
        <article className="metric-card"><span>Today</span><strong>{lessons.length}</strong><small>{lessons.filter((lesson) => lesson.status === "scheduled").length} still to record</small></article>
      </section>
      <section className="section-block">
        <div className="section-heading"><div><h2>Lessons</h2><p>Record the essentials while the lesson is fresh.</p></div><span className="date-chip">{lessons.length} today</span></div>
        {saveError && <p className="form-error" role="alert">{saveError}</p>}
        <div className="agenda-list">
          {lessons.length === 0 && <div className="empty-state"><UserRoundCheck size={28} /><h3>No lessons today</h3><p>Your cached lessons will still appear here when you are offline.</p></div>}
          {lessons.map((lesson) => {
            const noteDraft = noteDrafts[lesson.id] ?? lesson.notes;
            const noteTooLong = noteDraft.length > LESSON_NOTE_LIMIT;
            return (
            <article className="agenda-card" key={lesson.id}>
              <div className="time-block"><strong>{formatInWorkspaceTime(lesson.startsAt, timezone, { hour: "2-digit", minute: "2-digit" })}</strong><span>{lesson.durationMinutes} min</span></div>
              <div className="agenda-main">
                <div className="agenda-top"><div><h3>{lesson.studentName}</h3><div className="lesson-meta"><StatusChip status={lesson.status} /><span>{formatZar(lesson.rateCents)}</span></div></div><button className="icon-button" type="button" onClick={() => setEditing(editing === lesson.id ? null : lesson.id)} aria-label={`Quick edit ${lesson.studentName}`}><MoreHorizontal /></button></div>
                <p className="lesson-note"><FileText size={15} />{lesson.notes || "No lesson note yet."}</p>
                <div className="status-buttons agenda-actions" role="group" aria-label={`Attendance for ${lesson.studentName}`}>
                  {inlineStatuses.map((status) => <button type="button" disabled={!ready} aria-pressed={lesson.status === status} className={lesson.status === status ? "selected" : ""} key={status} onClick={() => void updateLesson(lesson, { status })}>{status === "attended" ? <Check /> : <UserRoundX />}{STATUS_LABELS[status]}</button>)}
                </div>
                {editing === lesson.id && <div className="quick-editor">
                  <div className="status-buttons" role="group" aria-label="Attendance status">
                    {statuses.map((status) => <button type="button" disabled={!ready} aria-pressed={lesson.status === status} className={lesson.status === status ? "selected" : ""} key={status} onClick={() => void updateLesson(lesson, { status })}>{status === "attended" ? <Check /> : status === "no_show" ? <UserRoundX /> : <Clock3 />}{STATUS_LABELS[status]}</button>)}
                  </div>
                  <label>Lesson note<textarea aria-invalid={noteTooLong} value={noteDraft} onChange={(event) => { setNoteDrafts((current) => ({ ...current, [lesson.id]: event.target.value })); setSavedNotes((current) => ({ ...current, [lesson.id]: false })); }} placeholder="What did you cover? What comes next?" /></label>
                  {noteTooLong && <p className="form-error" role="alert">{LESSON_NOTE_ERROR}</p>}
                  <div className="note-save-row">
                    <button type="button" className="button-secondary" disabled={!ready || noteTooLong || noteDraft === lesson.notes} onClick={() => void saveNote(lesson, noteDraft)}>Save note</button>
                    <p className="autosave-note" role="status" aria-live="polite">{savedNotes[lesson.id] ? "Saved" : "Saves to this device. Syncs when online."}</p>
                  </div>
                </div>}
              </div>
              <Link href={`/lessons/${lesson.id}`} className="agenda-link" aria-label={`Open ${lesson.studentName} lesson`}><ChevronRight /></Link>
            </article>
            );
          })}
        </div>
      </section>
    </>
  );
}
