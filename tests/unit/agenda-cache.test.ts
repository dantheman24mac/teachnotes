// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import "fake-indexeddb/auto";
import { openDB } from "idb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cacheLessons, flushOutbox, getCachedLesson, getCachedLessons, offlineDatabaseName,
  pendingCount, queueLessonPatch,
} from "@/lib/offline";
import { demoLessons } from "@/lib/demo-data";
import type { SyncOperation } from "@/lib/types";

const day = {
  start: Date.parse("2026-09-06T22:00:00Z"),
  end: Date.parse("2026-09-07T22:00:00Z"),
  fetchedAt: Date.parse("2026-09-07T09:00:00Z"),
};
const first = { ...demoLessons[0], startsAt: "2026-09-07T00:00:00+02:00" };
const second = { ...demoLessons[1], startsAt: "2026-09-07T13:00:00Z" };

describe("complete agenda cache", () => {
  beforeEach(() => {
    vi.stubGlobal("navigator", { onLine: true });
  });

  afterEach(() => { vi.unstubAllGlobals(); });

  it("prunes both caches only within the refreshed workspace day, even for an empty agenda", async () => {
    const user = crypto.randomUUID();
    const yesterday = { ...first, id: crypto.randomUUID(), startsAt: "2026-09-06T21:59:59Z" };
    const tomorrow = { ...second, id: crypto.randomUUID(), startsAt: "2026-09-07T22:00:00Z" };
    await cacheLessons(user, [yesterday, first, second, tomorrow]);
    await cacheLessons(user, [second], day);
    expect(await getCachedLessons(user)).toEqual([yesterday, second, tomorrow]);
    await cacheLessons(user, [], { ...day, fetchedAt: day.fetchedAt + 1 });
    expect(await getCachedLessons(user)).toEqual([yesterday, tomorrow]);
    const db = await openDB(offlineDatabaseName(user));
    expect(await db.get("serverLessons", first.id)).toBeUndefined();
    expect(await db.get("serverLessons", second.id)).toBeUndefined();
    db.close();
  });

  it("shows only the refreshed schedule when the standalone offline page opens", async () => {
    const user = crypto.randomUUID();
    const now = new Date();
    const startsAt = now.toISOString();
    const kept = { ...first, startsAt };
    localStorage.setItem("teachnotes-active-user", user);
    await cacheLessons(user, [kept, { ...second, startsAt }]);
    await cacheLessons(user, [kept], {
      start: new Date(now).setHours(0, 0, 0, 0),
      end: new Date(now).setHours(24, 0, 0, 0),
      fetchedAt: now.getTime(),
    });

    document.body.innerHTML = readFileSync("public/offline.html", "utf8");
    window.eval(document.querySelector("script")!.textContent!);
    await vi.waitFor(() => expect(document.querySelector("#lessons")?.textContent).toContain(first.studentName));
    expect(document.querySelector("#lessons")?.textContent).not.toContain(second.studentName);
  });

  it("never treats a single lesson load as a complete agenda", async () => {
    const user = crypto.randomUUID();
    await cacheLessons(user, [first, second], day);
    await cacheLessons(user, [{ ...second, notes: "Changed", syncRevision: second.syncRevision + 1 }]);
    expect(await getCachedLesson(user, first.id)).toEqual(first);
    expect((await getCachedLesson(user, second.id))?.notes).toBe("Changed");
  });

  it("ignores an older agenda that arrives after a refresh", async () => {
    const user = crypto.randomUUID();
    await cacheLessons(user, [second], day);
    await cacheLessons(user, [first], { ...day, fetchedAt: day.fetchedAt - 1 });
    expect(await getCachedLessons(user)).toEqual([second]);
  });

  it("retains queued edits separately and replays them when the moved lesson returns", async () => {
    const user = crypto.randomUUID();
    await cacheLessons(user, [first, second]);
    await queueLessonPatch(user, first, { notes: "Finish fractions" });
    await queueLessonPatch(user, second, { status: "attended" });
    await cacheLessons(user, [second], day);
    expect(await getCachedLessons(user)).toEqual([{ ...second, status: "attended" }]);
    expect(await pendingCount(user)).toBe(2);
    const moved = { ...first, startsAt: "2026-09-08T09:00:00Z", syncRevision: first.syncRevision + 1 };
    await cacheLessons(user, [moved]);
    expect(await getCachedLesson(user, first.id)).toEqual({ ...moved, notes: "Finish fractions" });
  });

  it("does not let a late sync response repopulate a removed agenda entry", async () => {
    const user = crypto.randomUUID();
    await cacheLessons(user, [first]);
    await queueLessonPatch(user, first, { status: "attended" });
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      const [operation] = JSON.parse(String(init.body)).operations as SyncOperation[];
      await cacheLessons(user, [], day);
      return Response.json({
        applied: [{ operationId: operation.id, lesson: { ...first, status: "attended" } }],
        conflicts: [],
      });
    });
    await flushOutbox(user);
    expect(await pendingCount(user)).toBe(0);
    expect(await getCachedLessons(user)).toEqual([]);
  });
});
