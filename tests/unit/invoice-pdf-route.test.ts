import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Invoice } from "@/lib/types";

const invoice: Invoice = {
  id: "c1111111-1111-4111-8111-111111111111",
  number: "SNAP-2026-0001",
  kind: "student",
  status: "finalized",
  periodStart: "2026-07-31T22:00:00.000Z",
  periodEnd: "2026-08-31T21:59:59.999Z",
  recipientName: "Snapshot recipient",
  recipientSnapshot: {
    name: "Snapshot recipient",
    email: "recipient@example.test",
    address: "Recipient address",
  },
  totalCents: 22222,
  tutorSnapshot: {
    tutorName: "Immutable Snapshot Tutor",
    tutorEmail: "snapshot@example.test",
    tutorPhone: "",
    tutorAddress: "Snapshot address",
    defaultPayerName: "Snapshot payer",
    defaultPayerEmail: "payer@example.test",
    defaultPayerAddress: "Payer address",
    paymentTermsDays: 7,
    bankDetails: "Snapshot bank details",
    invoicePrefix: "SNAP",
    timezone: "Africa/Johannesburg",
    currency: "ZAR",
  },
  documentFormat: "legacy_pdf",
  pdfPath: "missing.pdf",
  xlsxPath: null,
  lines: [],
};

const download = vi.fn(async () => ({ data: null, error: new Error("missing") }));

vi.mock("@/lib/auth", () => ({
  AuthorizationError: class AuthorizationError extends Error { status = 403; },
  requireApprovedUser: vi.fn(async () => ({ user: { id: "user-id" } })),
}));
vi.mock("@/lib/data", () => ({
  getInvoice: vi.fn(async () => invoice),
}));
vi.mock("@/lib/invoice-artifacts", () => ({
  convertInvoiceWorkbookToPdf: vi.fn(async () => Buffer.from("regenerated-pdf")),
}));
vi.mock("@/lib/supabase/server", () => ({
  isSupabaseConfigured: vi.fn(() => true),
  createClient: vi.fn(async () => ({
    storage: {
      from: vi.fn(() => ({ download })),
    },
  })),
}));

describe("invoice PDF route", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 503 when the stored PDF object is unavailable and no workbook exists to regenerate from", async () => {
    const { GET } = await import("@/app/api/invoices/[id]/pdf/route");
    const response = await GET(new Request("http://localhost/api/invoices/c1111111-1111-4111-8111-111111111111/pdf"), {
      params: Promise.resolve({ id: invoice.id }),
    });

    expect(response.status).toBe(503);
    expect(await response.text()).toBe("Invoice PDF is unavailable");
    expect(download).toHaveBeenCalledWith("missing.pdf");
  });
});
