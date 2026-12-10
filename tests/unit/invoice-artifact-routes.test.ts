import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Invoice } from "@/lib/types";

const mocks = vi.hoisted(() => ({
  convertInvoiceWorkbookToPdf: vi.fn(),
  download: vi.fn(),
  getInvoice: vi.fn(),
  requireApprovedUser: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  AuthorizationError: class AuthorizationError extends Error { constructor(public status: number) { super(); } },
  requireApprovedUser: mocks.requireApprovedUser,
}));
vi.mock("@/lib/data", () => ({ getInvoice: mocks.getInvoice }));
vi.mock("@/lib/invoice-artifacts", () => ({ convertInvoiceWorkbookToPdf: mocks.convertInvoiceWorkbookToPdf }));
vi.mock("@/lib/supabase/server", () => ({
  isSupabaseConfigured: () => true,
  createClient: async () => ({ storage: { from: () => ({ download: mocks.download }) } }),
}));

import { GET as getPdf } from "@/app/api/invoices/[id]/pdf/route";
import { GET as getXlsx } from "@/app/api/invoices/[id]/xlsx/route";

function invoiceFixture(overrides?: Partial<Invoice>): Invoice {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    number: "INV-2026-0007",
    kind: "consolidated",
    status: "finalized",
    periodStart: "2026-07-01T00:00:00.000Z",
    periodEnd: "2026-07-31T23:59:59.999Z",
    recipientName: "Example Academy",
    recipientSnapshot: { name: "Example Academy", email: "", address: "" },
    tutorSnapshot: {
      tutorName: "Taylor Tutor", tutorEmail: "", tutorPhone: "", tutorAddress: "",
      defaultPayerName: "Example Academy", defaultPayerEmail: "", defaultPayerAddress: "",
      paymentTermsDays: 7, bankDetails: "", invoicePrefix: "INV", timezone: "Africa/Johannesburg", currency: "ZAR",
    },
    totalCents: 10000,
    issuedAt: "2026-08-01T00:00:00.000Z",
    dueAt: "2026-08-08T00:00:00.000Z",
    documentFormat: "spreadsheet_v1",
    pdfPath: "owner/invoice/INV-2026-0007.pdf",
    xlsxPath: "owner/invoice/INV-2026-0007.xlsx",
    lines: [],
    ...overrides,
  };
}

describe("invoice artifact download routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireApprovedUser.mockResolvedValue({ user: { id: "owner" } });
  });

  it("serves the private spreadsheet with safe download headers", async () => {
    mocks.getInvoice.mockResolvedValue(invoiceFixture());
    mocks.download.mockResolvedValue({ data: new Blob(["xlsx-bytes"]), error: null });

    const response = await getXlsx(new Request("https://example.test"), { params: Promise.resolve({ id: "11111111-1111-4111-8111-111111111111" }) });

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    expect(response.headers.get("content-disposition")).toBe('attachment; filename="INV-2026-0007.xlsx"');
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.download).toHaveBeenCalledWith("owner/invoice/INV-2026-0007.xlsx");
  });

  it("keeps legacy invoices PDF-only and reports missing new artifacts as retryable", async () => {
    mocks.getInvoice.mockResolvedValue(invoiceFixture({ documentFormat: "legacy_pdf", xlsxPath: null }));
    expect((await getXlsx(new Request("https://example.test"), { params: Promise.resolve({ id: "11111111-1111-4111-8111-111111111111" }) })).status).toBe(404);

    mocks.getInvoice.mockResolvedValue(invoiceFixture({ pdfPath: null, xlsxPath: null }));
    expect((await getPdf(new Request("https://example.test"), { params: Promise.resolve({ id: "11111111-1111-4111-8111-111111111111" }) })).status).toBe(409);
  });

  it("serves the stored PDF for a legacy invoice when one exists", async () => {
    mocks.getInvoice.mockResolvedValue(invoiceFixture({ documentFormat: "legacy_pdf", xlsxPath: null }));
    mocks.download.mockResolvedValue({ data: new Blob(["stored-pdf"]), error: null });

    const response = await getPdf(new Request("https://example.test"), { params: Promise.resolve({ id: "11111111-1111-4111-8111-111111111111" }) });

    expect(response.status).toBe(200);
    expect(response.headers.get("content-disposition")).toBe('attachment; filename="INV-2026-0007.pdf"');
    expect(mocks.download).toHaveBeenCalledWith("owner/invoice/INV-2026-0007.pdf");
    expect(mocks.convertInvoiceWorkbookToPdf).not.toHaveBeenCalled();
  });

  it("regenerates the PDF from the stored workbook via LibreOffice when pdf_path is missing but xlsx_path exists", async () => {
    mocks.getInvoice.mockResolvedValue(invoiceFixture({ documentFormat: "legacy_pdf", pdfPath: null }));
    mocks.download.mockResolvedValue({ data: new Blob(["xlsx-bytes"]), error: null });
    mocks.convertInvoiceWorkbookToPdf.mockResolvedValue(Buffer.from("%PDF-regenerated"));

    const response = await getPdf(new Request("https://example.test"), { params: Promise.resolve({ id: "11111111-1111-4111-8111-111111111111" }) });

    expect(response.status).toBe(200);
    expect(mocks.download).toHaveBeenCalledWith("owner/invoice/INV-2026-0007.xlsx");
    expect(mocks.convertInvoiceWorkbookToPdf).toHaveBeenCalledWith(Buffer.from("xlsx-bytes"));
    expect(Buffer.from(await response.arrayBuffer()).toString()).toBe("%PDF-regenerated");
  });

  it("returns 409 for a legacy invoice with neither stored PDF nor workbook", async () => {
    mocks.getInvoice.mockResolvedValue(invoiceFixture({ documentFormat: "legacy_pdf", pdfPath: null, xlsxPath: null }));

    const response = await getPdf(new Request("https://example.test"), { params: Promise.resolve({ id: "11111111-1111-4111-8111-111111111111" }) });

    expect(response.status).toBe(409);
    expect(mocks.convertInvoiceWorkbookToPdf).not.toHaveBeenCalled();
  });

  it("reports a missing stored PDF object as unavailable instead of rendering one", async () => {
    mocks.getInvoice.mockResolvedValue(invoiceFixture({ documentFormat: "legacy_pdf" }));
    mocks.download.mockResolvedValue({ data: null, error: new Error("missing") });

    const response = await getPdf(new Request("https://example.test"), { params: Promise.resolve({ id: "11111111-1111-4111-8111-111111111111" }) });

    expect(response.status).toBe(503);
    expect(mocks.convertInvoiceWorkbookToPdf).not.toHaveBeenCalled();
  });
});
