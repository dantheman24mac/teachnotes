import type { z } from "zod";
import type { lessonPatchSchema, lessonSchema, syncOperationSchema } from "./lesson-schema";

export type Lesson = z.infer<typeof lessonSchema>;
export type LessonStatus = Lesson["status"];
export type BillingOverride = Lesson["billingOverride"];
export type LessonPatch = z.infer<typeof lessonPatchSchema>;
export type SyncOperation = z.infer<typeof syncOperationSchema>;
export type InvoiceKind = "consolidated" | "student";
export type InvoiceStatus = "draft" | "finalized" | "void";
export type InvoiceDocumentFormat = "legacy_pdf" | "spreadsheet_v1";

export interface Student {
  id: string;
  ownerId?: string;
  displayName: string;
  guardianName?: string | null;
  billingEmail?: string | null;
  billingAddress?: string | null;
  defaultDurationMinutes: number;
  defaultRateCents: number;
  active: boolean;
  deletedAt?: string | null;
  syncRevision?: number;
}

export interface LessonSeries {
  id: string;
  studentId: string;
  startsAtLocal: string;
  timezone: string;
  frequency: "weekly" | "fortnightly";
  weekdays: number[];
  weekStartsOn: number;
  until?: string | null;
  exclusions: string[];
  active: boolean;
  scheduleRevision: number;
  materializeFrom: string | null;
}

export interface BusinessSettings {
  tutorName: string;
  tutorEmail: string;
  tutorPhone: string;
  tutorAddress: string;
  defaultPayerName: string;
  defaultPayerEmail: string;
  defaultPayerAddress: string;
  paymentTermsDays: number;
  bankDetails: string;
  invoicePrefix: string;
  timezone: string;
  currency: "ZAR";
}

export interface InvoiceLine {
  id?: string;
  lessonId: string;
  studentName: string;
  lessonDate: string;
  durationMinutes: number;
  status: LessonStatus;
  amountCents: number;
}

export interface InvoiceRecipientSnapshot {
  name: string;
  email: string;
  address: string;
}

export interface Invoice {
  id: string;
  number: string | null;
  kind: InvoiceKind;
  studentId?: string | null;
  status: InvoiceStatus;
  periodStart: string;
  periodEnd: string;
  recipientName: string;
  recipientSnapshot: InvoiceRecipientSnapshot;
  tutorSnapshot: BusinessSettings;
  totalCents: number;
  issuedAt?: string | null;
  dueAt?: string | null;
  voidReason?: string | null;
  documentFormat: InvoiceDocumentFormat;
  pdfPath?: string | null;
  xlsxPath?: string | null;
  lines: InvoiceLine[];
}

export interface SyncRejection {
  operationId: string;
  lessonId: string;
  reason: "lesson_not_found";
}
