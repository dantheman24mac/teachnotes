import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Invoice } from "@/lib/types";

const OWNER_ID = "owner-1";
const INVOICE_ID = "22222222-2222-4222-8222-222222222222";

const mocks = vi.hoisted(() => ({
  revalidatePath: vi.fn(),
  redirect: vi.fn(),
  requireApprovedUser: vi.fn(),
  getInvoice: vi.fn(),
  getInvoicePreview: vi.fn(),
  getBusinessSettings: vi.fn(),
  getStudent: vi.fn(),
  generateInvoiceArtifacts: vi.fn(),
  isSupabaseConfigured: vi.fn(),
  createClient: vi.fn(),
  rpc: vi.fn(),
  upload: vi.fn(),
  download: vi.fn(),
  update: vi.fn(),
  single: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("@/lib/auth", () => ({
  AuthorizationError: class AuthorizationError extends Error { constructor(public status: number) { super(); } },
  requireApprovedUser: mocks.requireApprovedUser,
}));
vi.mock("@/lib/data", () => ({
  getInvoice: mocks.getInvoice,
  getInvoicePreview: mocks.getInvoicePreview,
  getBusinessSettings: mocks.getBusinessSettings,
  getStudent: mocks.getStudent,
}));
vi.mock("@/lib/invoice-artifacts", () => ({
  generateInvoiceArtifacts: mocks.generateInvoiceArtifacts,
  INVOICE_ARTIFACT_MIME: {
    pdf: "application/pdf",
    xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  },
}));
vi.mock("@/lib/supabase/server", () => ({
  isSupabaseConfigured: mocks.isSupabaseConfigured,
  createClient: mocks.createClient,
}));

import { finalizeInvoice, retryInvoiceArtifacts } from "@/app/actions";

function invoiceFixture(overrides?: Partial<Invoice>): Invoice {
  return {
    id: INVOICE_ID,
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
    pdfPath: null,
    xlsxPath: null,
    lines: [],
    ...overrides,
  };
}

function artifactsFixture() {
  return {
    baseName: "INV-2026-0007",
    xlsx: Buffer.from("xlsx-bytes"),
    pdf: Buffer.from("pdf-bytes"),
  };
}

function finalizeFormData() {
  const formData = new FormData();
  formData.set("month", "2026-07");
  formData.set("kind", "consolidated");
  return formData;
}

function retryFormData(invoiceId: string = INVOICE_ID) {
  const formData = new FormData();
  formData.set("invoiceId", invoiceId);
  return formData;
}

function setupSupabase() {
  const updateChain: Record<string, unknown> = {};
  updateChain.eq = vi.fn(() => updateChain);
  updateChain.select = vi.fn(() => updateChain);
  updateChain.single = mocks.single;
  mocks.update.mockReturnValue(updateChain);
  const invoicesQuery = { update: mocks.update };
  const bucket = { upload: mocks.upload, download: mocks.download };
  mocks.createClient.mockResolvedValue({
    rpc: mocks.rpc,
    storage: { from: vi.fn(() => bucket) },
    from: vi.fn(() => invoicesQuery),
  });
  return { updateChain };
}

function setupHappyPath() {
  mocks.isSupabaseConfigured.mockReturnValue(true);
  mocks.requireApprovedUser.mockResolvedValue({ user: { id: OWNER_ID }, account: {} });
  mocks.rpc.mockResolvedValue({ data: INVOICE_ID, error: null });
  mocks.upload.mockResolvedValue({ error: null });
  mocks.single.mockResolvedValue({ error: null });
  return setupSupabase();
}

describe("finalizeInvoice artifact branch", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
    // Real redirect() throws; mirror that so control flow matches production.
    mocks.redirect.mockImplementation((url: string) => {
      throw Object.assign(new Error(`redirect:${url}`), { digest: "NEXT_REDIRECT" });
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("keeps the invoice finalized and redirects with ?artifact=failed when artifact generation fails", async () => {
    setupHappyPath();
    mocks.getInvoice.mockResolvedValue(invoiceFixture());
    const failure = new Error("LibreOffice unavailable");
    mocks.generateInvoiceArtifacts.mockRejectedValue(failure);

    await expect(finalizeInvoice(finalizeFormData())).rejects.toThrow(`redirect:/invoices/${INVOICE_ID}?artifact=failed`);

    // Finalization itself succeeded via the RPC; nothing rolls it back.
    expect(mocks.rpc).toHaveBeenCalledWith("finalize_invoice", {
      p_month: "2026-07",
      p_kind: "consolidated",
      p_student_id: null,
    });
    expect(mocks.generateInvoiceArtifacts).toHaveBeenCalledTimes(1);
    expect(mocks.upload).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/invoices");
    expect(mocks.revalidatePath).toHaveBeenCalledWith(`/invoices/${INVOICE_ID}`);
    expect(console.error).toHaveBeenCalledWith("Invoice artifact generation failed", {
      invoiceId: INVOICE_ID,
      artifactError: failure,
    });
  });

  it("redirects with ?artifact=failed when the finalized invoice cannot be reloaded", async () => {
    setupHappyPath();
    mocks.getInvoice.mockResolvedValue(null);

    await expect(finalizeInvoice(finalizeFormData())).rejects.toThrow(`redirect:/invoices/${INVOICE_ID}?artifact=failed`);

    expect(mocks.generateInvoiceArtifacts).not.toHaveBeenCalled();
  });

  it("redirects to the ready invoice when artifacts store successfully", async () => {
    setupHappyPath();
    mocks.getInvoice.mockResolvedValue(invoiceFixture());
    mocks.generateInvoiceArtifacts.mockResolvedValue(artifactsFixture());

    await expect(finalizeInvoice(finalizeFormData())).rejects.toThrow(`redirect:/invoices/${INVOICE_ID}`);

    expect(mocks.upload).toHaveBeenCalledWith(
      `${OWNER_ID}/${INVOICE_ID}/INV-2026-0007.xlsx`,
      Buffer.from("xlsx-bytes"),
      { contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", upsert: false },
    );
    expect(mocks.upload).toHaveBeenCalledWith(
      `${OWNER_ID}/${INVOICE_ID}/INV-2026-0007.pdf`,
      Buffer.from("pdf-bytes"),
      { contentType: "application/pdf", upsert: false },
    );
    expect(mocks.update).toHaveBeenCalledWith({
      xlsx_path: `${OWNER_ID}/${INVOICE_ID}/INV-2026-0007.xlsx`,
      pdf_path: `${OWNER_ID}/${INVOICE_ID}/INV-2026-0007.pdf`,
    });
    expect(mocks.redirect).toHaveBeenCalledWith(`/invoices/${INVOICE_ID}`);
  });

  it("redirects to /invoices without finalizing when Supabase is not configured", async () => {
    mocks.isSupabaseConfigured.mockReturnValue(false);

    await expect(finalizeInvoice(finalizeFormData())).rejects.toThrow("redirect:/invoices");

    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.requireApprovedUser).not.toHaveBeenCalled();
  });
});

describe("retryInvoiceArtifacts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.redirect.mockImplementation((url: string) => {
      throw Object.assign(new Error(`redirect:${url}`), { digest: "NEXT_REDIRECT" });
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("rejects invoices that are missing, not finalized, or not spreadsheet invoices", async () => {
    setupHappyPath();

    mocks.getInvoice.mockResolvedValue(null);
    await expect(retryInvoiceArtifacts(retryFormData())).rejects.toThrow("Invoice artifacts cannot be generated for this invoice");

    mocks.getInvoice.mockResolvedValue(invoiceFixture({ status: "draft" }));
    await expect(retryInvoiceArtifacts(retryFormData())).rejects.toThrow("Invoice artifacts cannot be generated for this invoice");

    mocks.getInvoice.mockResolvedValue(invoiceFixture({ documentFormat: "legacy_pdf" }));
    await expect(retryInvoiceArtifacts(retryFormData())).rejects.toThrow("Invoice artifacts cannot be generated for this invoice");

    expect(mocks.generateInvoiceArtifacts).not.toHaveBeenCalled();
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it("redirects with ?artifact=ready after a successful retry", async () => {
    setupHappyPath();
    mocks.getInvoice.mockResolvedValue(invoiceFixture());
    mocks.generateInvoiceArtifacts.mockResolvedValue(artifactsFixture());

    await expect(retryInvoiceArtifacts(retryFormData())).rejects.toThrow(`redirect:/invoices/${INVOICE_ID}?artifact=ready`);

    expect(mocks.upload).toHaveBeenCalledTimes(2);
    expect(mocks.revalidatePath).toHaveBeenCalledWith(`/invoices/${INVOICE_ID}`);
  });

  it("redirects with ?artifact=failed when the retry fails again", async () => {
    setupHappyPath();
    mocks.getInvoice.mockResolvedValue(invoiceFixture());
    const failure = new Error("storage unavailable");
    mocks.generateInvoiceArtifacts.mockRejectedValue(failure);

    await expect(retryInvoiceArtifacts(retryFormData())).rejects.toThrow(`redirect:/invoices/${INVOICE_ID}?artifact=failed`);

    expect(console.error).toHaveBeenCalledWith("Invoice artifact retry failed", {
      invoiceId: INVOICE_ID,
      artifactError: failure,
    });
  });

  it("treats an upload conflict with identical stored bytes as success", async () => {
    setupHappyPath();
    mocks.getInvoice.mockResolvedValue(invoiceFixture());
    const artifacts = artifactsFixture();
    mocks.generateInvoiceArtifacts.mockResolvedValue(artifacts);
    mocks.upload
      .mockResolvedValueOnce({ error: new Error("already exists") })
      .mockResolvedValue({ error: null });
    mocks.download.mockResolvedValue({ data: new Blob([artifacts.xlsx]), error: null });

    await expect(retryInvoiceArtifacts(retryFormData())).rejects.toThrow(`redirect:/invoices/${INVOICE_ID}?artifact=ready`);

    expect(mocks.download).toHaveBeenCalledWith(`${OWNER_ID}/${INVOICE_ID}/INV-2026-0007.xlsx`);
  });

  it("fails the retry when a conflicting upload has different stored bytes", async () => {
    setupHappyPath();
    mocks.getInvoice.mockResolvedValue(invoiceFixture());
    mocks.generateInvoiceArtifacts.mockResolvedValue(artifactsFixture());
    mocks.upload.mockResolvedValue({ error: new Error("already exists") });
    mocks.download.mockResolvedValue({ data: new Blob(["different-bytes"]), error: null });

    await expect(retryInvoiceArtifacts(retryFormData())).rejects.toThrow(`redirect:/invoices/${INVOICE_ID}?artifact=failed`);

    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("rejects a malformed invoice id before loading the invoice", async () => {
    setupHappyPath();

    await expect(retryInvoiceArtifacts(retryFormData("not-a-uuid"))).rejects.toThrow();
    expect(mocks.getInvoice).not.toHaveBeenCalled();
  });
});
