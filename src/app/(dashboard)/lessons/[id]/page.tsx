import { ArrowLeft, BookOpenText, Clock3, WalletCards } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { rescheduleLesson } from "@/app/timezone-actions";
import { LessonEditor } from "@/components/lesson-editor";
import { ActionForm } from "@/components/action-form";
import { StatusChip } from "@/components/status-chip";
import { getBusinessSettings, getLesson, getPreviousLessonNotes } from "@/lib/data";
import { formatZar } from "@/lib/domain";
import { formatDateTimeLocalValue, formatInWorkspaceTime } from "@/lib/timezone";

export default async function LessonPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [lesson, settings] = await Promise.all([getLesson(id), getBusinessSettings()]);
  if (!lesson) notFound();
  const history = await getPreviousLessonNotes(lesson.studentId, lesson.startsAt);
  const localValue = formatDateTimeLocalValue(lesson.startsAt, settings.timezone);
  return <><Link href="/today" className="back-link"><ArrowLeft size={16} /> Today</Link><div className="lesson-hero"><div><p className="eyebrow">Lesson details</p><h1>{lesson.studentName}</h1><p>{formatInWorkspaceTime(lesson.startsAt, settings.timezone, { weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" })}</p></div><StatusChip status={lesson.status} /></div><div className="lesson-stat-row"><span><Clock3 /> <strong>{lesson.durationMinutes} min</strong></span><span><WalletCards /> <strong>{formatZar(lesson.rateCents)}</strong></span><span><BookOpenText /> <strong>{history.length} recent notes</strong></span></div><div className="two-column equal"><LessonEditor initialLesson={lesson} /><section className="content-stack"><div className="section-card"><div className="section-heading"><div><h2>Previous lesson notes</h2><p>Context without leaving this lesson.</p></div></div>{history.length ? <div className="note-timeline dense">{history.map((item) => <article key={item.id}><time>{formatInWorkspaceTime(item.startsAt, settings.timezone, { day: "numeric", month: "short" })}</time><div><StatusChip status={item.status} /><p>{item.notes}</p></div></article>)}</div> : <div className="empty-state"><BookOpenText /><h3>No earlier notes yet</h3><p>This student’s lesson history will build here.</p></div>}<Link prefetch={false} href={`/students/${lesson.studentId}`} className="button-secondary full-width">View full student history</Link></div><details className="section-card schedule-details"><summary>Reschedule this lesson or series</summary><ActionForm action={rescheduleLesson} className="stack-form" buttonClassName="button-secondary" pendingText="Updating…" successText="Schedule updated." buttonLabel="Update schedule" footer={<p className="form-help">Completed and invoiced lessons are never moved.</p>}><input type="hidden" name="lessonId" value={lesson.id} /><label>New date and time<input name="startsAtLocal" type="datetime-local" required defaultValue={localValue} /></label><label>Apply to<select name="scope"><option value="one">This lesson only</option><option value="following">This and following lessons</option><option value="all_future">All future lessons in the series</option></select></label></ActionForm></details></section></div></>;
}
