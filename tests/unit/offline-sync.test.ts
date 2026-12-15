import "fake-indexeddb/auto";
import { openDB } from "idb";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  cacheLessons,
  flushOutbox,
  getCachedLesson,
  getCachedLessons,
  offlineDatabaseName,
  outboxStatus,
  pendingCount,
  prepareOfflineUser,
  queueLessonPatch,
} from "@/lib/offline";
import type { Lesson, SyncOperation } from "@/lib/types";

const lesson = (overrides: Partial<Lesson> = {}): Lesson => ({
  id: crypto.randomUUID(),
  studentId: crypto.randomUUID(),
  studentName: "Test student",
  startsAt: "2026-09-07T10:00:00.000Z",
  durationMinutes: 60,
  rateCents: 50000,
  status: "scheduled",
  billingOverride: "default",
  notes: "",
  version: 1,
  syncRevision: 1,
  ...overrides,
});

function userId() {
  return crypto.randomUUID();
}

function successfulSync() {
  const serverLessons = new Map<string, Lesson>();
  return vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
    const operations = (JSON.parse(String(init?.body)) as { operations: SyncOperation[] }).operations;
    const applied = operations.map((operation) => {
      const current = serverLessons.get(operation.lessonId) ?? lesson({ id: operation.lessonId });
      const updated = { ...current, ...operation.patch, version: current.version + 1, syncRevision: current.syncRevision + 1 };
      serverLessons.set(operation.lessonId, updated);
      return { operationId: operation.id, lesson: updated };
    });
    return Response.json({ applied, conflicts: [] });
  });
}

