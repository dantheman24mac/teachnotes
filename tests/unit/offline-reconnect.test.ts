// @vitest-environment jsdom

import "fake-indexeddb/auto";
import { readFileSync } from "node:fs";
import { afterEach, expect, it, vi } from "vitest";
import { cacheLessons, pendingCount } from "@/lib/offline";
import { demoLessons } from "@/lib/demo-data";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("keeps the offline page open and attendance unchanged when a write aborts during reconnect", async () => {
  const user = crypto.randomUUID();
  const lesson = { ...demoLessons[0], startsAt: new Date().toISOString() };
  await cacheLessons(user, [lesson]);
  localStorage.setItem("teachnotes-active-user", user);
  const connection = { onLine: false };
  vi.stubGlobal("navigator", connection);
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ service: "teachnotes", ok: true })));
  document.body.innerHTML = readFileSync("public/offline.html", "utf8");
  window.eval(document.querySelector("script")!.textContent!);
  await vi.waitFor(() => expect(document.querySelector(".status-row button")).toBeTruthy());

  const get = IDBObjectStore.prototype.get;
  vi.spyOn(IDBObjectStore.prototype, "get").mockImplementationOnce(function (this: IDBObjectStore, key) {
    const request = get.call(this, key);
    request.addEventListener("success", () => this.transaction.abort());
    return request;
  });
  const attended = document.querySelector<HTMLButtonElement>(".status-row button")!;
  attended.click();
  connection.onLine = true;
  window.dispatchEvent(new Event("online"));
  expect(fetch).not.toHaveBeenCalled();

  await vi.waitFor(() => expect(document.querySelector(".saved")?.textContent).toContain("could not be saved"));
  expect(attended.classList.contains("active")).toBe(false);
  expect(await pendingCount(user)).toBe(0);
  window.dispatchEvent(new Event("online"));
  await vi.waitFor(() => expect(document.querySelector("#connection")?.textContent).toContain("Retry the unsaved edit"));
});
