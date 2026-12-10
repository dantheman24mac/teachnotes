import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  configured: true,
  createClient: vi.fn(),
  requireApprovedUser: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: mocks.createClient,
  isSupabaseConfigured: () => mocks.configured,
}));
vi.mock("@/lib/auth", () => ({ requireApprovedUser: mocks.requireApprovedUser }));

import { buildInvoiceLineRows, collectAllPages, getBusinessSettings, getInvoice, getInvoicePreview } from "@/lib/data";
import { demoSettings } from "@/lib/demo-data";

function clientReturning(result: { data: unknown; error: unknown }) {
  const query = {
    select: vi.fn(),
    eq: vi.fn(),
    maybeSingle: vi.fn(async () => result),
  };
  query.select.mockReturnValue(query);
  query.eq.mockReturnValue(query);
  return { from: vi.fn(() => query) };
}

describe("invoice data defaults", () => {
  beforeEach(() => {
    mocks.configured = true;
    mocks.createClient.mockReset();
    mocks.requireApprovedUser.mockReset();
    mocks.requireApprovedUser.mockResolvedValue({
      user: { id: "11111111-1111-4111-8111-111111111111", email: "real-user@example.test" },
    });
  });

  it("uses blank invoice details when a real account has no settings row", async () => {
    mocks.createClient.mockResolvedValue(clientReturning({ data: null, error: null }));

    await expect(getBusinessSettings()).resolves.toEqual({
      tutorName: "",
      tutorEmail: "",
      tutorPhone: "",
      tutorAddress: "",
      defaultPayerName: "",
      defaultPayerEmail: "",
      defaultPayerAddress: "",
      paymentTermsDays: 7,
      bankDetails: "",
      invoicePrefix: "INV",
      timezone: "Africa/Johannesburg",
      currency: "ZAR",
    });
  });

  it("reports settings query errors instead of treating them as a missing row", async () => {
    const queryError = new Error("settings query failed");
    mocks.createClient.mockResolvedValue(clientReturning({ data: null, error: queryError }));

    await expect(getBusinessSettings()).rejects.toBe(queryError);
  });

  it("maps an empty stored tutor snapshot to blank real details", async () => {
    mocks.createClient.mockResolvedValue(clientReturning({
      data: {
        id: "61000000-0000-4000-8000-000000000001",
        number: "INV-2026-0001",
        kind: "consolidated",
        status: "finalized",
        period_start: "2026-08-31T22:00:00.000Z",
        period_end: "2026-09-30T21:59:59.999Z",
        tutor_snapshot: {},
        recipient_snapshot: {},
        total_cents: 0,
        document_format: "spreadsheet_v1",
        invoice_lines: [],
      },
      error: null,
    }));

    const invoice = await getInvoice("61000000-0000-4000-8000-000000000001");

    expect(invoice?.tutorSnapshot.tutorName).toBe("");
    expect(invoice?.tutorSnapshot.tutorEmail).toBe("");
    expect(invoice?.tutorSnapshot.bankDetails).toBe("");
    expect(invoice?.tutorSnapshot.invoicePrefix).toBe("INV");
    expect(invoice?.recipientSnapshot).toEqual({ name: "", email: "", address: "" });
  });

  it("pages until a short page instead of stopping at the page size", async () => {
    const offsets: number[] = [];
    const items = [1, 2, 3, 4, 5];

    const result = await collectAllPages(
      async (offset, limit) => {
        offsets.push(offset);
        return items.slice(offset, offset + limit);
      },
      2,
    );

    expect(result).toEqual(items);
    expect(offsets).toEqual([0, 2, 4]);
  });

  it("fetches one more page when the total is an exact multiple of the page size", async () => {
    const offsets: number[] = [];
    const items = [1, 2, 3, 4];

    await expect(collectAllPages(async (offset, limit) => {
      offsets.push(offset);
      return items.slice(offset, offset + limit);
    }, 2)).resolves.toEqual(items);
    expect(offsets).toEqual([0, 2, 4]);
  });

  it("builds invoice line rows with the columns finalize_invoice inserts", () => {
    expect(buildInvoiceLineRows("invoice-1", [{
      lessonId: "lesson-1",
      studentName: "Ada",
      lessonDate: "2026-08-03T10:00:00.000Z",
      durationMinutes: 60,
      status: "attended",
      amountCents: 15000,
    }])).toEqual([{
      invoice_id: "invoice-1",
      lesson_id: "lesson-1",
      student_name: "Ada",
      lesson_date: "2026-08-03T10:00:00.000Z",
      duration_minutes: 60,
      lesson_status: "attended",
      amount_cents: 15000,
    }]);
    // Draft lines are released snapshots: active lines would claim the lesson and
    // make finalize_invoice skip it.
    expect(buildInvoiceLineRows("invoice-1", [{
      lessonId: "lesson-1",
      studentName: "Ada",
      lessonDate: "2026-08-03T10:00:00.000Z",
      durationMinutes: 60,
      status: "attended",
      amountCents: 15000,
    }], "2026-08-04T10:00:00.000Z")[0]).toMatchObject({ released_at: "2026-08-04T10:00:00.000Z" });
  });

  it("previews every lesson in the period, past the 500 lesson page size", async () => {
    const rows = Array.from({ length: 1200 }, (_, index) => ({
      id: `lesson-${index}`,
      student_id: "student-1",
      starts_at: new Date(Date.UTC(2026, 7, 1) + index * 60_000).toISOString(),
      duration_minutes: 60,
      rate_cents: 100,
      status: "attended",
      billing_override: "default",
      notes: "",
      version: 1,
      sync_revision: 1,
      invoiced_at: null,
      students: { display_name: "Ada" },
    }));
    const ranges: Array<[number, number]> = [];
    const makeQuery = () => {
      let range: [number, number] | null = null;
      const query: Record<string, unknown> = {
        select: vi.fn(() => query),
        is: vi.fn(() => query),
        order: vi.fn(() => query),
        gte: vi.fn(() => query),
        lte: vi.fn(() => query),
        eq: vi.fn(() => query),
        limit: vi.fn(() => query),
        range: vi.fn((from: number, to: number) => {
          range = [from, to];
          ranges.push(range);
          return query;
        }),
        then: (resolve: (value: { data: unknown[]; error: null }) => void) => {
          resolve({ data: range ? rows.slice(range[0], range[1] + 1) : rows, error: null });
        },
      };
      return query;
    };
    mocks.createClient.mockResolvedValue({ from: vi.fn(() => makeQuery()) });

    const preview = await getInvoicePreview("2026-08", undefined, demoSettings);

    expect(preview.lessons).toHaveLength(1200);
    expect(preview.totalCents).toBe(120_000);
    expect(preview.lines).toHaveLength(1200);
    expect(preview.lines[0]).toEqual({
      lessonId: "lesson-0",
      studentName: "Ada",
      lessonDate: rows[0].starts_at,
      durationMinutes: 60,
      status: "attended",
      amountCents: 100,
    });
    expect(ranges).toEqual([[0, 499], [500, 999], [1000, 1499]]);
  });

  it("keeps the populated settings in demo mode", async () => {
    mocks.configured = false;

    await expect(getBusinessSettings()).resolves.toBe(demoSettings);
    expect(mocks.requireApprovedUser).not.toHaveBeenCalled();
  });
});
