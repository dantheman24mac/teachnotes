"use client";

import { Plus } from "lucide-react";
import { useActionState } from "react";
import { createStudent, type CreateStudentState } from "@/app/actions";

const initialState: CreateStudentState = { message: "" };

export function AddStudentForm() {
  const [state, action, pending] = useActionState(createStudent, initialState);
  return <form className="stack-form" action={action}>
    <label>Student name<input name="displayName" required minLength={2} maxLength={200} placeholder="Full name" /></label>
    <div className="form-split">
      <label>Duration<input name="defaultDurationMinutes" type="number" min="15" max="240" step="5" defaultValue="60" required /></label>
      <label>Lesson amount (R)<input name="defaultRateRand" type="number" min="0" step="0.01" defaultValue="450" required /></label>
    </div>
    <label>Billing contact<input name="guardianName" maxLength={200} placeholder="Parent, guardian or client" /></label>
    <label>Billing email<input name="billingEmail" type="email" placeholder="accounts@example.com" /></label>
    <label>Billing address<textarea name="billingAddress" rows={2} /></label>
    {state.message && <p className="form-error" aria-live="polite">{state.message}</p>}
    <button className="button-primary" type="submit" disabled={pending}><Plus size={17} />{pending ? "Adding…" : "Add student"}</button>
  </form>;
}
