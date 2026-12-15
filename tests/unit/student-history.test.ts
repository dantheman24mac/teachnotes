// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Lesson } from "@/lib/types";

const mocks = vi.hoisted(() => ({
  createClient: vi.fn(),
  lessons: [] as Lesson[],
  requireApprovedUser: vi.fn(),
  supabaseConfigured: false,
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/demo-data", () => ({
  demoInvoices: [],
  demoLessons: mocks.lessons,
  demoSettings: { timezone: "Africa/Johannesburg" },
  demoStudents: [],
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: mocks.createClient,
  isSupabaseConfigured: () => mocks.supabaseConfigured,
}));
vi.mock("@/lib/auth", () => ({ requireApprovedUser: mocks.requireApprovedUser }));

import { StudentLessonHistory } from "@/components/student-lesson-history";
import {
  decodeLessonHistoryCursor,
  getLessonHistoryPage,
  getPreviousLessonNotes,
  getUpcomingLessons,
} from "@/lib/data";

const studentId = "11111111-1111-4111-8111-111111111111";

function lesson(index: number, startsAt: string, notes = `Note ${index}`): Lesson {
  return {
    id: `${index.toString(16).padStart(8, "0")}-0000-4000-8000-000000000000`,
    studentId,
    studentName: "Student",
    startsAt,
    durationMinutes: 60,
    rateCents: 10000,
    status: "attended",
    billingOverride: "default",
    notes,
    version: 1,
    syncRevision: index,
  };
}

describe("student lesson history queries", () => {
  beforeEach(() => {
    mocks.lessons.splice(0);
    mocks.supabaseConfigured = false;
    mocks.createClient.mockReset();
    mocks.requireApprovedUser.mockReset();
  });

  it("finds upcoming lessons independently of more than 50 historical lessons", async () => {
    const now = new Date("2026-09-05T10:00:00.000Z");
    for (let index = 1; index <= 60; index += 1) {
      mocks.lessons.push(lesson(index, new Date(now.getTime() - index * 60_000).toISOString()));
    }
    mocks.lessons.push(
      lesson(61, "2026-09-06T10:00:00.000Z"),
      lesson(62, "2026-09-05T11:00:00.000Z"),
      // Future attended lessons are preserved records, not upcoming scheduled ones.
      lesson(63, "2026-09-07T11:00:00.000Z"),
    );
    mocks.lessons.at(-3)!.status = "scheduled";
    mocks.lessons.at(-2)!.status = "scheduled";

    const [upcoming, history] = await Promise.all([
      getUpcomingLessons(studentId, now.toISOString()),
      getLessonHistoryPage({ studentId, before: now.toISOString() }),
    ]);

    expect(upcoming.map((item) => item.id)).toEqual([lesson(62, "").id, lesson(61, "").id]);
    expect(history.lessons).toHaveLength(20);
    expect(history.lessons[0].id).toBe(lesson(1, "").id);
  });

  it("includes unrecorded and note-free lessons across page boundaries", async () => {
    const recent = lesson(1, "2026-09-04T10:00:00.000Z", "");
    const missed = { ...lesson(2, "2026-08-01T10:00:00.000Z", ""), status: "scheduled" as const };
    mocks.lessons.push(recent, missed,
      { ...missed, studentId: "another-student", id: "other" },
      lesson(3, "2026-09-06T10:00:00.000Z", ""),
    );

    const first = await getLessonHistoryPage({ studentId, before: "2026-09-05T10:00:00.000Z", pageSize: 1 });
    expect(first.lessons).toEqual([recent]);
    const cursor = decodeLessonHistoryCursor(first.nextCursor!);
    const second = await getLessonHistoryPage({ studentId, cursor: cursor!, pageSize: 1 });
    expect(second).toEqual({ lessons: [missed], nextCursor: null });
  });

  it("filters before pagination in the notes view and lesson editor", async () => {
    const now = new Date("2026-09-05T10:00:00.000Z");
    for (let index = 1; index <= 25; index += 1) {
      mocks.lessons.push(lesson(index, new Date(now.getTime() - index * 60_000).toISOString(), ""));
    }
    for (let index = 26; index <= 50; index += 1) {
      mocks.lessons.push(lesson(index, new Date(now.getTime() - index * 60_000).toISOString()));
    }

    const page = await getLessonHistoryPage({ studentId, before: now.toISOString(), notesOnly: true });
    expect(await getPreviousLessonNotes(studentId, now.toISOString())).toEqual(page.lessons);

    expect(page.lessons).toHaveLength(20);
    expect(page.lessons.every((item) => Boolean(item.notes))).toBe(true);
    expect(page.lessons[0].id).toBe(lesson(26, "").id);
  });

  it("pages through duplicate timestamps without duplicates or skipped notes", async () => {
    const duplicateTime = "2026-09-04T10:00:00.123456+00:00";
    for (let index = 1; index <= 25; index += 1) mocks.lessons.push(lesson(index, duplicateTime));
    for (let index = 26; index <= 35; index += 1) {
      mocks.lessons.push(lesson(index, `2026-09-03T${String(35 - index).padStart(2, "0")}:00:00.000Z`));
    }

    const first = await getLessonHistoryPage({ studentId, before: "2026-09-05T10:00:00.000Z" });
    const cursor = decodeLessonHistoryCursor(first.nextCursor!);
    const second = await getLessonHistoryPage({ studentId, cursor: cursor! });
    const ids = [...first.lessons, ...second.lessons].map((item) => item.id);

    expect(cursor?.startsAt).toBe(duplicateTime);
    expect(first.lessons).toHaveLength(20);
    expect(second.lessons).toHaveLength(15);
    expect(new Set(ids).size).toBe(35);
    expect(ids).toEqual([...mocks.lessons].sort((left, right) =>
      right.startsAt.localeCompare(left.startsAt) || right.id.localeCompare(left.id),
    ).map((item) => item.id));
  });

  it("bounds cursor input without rejecting full-precision timestamps with offsets", () => {
    const cursor = {
      startsAt: "2026-09-04T23:59:59.123456+14:00",
      id: "ffffffff-ffff-4fff-bfff-ffffffffffff",
    };
    const encoded = Buffer.from(JSON.stringify(cursor)).toString("base64url");
    const oversized = Buffer.from(`${JSON.stringify(cursor)}${" ".repeat(256)}`).toString("base64url");

    expect(decodeLessonHistoryCursor(encoded)).toEqual(cursor);
    expect(decodeLessonHistoryCursor(oversized)).toBeNull();
  });

  it("uses the full timestamp precision in the Supabase cursor filter", async () => {
    const startsAt = "2026-09-04T10:00:00.123456+00:00";
    const cursor = decodeLessonHistoryCursor(Buffer.from(JSON.stringify({
      startsAt,
      id: lesson(20, startsAt).id,
    })).toString("base64url"));
    const query = {
      select: vi.fn(),
      eq: vi.fn(),
      is: vi.fn(),
      neq: vi.fn(),
      order: vi.fn(),
      limit: vi.fn(),
      or: vi.fn().mockResolvedValue({ data: [], error: null }),
    };
    query.select.mockReturnValue(query);
    query.eq.mockReturnValue(query);
    query.is.mockReturnValue(query);
    query.neq.mockReturnValue(query);
    query.order.mockReturnValue(query);
    query.limit.mockReturnValue(query);
    mocks.supabaseConfigured = true;
    mocks.createClient.mockResolvedValue({ from: vi.fn(() => query) });
    mocks.requireApprovedUser.mockResolvedValue({ user: { id: "owner" } });

    await getLessonHistoryPage({ studentId, cursor: cursor! });

    expect(query.eq).toHaveBeenCalledWith("student_id", studentId);
    expect(query.is).toHaveBeenCalledWith("deleted_at", null);
    expect(query.neq).not.toHaveBeenCalled();
    expect(query.or).toHaveBeenCalledWith(
      `starts_at.lt.${startsAt},and(starts_at.eq.${startsAt},id.lt.${cursor?.id})`,
    );
    await getLessonHistoryPage({ studentId, cursor: cursor!, notesOnly: true });
    expect(query.neq).toHaveBeenCalledWith("notes", "");
  });

  it("returns the latest notes strictly before a lesson", async () => {
    const lessonTime = new Date("2026-09-05T10:00:00.000Z");
    for (let index = 1; index <= 60; index += 1) {
      mocks.lessons.push(lesson(index, new Date(lessonTime.getTime() - index * 60_000).toISOString()));
    }
    mocks.lessons.push(lesson(61, lessonTime.toISOString(), "Same-time note"));

    const notes = await getPreviousLessonNotes(studentId, lessonTime.toISOString());

    expect(notes).toHaveLength(20);
    expect(notes.map((item) => item.id)).toEqual(
      Array.from({ length: 20 }, (_, index) => lesson(index + 1, "").id),
    );
  });
});

