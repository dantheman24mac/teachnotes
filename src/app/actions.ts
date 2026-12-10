"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireApprovedUser } from "@/lib/auth";
import { buildInvoiceLineRows, getBusinessSettings, getInvoice, getInvoicePreview, getStudent } from "@/lib/data";
import { generateInvoiceArtifacts, INVOICE_ARTIFACT_MIME } from "@/lib/invoice-artifacts";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/server";
import type { Invoice } from "@/lib/types";

async function requireUser() {
  return (await requireApprovedUser()).user;
}

export async function signOut() {
  if (isSupabaseConfigured()) {
    const supabase = await createClient();
    await supabase.auth.signOut();
  }
  redirect("/login");
}

const studentProfileSchema = z.object({
  displayName: z.string().trim().min(2).max(200),
  guardianName: z.string().trim().optional(),
  billingEmail: z.string().trim().email().or(z.literal("")),
  billingAddress: z.string().trim().optional(),
});

const studentSchema = studentProfileSchema.extend({
  defaultDurationMinutes: z.coerce.number().int().min(15).max(240),
  defaultRateRand: z.coerce.number().min(0),
});

const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Use a month in YYYY-MM format");

function isValidTimezone(value: string) {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

const settingsSchema = z.object({
  tutorName: z.string().trim().max(200).default(""),
  tutorEmail: z.string().trim().email().or(z.literal("")).default(""),
  tutorPhone: z.string().trim().max(200).default(""),
  tutorAddress: z.string().trim().max(2000).default(""),
  defaultPayerName: z.string().trim().max(200).default(""),
  defaultPayerEmail: z.string().trim().email().or(z.literal("")).default(""),
  defaultPayerAddress: z.string().trim().max(2000).default(""),
  paymentTermsDays: z.coerce.number().int().min(0).max(365),
  bankDetails: z.string().trim().max(2000).default(""),
  // Mirrors the business_settings check: ^[A-Za-z0-9-]+$ (no length cap in the DB).
  invoicePrefix: z.string().trim().regex(/^[A-Za-z0-9-]+$/, "Use letters, numbers and hyphens only"),
  timezone: z.string().trim().refine(isValidTimezone, "Choose a valid timezone"),
});

export type StudentArchiveState = { message: string };
export type StudentProfileState = { message: string };
export type CreateStudentState = { message: string };
export type SettingsState = { message: string };
export type StudentDefaultsState = {
  status: "idle" | "success" | "error";
  message: string;
};

function revalidateStudentPaths(studentId: string) {
  revalidatePath("/students");
  revalidatePath(`/students/${studentId}`);
  revalidatePath("/today");
  revalidatePath("/calendar");
  revalidatePath("/invoices/new");
  revalidatePath("/lessons/[id]", "page");
}

export async function createStudent(_previousState: CreateStudentState, formData: FormData): Promise<CreateStudentState> {
  if (!isSupabaseConfigured()) return { message: "Student creation is unavailable in the portfolio demo." };
  const parsed = studentSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { message: "Enter a student name between 2 and 200 characters, a valid billing email, a duration from 15 to 240 minutes and a valid lesson amount." };
  const user = await requireUser();
  const values = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.from("students").insert({
    owner_id: user.id,
    display_name: values.displayName,
    guardian_name: values.guardianName || null,
    billing_email: values.billingEmail || null,
    billing_address: values.billingAddress || null,
    default_duration_minutes: values.defaultDurationMinutes,
    default_rate_cents: Math.round(values.defaultRateRand * 100),
  });
  if (error) return { message: "We couldn’t add this student. Nothing was changed." };
  revalidatePath("/students");
  return { message: "" };
}

export async function updateStudent(_previousState: StudentProfileState, formData: FormData): Promise<StudentProfileState> {
  if (!isSupabaseConfigured()) return { message: "Student details cannot be changed in the portfolio demo." };
  const parsed = studentProfileSchema.extend({ studentId: z.string().uuid() }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { message: "Enter a student name between 2 and 200 characters and a valid billing email." };
  const user = await requireUser();
  const { studentId, displayName, guardianName, billingEmail, billingAddress } = parsed.data;
  const supabase = await createClient();
  const { data: updatedStudent, error } = await supabase
    .from("students")
    .update({
      display_name: displayName,
      guardian_name: guardianName || null,
      billing_email: billingEmail || null,
      billing_address: billingAddress || null,
    })
    .eq("id", studentId)
    .eq("owner_id", user.id)
    .eq("active", true)
    .is("deleted_at", null)
    .select("id")
    .maybeSingle();
  if (error || !updatedStudent) return { message: "We couldn’t save these student details. Nothing was changed." };
  revalidateStudentPaths(studentId);
  redirect(`/students/${studentId}`);
}

export async function archiveStudent(_previousState: StudentArchiveState, formData: FormData): Promise<StudentArchiveState> {
  if (!isSupabaseConfigured()) return { message: "Student archiving is unavailable in the portfolio demo." };
  const parsed = z.string().uuid().safeParse(formData.get("studentId"));
  if (!parsed.success) return { message: "We couldn’t archive this student. Refresh the page and try again." };
  await requireUser();
  const supabase = await createClient();
  const { error } = await supabase.rpc("archive_student", { p_student_id: parsed.data });
  if (error) return { message: "We couldn’t archive this student. Nothing was changed." };
  revalidateStudentPaths(parsed.data);
  redirect("/students?view=archived");
}

export async function restoreStudent(_previousState: StudentArchiveState, formData: FormData): Promise<StudentArchiveState> {
  if (!isSupabaseConfigured()) return { message: "Student restoration is unavailable in the portfolio demo." };
  const parsed = z.string().uuid().safeParse(formData.get("studentId"));
  if (!parsed.success) return { message: "We couldn’t restore this student. Refresh the page and try again." };
  await requireUser();
  const supabase = await createClient();
  const { error } = await supabase.rpc("restore_student", { p_student_id: parsed.data });
  if (error) return { message: "We couldn’t restore this student. Nothing was changed." };
  revalidateStudentPaths(parsed.data);
  redirect(`/students/${parsed.data}`);
}

export async function updateStudentDefaults(_previousState: StudentDefaultsState, formData: FormData): Promise<StudentDefaultsState> {
  if (!isSupabaseConfigured()) return { status: "error", message: "Student defaults cannot be changed in the portfolio demo." };
  const parsed = z.object({
    studentId: z.string().uuid(),
    duration: z.coerce.number().int().min(15).max(240),
    rateRand: z.coerce.number().min(0),
  }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { status: "error", message: "Enter a duration from 15 to 240 minutes and a valid lesson amount." };
  const user = await requireUser();
  const { studentId, duration, rateRand } = parsed.data;
  const rateCents = Math.round(rateRand * 100);
  const applyFuture = formData.get("applyFuture") === "on";
  const supabase = await createClient();
  const { data: updatedStudent, error } = await supabase
    .from("students")
    .update({ default_duration_minutes: duration, default_rate_cents: rateCents })
    .eq("id", studentId)
    .eq("owner_id", user.id)
    .is("deleted_at", null)
    .select("id")
    .maybeSingle();
  if (error || !updatedStudent) return { status: "error", message: "We couldn’t save these lesson defaults. Nothing was changed." };
  if (applyFuture) {
    const { error: futureError } = await supabase
      .from("lessons")
      .update({ duration_minutes: duration, rate_cents: rateCents })
      .eq("owner_id", user.id)
      .eq("student_id", studentId)
      .eq("status", "scheduled")
      .is("invoiced_at", null)
      .is("deleted_at", null)
      .gt("starts_at", new Date().toISOString());
    if (futureError) return { status: "error", message: "The student defaults were saved, but future lessons could not be updated." };
  }
  revalidateStudentPaths(studentId);
  return { status: "success", message: applyFuture ? "Defaults and future scheduled lessons saved." : "Lesson defaults saved." };
}

export async function saveSettings(_previousState: SettingsState, formData: FormData): Promise<SettingsState> {
  if (!isSupabaseConfigured()) return { message: "Settings cannot be changed in the portfolio demo." };
  const parsed = settingsSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { message: "We couldn’t save these settings. Check the emails, field lengths, payment terms (0 to 365 days), invoice prefix and timezone, then try again. Nothing was changed." };
  const user = await requireUser();
  const supabase = await createClient();
  const values = parsed.data;
  const { error } = await supabase.from("business_settings").upsert({ owner_id: user.id, tutor_name: values.tutorName, tutor_email: values.tutorEmail, tutor_phone: values.tutorPhone, tutor_address: values.tutorAddress, default_payer_name: values.defaultPayerName, default_payer_email: values.defaultPayerEmail, default_payer_address: values.defaultPayerAddress, payment_terms_days: values.paymentTermsDays, bank_details: values.bankDetails, invoice_prefix: values.invoicePrefix, timezone: values.timezone }, { onConflict: "owner_id" });
  if (error) return { message: "We couldn’t save these settings. Nothing was changed." };
  revalidatePath("/settings");
  return { message: "Settings saved." };
}

async function storeInvoiceArtifacts(userId: string, invoice: Invoice) {
  if (invoice.documentFormat !== "spreadsheet_v1" || invoice.status !== "finalized") {
    throw new Error("Only finalized spreadsheet invoices can generate artifacts");
  }
  const artifacts = await generateInvoiceArtifacts(invoice);
  const folder = `${userId}/${invoice.id}`;
  const xlsxPath = `${folder}/${artifacts.baseName}.xlsx`;
  const pdfPath = `${folder}/${artifacts.baseName}.pdf`;
  const supabase = await createClient();
  await storeImmutableInvoiceArtifact(supabase, xlsxPath, artifacts.xlsx, INVOICE_ARTIFACT_MIME.xlsx);
  await storeImmutableInvoiceArtifact(supabase, pdfPath, artifacts.pdf, INVOICE_ARTIFACT_MIME.pdf);
  const { error: updateError } = await supabase
    .from("invoices")
    .update({ xlsx_path: xlsxPath, pdf_path: pdfPath })
    .eq("id", invoice.id)
    .eq("owner_id", userId)
    .eq("document_format", "spreadsheet_v1")
    .select("id")
    .single();
  if (updateError) throw updateError;
}

async function storeImmutableInvoiceArtifact(
  supabase: SupabaseClient,
  path: string,
  contents: Buffer,
  contentType: string,
) {
  const bucket = supabase.storage.from("invoices");
  const { error: uploadError } = await bucket.upload(path, contents, { contentType, upsert: false });
  if (!uploadError) return;

  const { data: existing, error: downloadError } = await bucket.download(path);
  if (downloadError || !existing) throw uploadError;
  const existingContents = Buffer.from(await existing.arrayBuffer());
  if (!existingContents.equals(contents)) throw uploadError;
}

export async function finalizeInvoice(formData: FormData) {
  if (!isSupabaseConfigured()) { redirect("/invoices"); }
  const user = await requireUser();
  const month = monthSchema.parse(formData.get("month"));
  const kind = z.enum(["consolidated", "student"]).parse(formData.get("kind"));
  const studentIdValue = String(formData.get("studentId") ?? "");
  const studentId = kind === "student" ? z.string().uuid().parse(studentIdValue) : undefined;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("finalize_invoice", {
    p_month: month,
    p_kind: kind,
    p_student_id: studentId ?? null,
  });
  if (error) throw error;
  const invoiceId = z.string().uuid().parse(data);
  let artifactFailed = false;
  try {
    const invoice = await getInvoice(invoiceId) as Invoice;
    if (!invoice) throw new Error("Finalized invoice could not be reloaded");
    await storeInvoiceArtifacts(user.id, invoice);
  } catch (artifactError) {
    artifactFailed = true;
    console.error("Invoice artifact generation failed", { invoiceId, artifactError });
  }
  revalidatePath("/invoices");
  revalidatePath(`/invoices/${invoiceId}`);
  redirect(`/invoices/${invoiceId}${artifactFailed ? "?artifact=failed" : ""}`);
}

export async function saveDraftInvoice(formData: FormData) {
  if (!isSupabaseConfigured()) redirect("/invoices");
  const user = await requireUser();
  const month = monthSchema.parse(formData.get("month"));
  const kind = z.enum(["consolidated", "student"]).parse(formData.get("kind"));
  const rawStudentId = String(formData.get("studentId") ?? "");
  const studentId = kind === "student" ? z.string().uuid().parse(rawStudentId) : undefined;
  const settings = await getBusinessSettings();
  const [{ totalCents, period, lines }, student] = await Promise.all([
    getInvoicePreview(month, studentId, settings),
    studentId ? getStudent(studentId, { includeArchived: true }) : Promise.resolve(null),
  ]);
  const recipient = kind === "consolidated"
    ? { name: settings.defaultPayerName, email: settings.defaultPayerEmail, address: settings.defaultPayerAddress }
    : { name: student?.guardianName || student?.displayName || "", email: student?.billingEmail || "", address: student?.billingAddress || "" };
  const supabase = await createClient();
  const { data, error } = await supabase.from("invoices").insert({ owner_id: user.id, kind, status: "draft", document_format: "spreadsheet_v1", student_id: studentId ?? null, period_start: period.start.toISOString(), period_end: period.end.toISOString(), tutor_snapshot: settings, recipient_snapshot: recipient, total_cents: totalCents }).select("id").single();
  if (error) throw error;
  if (lines.length) {
    // Released-at-now draft lines are a snapshot only; they must not claim the lessons.
    const { error: linesError } = await supabase.from("invoice_lines").insert(buildInvoiceLineRows(data.id, lines, new Date().toISOString()));
    if (linesError) {
      // No transaction spans the two inserts, so remove the header instead of leaving a lineless draft.
      await supabase.from("invoices").delete().eq("id", data.id).eq("owner_id", user.id);
      throw linesError;
    }
  }
  redirect(`/invoices/${data.id}`);
}

export async function retryInvoiceArtifacts(formData: FormData) {
  if (!isSupabaseConfigured()) redirect("/invoices");
  const user = await requireUser();
  const invoiceId = z.string().uuid().parse(formData.get("invoiceId"));
  const invoice = await getInvoice(invoiceId);
  if (!invoice || invoice.status !== "finalized" || invoice.documentFormat !== "spreadsheet_v1") {
    throw new Error("Invoice artifacts cannot be generated for this invoice");
  }
  let failed = false;
  try {
    await storeInvoiceArtifacts(user.id, invoice);
  } catch (artifactError) {
    failed = true;
    console.error("Invoice artifact retry failed", { invoiceId, artifactError });
  }
  revalidatePath(`/invoices/${invoiceId}`);
  redirect(`/invoices/${invoiceId}?artifact=${failed ? "failed" : "ready"}`);
}

export async function voidInvoice(formData: FormData) {
  if (!isSupabaseConfigured()) return;
  await requireUser();
  const id = z.string().uuid().parse(formData.get("invoiceId"));
  const reason = z.string().trim().min(3).parse(formData.get("reason"));
  const supabase = await createClient();
  const { error } = await supabase.rpc("void_invoice", { p_invoice_id: id, p_reason: reason });
  if (error) throw error;
  revalidatePath(`/invoices/${id}`);
  revalidatePath("/invoices");
}
