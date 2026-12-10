import { Archive, UserRound } from "lucide-react";
import Link from "next/link";
import { AddStudentForm } from "@/components/add-student-form";
import { StudentList } from "@/components/student-list";
import { getStudents } from "@/lib/data";

export const metadata = { title: "Students" };

export default async function StudentsPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const [{ view }, activeStudents, archivedStudents] = await Promise.all([
    searchParams,
    getStudents(),
    getStudents({ status: "archived" }),
  ]);
  const archived = view === "archived";
  const students = archived ? archivedStudents : activeStudents;
  return <>
    <div className="page-heading">
      <div><p className="eyebrow">Your roster</p><h1>Students</h1><p className="subtle">Rates, billing contacts and lesson history in one place.</p></div>
      <nav className="filter-tabs student-tabs" aria-label="Student status">
        <Link className={!archived ? "active" : ""} aria-current={!archived ? "page" : undefined} href="/students">Active <span>{activeStudents.length}</span></Link>
        <Link className={archived ? "active" : ""} aria-current={archived ? "page" : undefined} href="/students?view=archived">Archived <span>{archivedStudents.length}</span></Link>
      </nav>
    </div>
    <div className="two-column wide-main">
      <StudentList students={students} archived={archived} />
      {archived
        ? <aside className="section-card sticky-card"><div className="card-icon"><Archive /></div><h2>Archived students</h2><p className="subtle">Open a student to review preserved lesson history or restore them. Old recurring series stay archived.</p></aside>
        : <aside className="section-card sticky-card"><div className="card-icon"><UserRound /></div><h2>Add a student</h2><AddStudentForm /></aside>}
    </div>
  </>;
}