describe("student lesson history control", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("links both initial and paginated lessons to the correct editor in workspace time", async () => {
    const recent = lesson(1, "2026-09-04T10:00:00.000Z");
    const older = lesson(2, "2026-09-04T06:00:00.000Z", "");
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ lessons: [older], nextCursor: null })));
    vi.stubGlobal("fetch", fetchMock);

    render(createElement(StudentLessonHistory, {
      initialLessons: [recent],
      initialNextCursor: "cursor-one",
      studentId,
      timezone: "Africa/Johannesburg",
    }));
    expect(screen.getByRole("link", { name: /Open lesson.*12:00/ }).getAttribute("href")).toBe(`/lessons/${recent.id}`);
    fireEvent.click(screen.getByRole("button", { name: "Load older lessons" }));

    await waitFor(() => expect(screen.getByText("No lesson note.")).toBeTruthy());
    expect(screen.getByRole("link", { name: /Open lesson.*08:00/ }).getAttribute("href")).toBe(`/lessons/${older.id}`);
    expect(screen.queryByRole("button", { name: "Load older lessons" })).toBeNull();
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/lesson-history/${studentId}?cursor=cursor-one`,
      { credentials: "same-origin" },
    );
  });

  it("requests older pages with the same notes filter", async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ lessons: [], nextCursor: null }));
    vi.stubGlobal("fetch", fetchMock);
    render(createElement(StudentLessonHistory, {
      initialLessons: [lesson(1, "2026-09-04T10:00:00.000Z")],
      initialNextCursor: "cursor-one",
      studentId,
      timezone: "UTC",
      notesOnly: true,
    }));
    fireEvent.click(screen.getByRole("button", { name: "Load older lessons" }));
    await waitFor(() => expect(screen.queryByRole("button")).toBeNull());
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/lesson-history/${studentId}?cursor=cursor-one&history=notes`,
      { credentials: "same-origin" },
    );
  });
});
