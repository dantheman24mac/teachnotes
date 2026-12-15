// @vitest-environment jsdom

import "fake-indexeddb/auto";
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { cacheLessons, getCachedLesson, pendingCount } from "@/lib/offline";
import { LESSON_NOTE_LIMIT } from "@/lib/lesson-schema";
import { demoLessons } from "@/lib/demo-data";

it("keeps oversized text editable in the standalone offline page until it fits the API limit", async () => {
  const user = crypto.randomUUID();
  const lesson = { ...demoLessons[0], startsAt: new Date().toISOString() };
  localStorage.setItem("teachnotes-active-user", user);
  await cacheLessons(user, [lesson]);
  document.body.innerHTML = readFileSync("public/offline.html", "utf8");
  window.eval(document.querySelector("script")!.textContent!);
  const note = await vi.waitFor(() => {
    const element = document.querySelector("textarea");
    if (!element) throw new Error("Waiting for cached lesson");
    return element;
  });
  note.value = "x".repeat(LESSON_NOTE_LIMIT + 1);
  note.dispatchEvent(new Event("change"));
  expect(note.getAttribute("aria-invalid")).toBe("true");
  expect(await pendingCount(user)).toBe(0);
  expect((await getCachedLesson(user, lesson.id))?.notes).toBe(lesson.notes);

  note.value = note.value.slice(1);
  note.dispatchEvent(new Event("change"));
  expect(note.getAttribute("aria-invalid")).toBe("false");
  await vi.waitFor(async () => expect(await pendingCount(user)).toBe(1));
  expect((await getCachedLesson(user, lesson.id))?.notes).toBe(note.value);
});