describe("offline lesson sync", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: { onLine: true } });
    Object.defineProperty(globalThis, "window", { configurable: true, value: new EventTarget() });
  });

  it("rejects oversized notes before changing the local lesson or outbox", async () => {
    const user = userId();
    const initial = lesson();
    await cacheLessons(user, [initial]);
    await expect(queueLessonPatch(user, initial, { notes: "x".repeat(20_001) })).rejects.toThrow();
    expect(await pendingCount(user)).toBe(0);
    expect(await getCachedLesson(user, initial.id)).toEqual(initial);
    await queueLessonPatch(user, initial, { notes: "x".repeat(20_000) });
    expect(await pendingCount(user)).toBe(1);
  });

  it("syncs other fields and lessons while preserving an older client's oversized draft for correction", async () => {
    const user = userId();
    const initial = lesson();
    const other = lesson();
    const notes = "x".repeat(20_001);
    await cacheLessons(user, [initial, other]);
    const db = await openDB(offlineDatabaseName(user));
    const id = crypto.randomUUID();
    await db.put("outbox", {
      id, lessonId: initial.id, baseVersion: 1,
      patch: { notes, status: "attended", billingOverride: "non_billable" },
      clientTimestamp: "2025-01-01T00:00:00.000Z",
    });
    db.close();
    await queueLessonPatch(user, other, { status: "no_show" });
    const send = successfulSync();
    vi.stubGlobal("fetch", send);
    await flushOutbox(user);
    await flushOutbox(user);

    expect(send).toHaveBeenCalledOnce();
    const { operations } = JSON.parse(String(send.mock.calls[0][1]?.body));
    expect(operations).toHaveLength(2);
    expect(operations[0]).toMatchObject({ id, patch: { status: "attended", billingOverride: "non_billable" } });
    expect(operations[0].patch).not.toHaveProperty("notes");
    expect(await getCachedLesson(user, other.id)).toMatchObject({ status: "no_show" });
    await cacheLessons(user, [initial]);
    expect(await getCachedLesson(user, initial.id)).toMatchObject({ notes, status: "attended" });
    expect(await outboxStatus(user)).toEqual({ count: 1, oversizedLessonId: initial.id });

    await queueLessonPatch(user, initial, { notes: "Shortened" });
    await flushOutbox(user);
    expect(await pendingCount(user)).toBe(0);
    expect(await getCachedLesson(user, initial.id)).toMatchObject({
      notes: "Shortened", status: "attended", billingOverride: "non_billable",
    });
  });

  it("recovers a correction already queued behind an oversized note even across a failed retry", async () => {
    const user = userId();
    const initial = lesson();
    await cacheLessons(user, [initial]);
    const db = await openDB(offlineDatabaseName(user));
    await db.put("outbox", {
      id: crypto.randomUUID(), lessonId: initial.id, baseVersion: 1,
      patch: { notes: "x".repeat(20_001) }, clientTimestamp: "2025-01-01T00:00:00.000Z",
    });
    db.close();
    await queueLessonPatch(user, initial, { notes: "" });
    const send = successfulSync().mockResolvedValueOnce(new Response(null, { status: 503 }));
    vi.stubGlobal("fetch", send);
    await expect(flushOutbox(user)).rejects.toThrow("temporarily unavailable");
    expect(await pendingCount(user)).toBe(1);
    await flushOutbox(user);
    expect(send.mock.calls[1][1]?.body).toEqual(send.mock.calls[0][1]?.body);
    expect(await pendingCount(user)).toBe(0);
    expect(await getCachedLesson(user, initial.id)).toMatchObject({ notes: "" });
  });

  it("keeps consecutive attendance and note saves without self-conflicts", async () => {
    const user = userId();
    const initial = lesson();
    await prepareOfflineUser(user);
    await cacheLessons(user, [initial]);
    await queueLessonPatch(user, initial, { status: "attended" });
    await queueLessonPatch(user, initial, { notes: "Covered long division" });
    vi.stubGlobal("fetch", successfulSync());

    await flushOutbox(user);

    expect(await getCachedLesson(user, initial.id)).toMatchObject({ status: "attended", notes: "Covered long division", version: 3 });
    expect(await pendingCount(user)).toBe(0);
  });

  it("syncs queues larger than the API's 100-operation limit", async () => {
    const user = userId();
    const initial = lesson();
    await prepareOfflineUser(user);
    await cacheLessons(user, [initial]);
    for (let index = 0; index < 205; index += 1) await queueLessonPatch(user, initial, { notes: `Note ${index}` });
    const fetchMock = successfulSync();
    vi.stubGlobal("fetch", fetchMock);

    await flushOutbox(user);

    expect(fetchMock.mock.calls.map(([, init]) => (JSON.parse(String(init?.body)) as { operations: unknown[] }).operations.length)).toEqual([100, 100, 5]);
    expect(await getCachedLesson(user, initial.id)).toMatchObject({ notes: "Note 204", version: 206 });
  });

  it("preserves an edit queued while an earlier request is in flight", async () => {
    const user = userId();
    const initial = lesson();
    await prepareOfflineUser(user);
    await cacheLessons(user, [initial]);
    const first = await queueLessonPatch(user, initial, { status: "attended" });
    let finishFirst!: (response: Response) => void;
    let finishSecond!: (response: Response) => void;
    const firstResponse = new Promise<Response>((resolve) => { finishFirst = resolve; });
    const secondResponse = new Promise<Response>((resolve) => { finishSecond = resolve; });
    const fetchMock = vi.fn().mockReturnValueOnce(firstResponse).mockReturnValueOnce(secondResponse);
    vi.stubGlobal("fetch", fetchMock);

    const flushing = flushOutbox(user);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const second = await queueLessonPatch(user, first, { notes: "Typed during sync" });
    const firstOperation = (JSON.parse(String(fetchMock.mock.calls[0][1]?.body)) as { operations: SyncOperation[] }).operations[0];
    finishFirst(Response.json({ applied: [{ operationId: firstOperation.id, lesson: lesson({ id: initial.id, status: "attended", version: 2, syncRevision: 2 }) }], conflicts: [] }));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(await getCachedLesson(user, initial.id)).toMatchObject({ status: "attended", notes: "Typed during sync" });
    const secondOperation = (JSON.parse(String(fetchMock.mock.calls[1][1]?.body)) as { operations: SyncOperation[] }).operations[0];
    finishSecond(Response.json({ applied: [{ operationId: secondOperation.id, lesson: lesson({ id: initial.id, status: "attended", notes: "Typed during sync", version: 3, syncRevision: 3 }) }], conflicts: [] }));
    await flushing;
    expect(second.notes).toBe("Typed during sync");
    expect(await pendingCount(user)).toBe(0);
  });

  it("rejects a partial acknowledgement without changing the pending batch or caches", async () => {
    const user = userId();
    const initial = lesson();
    await prepareOfflineUser(user);
    await cacheLessons(user, [initial]);
    await queueLessonPatch(user, initial, { status: "attended" });
    const optimistic = await queueLessonPatch(user, initial, { notes: "Keep both edits" });
    let requestCount = 0;
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const operations = (JSON.parse(String(init?.body)) as { operations: SyncOperation[] }).operations;
      requestCount += 1;
      const acknowledged = requestCount === 1 ? operations.slice(0, 1) : operations;
      let serverLesson = initial;
      return Response.json({
        applied: acknowledged.map((operation) => {
          serverLesson = { ...serverLesson, ...operation.patch, version: serverLesson.version + 1, syncRevision: serverLesson.syncRevision + 1 };
          return { operationId: operation.id, lesson: serverLesson };
        }),
        conflicts: [],
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(flushOutbox(user)).rejects.toThrow("Sync response did not match requested operations");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(await pendingCount(user)).toBe(2);
    expect(await getCachedLesson(user, initial.id)).toEqual(optimistic);
    const db = await openDB(offlineDatabaseName(user));
    expect(await db.get("serverLessons", initial.id)).toEqual(initial);

    await flushOutbox(user);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(await pendingCount(user)).toBe(0);
    expect(await getCachedLesson(user, initial.id)).toMatchObject({ status: "attended", notes: "Keep both edits", version: 3, syncRevision: 3 });
    db.close();
  });

  it("rejects an acknowledgement for an edit queued while the request is in flight", async () => {
    const user = userId();
    const initial = lesson();
    await prepareOfflineUser(user);
    await cacheLessons(user, [initial]);
    const first = await queueLessonPatch(user, initial, { status: "attended" });
    let finishRequest!: (response: Response) => void;
    const response = new Promise<Response>((resolve) => { finishRequest = resolve; });
    const fetchMock = vi.fn().mockReturnValueOnce(response);
    vi.stubGlobal("fetch", fetchMock);

    const flushing = flushOutbox(user);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const optimistic = await queueLessonPatch(user, first, { notes: "Queued during sync" });
    const requested = (JSON.parse(String(fetchMock.mock.calls[0][1]?.body)) as { operations: SyncOperation[] }).operations[0];
    const db = await openDB(offlineDatabaseName(user));
    const pending = (await db.getAll("outbox")) as SyncOperation[];
    const unsent = pending.find((operation) => operation.id !== requested.id)!;
    finishRequest(Response.json({
      applied: [
        { operationId: requested.id, lesson: lesson({ id: initial.id, status: "attended", version: 2, syncRevision: 2 }) },
        { operationId: unsent.id, lesson: lesson({ id: initial.id, status: "attended", notes: "Queued during sync", version: 3, syncRevision: 3 }) },
      ],
      conflicts: [],
    }));

    await expect(flushing).rejects.toThrow("Sync response did not match requested operations");
    expect(await pendingCount(user)).toBe(2);
    expect(await getCachedLesson(user, initial.id)).toEqual(optimistic);
    expect(await db.get("serverLessons", initial.id)).toEqual(initial);
    db.close();
  });

  it("does not let stale page data overwrite pending edits after reload", async () => {
    const user = userId();
    const initial = lesson();
    await prepareOfflineUser(user);
    await cacheLessons(user, [initial]);
    await queueLessonPatch(user, initial, { notes: "Offline note" });

    await cacheLessons(user, [{ ...initial, notes: "Stale server note" }]);

    expect(await getCachedLesson(user, initial.id)).toMatchObject({ notes: "Offline note" });
    expect(await pendingCount(user)).toBe(1);
  });

  it("uses the newest server snapshot when a batch contains an older retry result", async () => {
    const user = userId();
    const initial = lesson();
    await prepareOfflineUser(user);
    await cacheLessons(user, [initial]);
    await queueLessonPatch(user, initial, { status: "attended" });
    await queueLessonPatch(user, initial, { notes: "Local note" });
    vi.stubGlobal("fetch", vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const operations = (JSON.parse(String(init?.body)) as { operations: SyncOperation[] }).operations;
      return Response.json({
        applied: [
          { operationId: operations[0].id, lesson: lesson({ id: initial.id, status: "attended", notes: "Current server note", version: 4, syncRevision: 4 }) },
          { operationId: operations[1].id, lesson: lesson({ id: initial.id, notes: "Historical retry", version: 3, syncRevision: 3 }) },
        ],
        conflicts: [],
      });
    }));

    await flushOutbox(user);

    expect(await getCachedLesson(user, initial.id)).toMatchObject({ status: "attended", notes: "Current server note", version: 4, syncRevision: 4 });
  });

  it("removes a lost optimistic edit after its historical acknowledgement", async () => {
    const user = userId();
    const serverLesson = lesson({ notes: "Server winner", version: 5, syncRevision: 5 });
    await prepareOfflineUser(user);
    await cacheLessons(user, [serverLesson]);
    await queueLessonPatch(user, serverLesson, { notes: "Lost optimistic edit" });
    vi.stubGlobal("fetch", vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const [operation] = (JSON.parse(String(init?.body)) as { operations: SyncOperation[] }).operations;
      return Response.json({
        applied: [{ operationId: operation.id, lesson: lesson({ id: serverLesson.id, notes: "Old snapshot", version: 3, syncRevision: 3 }) }],
        conflicts: [],
      });
    }));

    await flushOutbox(user);

    expect(await getCachedLesson(user, serverLesson.id)).toMatchObject({ notes: "Server winner", version: 5, syncRevision: 5 });
    expect(await pendingCount(user)).toBe(0);
  });

  it("keeps demo edits across separate sync requests without shared server state", async () => {
    const user = userId();
    const initial = lesson({ syncRevision: 8 });
    await prepareOfflineUser(user);
    await cacheLessons(user, [initial]);
    vi.stubGlobal("fetch", vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const [operation] = (JSON.parse(String(init?.body)) as { operations: SyncOperation[] }).operations;
      return Response.json({
        applied: [{ operationId: operation.id, lesson: { ...initial, ...operation.patch, version: 2, syncRevision: 108 } }],
        conflicts: [],
      }, { headers: { "x-teachnotes-demo": "true" } });
    }));

    await queueLessonPatch(user, initial, { status: "attended" });
    await flushOutbox(user);
    await queueLessonPatch(user, initial, { notes: "Saved separately" });
    await flushOutbox(user);

    expect(await getCachedLesson(user, initial.id)).toMatchObject({ status: "attended", notes: "Saved separately" });
  });

  it("drops operations for lessons deleted on the server and purges their cached copies", async () => {
    const user = userId();
    const kept = lesson();
    const gone = lesson();
    await prepareOfflineUser(user);
    await cacheLessons(user, [kept, gone]);
    await queueLessonPatch(user, kept, { status: "attended" });
    await queueLessonPatch(user, gone, { notes: "Will never land" });
    vi.stubGlobal("fetch", vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const operations = (JSON.parse(String(init?.body)) as { operations: SyncOperation[] }).operations;
      const byLesson = new Map(operations.map((operation) => [operation.lessonId, operation]));
      return Response.json({
        applied: [{ operationId: byLesson.get(kept.id)!.id, lesson: { ...kept, status: "attended", version: 2, syncRevision: 2 } }],
        conflicts: [],
        rejected: [{ operationId: byLesson.get(gone.id)!.id, lessonId: gone.id, reason: "lesson_not_found" }],
      });
    }));

    await flushOutbox(user);

    expect(await pendingCount(user)).toBe(0);
    expect(await getCachedLesson(user, kept.id)).toMatchObject({ status: "attended" });
    expect(await getCachedLesson(user, gone.id)).toBeUndefined();
    const db = await openDB(offlineDatabaseName(user));
    expect(await db.get("serverLessons", gone.id)).toBeUndefined();
    db.close();
  });

  it("keeps a deleted lesson visible while a newer edit for it is still pending", async () => {
    const user = userId();
    const initial = lesson();
    await prepareOfflineUser(user);
    await cacheLessons(user, [initial]);
    await queueLessonPatch(user, initial, { status: "attended" });
    let finishFirst!: (response: Response) => void;
    let finishSecond!: (response: Response) => void;
    const firstResponse = new Promise<Response>((resolve) => { finishFirst = resolve; });
    const secondResponse = new Promise<Response>((resolve) => { finishSecond = resolve; });
    const fetchMock = vi.fn().mockReturnValueOnce(firstResponse).mockReturnValueOnce(secondResponse);
    vi.stubGlobal("fetch", fetchMock);

    const flushing = flushOutbox(user);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const optimistic = await queueLessonPatch(user, initial, { notes: "Typed during sync" });
    const requested = (JSON.parse(String(fetchMock.mock.calls[0][1]?.body)) as { operations: SyncOperation[] }).operations;
    expect(requested).toHaveLength(1);
    const db = await openDB(offlineDatabaseName(user));
    const pending = (await db.getAll("outbox")) as SyncOperation[];
    db.close();
    const unsent = pending.find((operation) => operation.id !== requested[0].id)!;
    finishFirst(Response.json({
      applied: [],
      conflicts: [],
      rejected: [{ operationId: requested[0].id, lessonId: initial.id, reason: "lesson_not_found" }],
    }));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));

    expect(await getCachedLesson(user, initial.id)).toEqual(optimistic);
    expect(await pendingCount(user)).toBe(1);

    finishSecond(Response.json({
      applied: [],
      conflicts: [],
      rejected: [{ operationId: unsent.id, lessonId: initial.id, reason: "lesson_not_found" }],
    }));
    await flushing;

    expect(await pendingCount(user)).toBe(0);
    expect(await getCachedLesson(user, initial.id)).toBeUndefined();
  });

  it("returns cached lessons sorted by start time then id", async () => {
    const user = userId();
    await prepareOfflineUser(user);
    const late = lesson({ startsAt: "2026-09-07T12:00:00.000Z" });
    const earlyB = lesson({ id: "22222222-2222-4222-8222-222222222222", startsAt: "2026-09-07T10:00:00.000Z" });
    const earlyA = lesson({ id: "11111111-1111-4111-8111-111111111111", startsAt: "2026-09-07T10:00:00.000Z" });
    await cacheLessons(user, [late, earlyB, earlyA]);

    expect((await getCachedLessons(user)).map((item) => item.id)).toEqual([earlyA.id, earlyB.id, late.id]);
  });

  it("deletes other users' databases when a new user prepares", async () => {
    const other = userId();
    const current = userId();
    await prepareOfflineUser(other);
    await cacheLessons(other, [lesson()]);

    await prepareOfflineUser(current);

    const names = (await indexedDB.databases()).map((entry) => entry.name);
    expect(names).toContain(offlineDatabaseName(current));
    expect(names).not.toContain(offlineDatabaseName(other));
  });
});
