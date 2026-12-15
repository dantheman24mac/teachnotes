// @vitest-environment jsdom

import "fake-indexeddb/auto";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { deleteDB, openDB } from "idb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LessonEditor } from "@/components/lesson-editor";
import { OfflineProvider } from "@/components/offline-provider";
import { TimezoneAwareTodayAgenda } from "@/components/timezone-aware-today-agenda";
import { demoLessons } from "@/lib/demo-data";
import * as offline from "@/lib/offline";

const lesson = { ...demoLessons[0], status: "scheduled" as const, startsAt: new Date().toISOString() };
const today = {
  initialLessons: [lesson], monthEarnings: 0, completedCount: 0, billableCount: 0, timezone: "UTC",
  agenda: { start: Date.parse(lesson.startsAt), end: Date.parse(lesson.startsAt) + 60_000, fetchedAt: Date.now() },
};

function renderAgenda() {
  render(<OfflineProvider userId={crypto.randomUUID()}><TimezoneAwareTodayAgenda {...today} /></OfflineProvider>);
  return screen.getByRole<HTMLButtonElement>("button", { name: "Attended" });
}

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("")));
  vi.stubGlobal("navigator", { onLine: false });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("recording attendance", () => {
  it("disables both sets of instant actions and quick save until the device is ready", async () => {
    let finish!: () => void;
    vi.spyOn(offline, "prepareOfflineUser").mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    const queue = vi.spyOn(offline, "queueLessonPatch");
    const attended = renderAgenda();
    fireEvent.click(screen.getByRole("button", { name: /Quick edit/ }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "New note" } });
    const save = screen.getByRole<HTMLButtonElement>("button", { name: "Save note" });
    for (const button of document.querySelectorAll<HTMLButtonElement>(".status-buttons button")) {
      expect(button.disabled).toBe(true);
    }
    expect(save.disabled).toBe(true);
    fireEvent.click(attended);
    expect(queue).not.toHaveBeenCalled();
    finish();
    await waitFor(() => expect(attended.disabled).toBe(false));
    expect(save.disabled).toBe(false);
    fireEvent.click(attended);
    await waitFor(() => expect(attended.getAttribute("aria-pressed")).toBe("true"));
    expect(queue).toHaveBeenCalledOnce();
  });

  it("permits local saves even when the worker and initial sync never finish", async () => {
    const never = new Promise<never>(() => {});
    vi.stubGlobal("navigator", {
      onLine: true,
      serviceWorker: { register: vi.fn(async () => ({})), ready: never },
    });
    vi.stubGlobal("fetch", vi.fn(() => never));
    const sync = vi.spyOn(offline, "flushOutbox").mockReturnValue(never);
    const attended = renderAgenda();
    await waitFor(() => expect(sync).toHaveBeenCalledOnce());
    fireEvent.click(attended);
    await waitFor(() => expect(attended.getAttribute("aria-pressed")).toBe("true"));
    expect(await offline.pendingCount(offline.activeOfflineUserId()!)).toBe(1);
  });

  it("keeps attendance available if another tab blocks cleanup of an old account", async () => {
    const old = await openDB(offline.offlineDatabaseName(crypto.randomUUID()), 1);
    try {
      const attended = renderAgenda();
      await waitFor(() => expect(attended.disabled).toBe(false));
    } finally {
      old.close();
    }
  });

  it("reopens the database after an asynchronous open error", async () => {
    const user = crypto.randomUUID();
    const name = offline.offlineDatabaseName(user);
    const newerDatabase = await openDB(name, 3);
    newerDatabase.close();
    await expect(offline.prepareOfflineUser(user)).rejects.toMatchObject({ name: "VersionError" });
    await deleteDB(name);
    await offline.prepareOfflineUser(user);
    expect(await offline.pendingCount(user)).toBe(0);
  });

  it("allows retrying a failed database open without losing the quick note", async () => {
    vi.spyOn(indexedDB, "open").mockImplementationOnce(() => { throw new Error("Storage unavailable"); });
    const attended = renderAgenda();
    fireEvent.click(screen.getByRole("button", { name: /Quick edit/ }));
    const note = screen.getByRole<HTMLTextAreaElement>("textbox");
    fireEvent.change(note, { target: { value: "Practise chords" } });
    const retry = await screen.findByRole("button", { name: /retry/i });
    expect(attended.disabled).toBe(true);
    fireEvent.click(retry);
    await waitFor(() => expect(attended.disabled).toBe(false));
    expect(note.value).toBe("Practise chords");
    fireEvent.click(screen.getByRole("button", { name: "Save note" }));
    await screen.findByText("Saved");
  });

  it("leaves attendance unchanged on a failed write and allows another attempt", async () => {
    vi.spyOn(offline, "queueLessonPatch").mockRejectedValueOnce(new Error("Storage full"));
    const attended = renderAgenda();
    await waitFor(() => expect(attended.disabled).toBe(false));
    fireEvent.click(attended);
    expect((await screen.findByRole("alert")).textContent).toContain("Attendance was not saved");
    expect(attended.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(attended);
    await waitFor(() => expect(attended.getAttribute("aria-pressed")).toBe("true"));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("keeps the lesson draft but blocks Save until storage recovers", async () => {
    vi.spyOn(offline, "setOfflineSessionMarker").mockRejectedValueOnce(new Error("Access denied"));
    render(<OfflineProvider userId={crypto.randomUUID()}><LessonEditor initialLesson={lesson} /></OfflineProvider>);
    const save = screen.getByRole<HTMLButtonElement>("button", { name: "Save lesson" });
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Keep my draft" } });
    expect(save.disabled).toBe(true);
    fireEvent.click(await screen.findByRole("button", { name: /retry/i }));
    await waitFor(() => expect(save.disabled).toBe(false));
    fireEvent.click(save);
    await screen.findByRole("button", { name: "Saved" });
    expect((await offline.getCachedLesson(offline.activeOfflineUserId()!, lesson.id))?.notes).toBe("Keep my draft");
  });
});
