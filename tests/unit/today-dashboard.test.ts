import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Lesson } from "@/lib/types";

const mocks = vi.hoisted(() => ({
  getBusinessSettings: vi.fn(),
  getLessons: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock(import("@/lib/data"), async (importOriginal) => ({
  ...await importOriginal(),
  ...mocks,
}));

import { getTimezoneAwareTodayDashboard } from "@/lib/timezone-data";

function lesson(overrides: Partial<Lesson>): Lesson {
  return {
    id: crypto.randomUUID(),
    studentId: "11111111-1111-4111-8111-111111111111",
    studentName: "Student",
    startsAt: "2026-09-05T07:00:00.000Z",
    durationMinutes: 60,
    rateCents: 10000,
    status: "attended",
    billingOverride: "default",
    notes: "",
    version: 1,
    syncRevision: 1,
    ...overrides,
  };
}

describe("today dashboard", () => {
  beforeEach(() => {
    mocks.getLessons.mockReset();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-05T10:00:00.000Z"));
    mocks.getBusinessSettings.mockResolvedValue({ timezone: "Africa/Johannesburg" });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("includes today's lessons and all monthly totals beyond the first 500 rows", async () => {
    const earlier = Array.from({ length: 500 }, () => lesson({ startsAt: "2026-09-03T10:00:00.000Z" }));
    const today = [
      lesson({ startsAt: "2026-09-04T22:00:00.000Z", rateCents: 15000, invoiced: true }),
      lesson({ status: "no_show", rateCents: 8000 }),
    ];
    const tomorrow = lesson({ startsAt: "2026-09-05T22:00:00.000Z", status: "scheduled" });
    mocks.getLessons.mockResolvedValueOnce(earlier).mockResolvedValueOnce([...today, tomorrow]);

    const dashboard = await getTimezoneAwareTodayDashboard();

    const period = { from: "2026-08-31T22:00:00.000Z", to: "2026-09-30T21:59:59.999Z" };
    expect(mocks.getLessons.mock.calls).toEqual([
      [{ ...period, offset: 0, limit: 500 }],
      [{ ...period, offset: 500, limit: 500 }],
    ]);
    expect(dashboard.agenda).toEqual({
      start: Date.parse("2026-09-04T22:00:00Z"),
      end: Date.parse("2026-09-05T22:00:00Z"),
      fetchedAt: Date.parse("2026-09-05T10:00:00Z"),
    });
    expect(dashboard.todayLessons).toEqual(today);
    expect(dashboard.monthEarnings).toBe(5_023_000);
    expect(dashboard.completedCount).toBe(501);
    expect(dashboard.billableCount).toBe(502);
  });

  it("does not return a partial schedule when a later page fails", async () => {
    mocks.getLessons
      .mockResolvedValueOnce(Array.from({ length: 500 }, () => lesson({})))
      .mockRejectedValueOnce(new Error("Page unavailable"));

    await expect(getTimezoneAwareTodayDashboard()).rejects.toThrow("Page unavailable");
  });

  it("includes invoiced billable lessons in monthly earnings and counts only attended lessons as completed", async () => {
    mocks.getLessons.mockResolvedValue([
      lesson({ rateCents: 10000 }),
      lesson({ rateCents: 20000, invoiced: true }),
      lesson({ rateCents: 30000, status: "no_show" }),
      lesson({ rateCents: 40000, status: "canceled_rescheduled" }),
    ]);

    const dashboard = await getTimezoneAwareTodayDashboard();

    expect(dashboard.monthEarnings).toBe(60000);
    expect(dashboard.completedCount).toBe(2);
    expect(dashboard.billableCount).toBe(3);
  });
});
