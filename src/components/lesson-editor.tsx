"use client";

import { Check, CloudOff, Save } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { STATUS_LABELS, formatZar, isBillable } from "@/lib/domain";
import { cacheLessons, getCachedLesson, queueLessonPatch } from "@/lib/offline";
import type { BillingOverride, Lesson, LessonPatch, LessonStatus } from "@/lib/types";
import { LESSON_NOTE_ERROR, LESSON_NOTE_LIMIT } from "@/lib/lesson-schema";
import { useOffline } from "./offline-provider";

export function LessonEditor({ initialLesson }: { initialLesson: Lesson }) {
  const [lesson, setLesson] = useState(initialLesson);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState("");
  const dirtyFields = useRef(new Set<keyof LessonPatch>());
  const editRevision = useRef(0);
  const { online, ready, syncNow, userId } = useOffline();

  const loadCachedLesson = useCallback(async () => {
    const cached = await getCachedLesson(userId, initialLesson.id);
    if (!cached) return;
    setLesson((current) => {
      const next = { ...cached };
      for (const field of dirtyFields.current) Object.assign(next, { [field]: current[field] });
      return next;
    });
  }, [initialLesson.id, userId]);

  useEffect(() => {
    if (!ready) return;
    void cacheLessons(userId, [initialLesson]).then(loadCachedLesson);
    const refresh = () => void loadCachedLesson();
    window.addEventListener("teachnotes:sync", refresh);
    return () => window.removeEventListener("teachnotes:sync", refresh);
  }, [initialLesson, loadCachedLesson, ready, userId]);

  function change<Field extends keyof LessonPatch>(field: Field, value: LessonPatch[Field]) {
    dirtyFields.current.add(field);
    editRevision.current += 1;
    setSaved(false);
    setSaveError("");
    setLesson((current) => ({ ...current, [field]: value }));
  }

  const noteTooLong = lesson.notes.length > LESSON_NOTE_LIMIT;

  async function save() {
    const patch = Object.fromEntries([...dirtyFields.current].map((field) => [field, lesson[field]])) as LessonPatch;
    if (Object.keys(patch).length === 0) return;
    const savedRevision = editRevision.current;
    let updated: Lesson;
    try {
      updated = await queueLessonPatch(userId, lesson, patch);
    } catch {
      // Keep the draft dirty so pressing Save again retries the same fields.
      setSaveError("Could not save to this device. Your changes are still here — press Save lesson again.");
      return;
    }
    setSaveError("");
    setLesson((current) => {
      const next = { ...updated };
      for (const field of dirtyFields.current) {
        if (field in patch && current[field] === patch[field]) dirtyFields.current.delete(field);
        else Object.assign(next, { [field]: current[field] });
      }
      return next;
    });
    if (editRevision.current === savedRevision) {
      setSaved(true);
      setTimeout(() => setSaved(false), 1800);
    }
    if (online) void syncNow();
  }
  const statusDescriptions: Record<LessonStatus, string> = {
    scheduled: "Undo the recorded outcome",
    attended: "Lesson completed",
    no_show: "Student did not attend",
    canceled_rescheduled: "Cancelled or moved",
  };
  const statusOptions: LessonStatus[] = lesson.status === "scheduled"
    ? ["attended", "no_show", "canceled_rescheduled"]
    : ["scheduled", "attended", "no_show", "canceled_rescheduled"];
  return <section className="section-card lesson-editor"><div className="section-heading"><div><h2>Lesson outcome</h2><p>Changes save to this device first.</p></div>{!online && <span className="offline-badge"><CloudOff size={14} /> Offline</span>}</div><fieldset><legend>Attendance</legend><div className="outcome-grid">{statusOptions.map((status) => <button type="button" key={status} onClick={() => change("status", status)} aria-pressed={lesson.status === status} className={lesson.status === status ? "selected" : ""}><span className="radio-dot">{lesson.status === status && <Check size={13} />}</span><span><strong>{STATUS_LABELS[status]}</strong><small>{statusDescriptions[status]}</small></span></button>)}</div></fieldset><label>Lesson notes<textarea aria-invalid={noteTooLong} rows={8} value={lesson.notes} onChange={(event) => change("notes", event.target.value)} placeholder="What did you cover? What should happen next?" /></label>{noteTooLong && <p className="form-error" role="alert">{LESSON_NOTE_ERROR}</p>}<div className="billing-row"><div><strong>Bill this lesson</strong><span>{formatZar(lesson.rateCents)} · {lesson.durationMinutes} minutes</span></div><select aria-label="Billing rule" value={lesson.billingOverride} onChange={(event) => change("billingOverride", event.target.value as BillingOverride)}><option value="default">Use status default ({isBillable(lesson.status, "default") ? "billable" : "not billable"})</option><option value="billable">Billable override</option><option value="non_billable">Non-billable override</option></select></div>{saveError && <p className="form-error" role="alert">{saveError}</p>}<button className="button-primary" disabled={!ready || noteTooLong} onClick={() => void save()} type="button"><Save size={17} />{saved ? "Saved" : "Save lesson"}</button></section>;
}
