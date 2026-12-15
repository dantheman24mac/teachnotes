// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { SignOutButton } from "@/components/sign-out-button";

const mocks = vi.hoisted(() => ({
  activeOfflineUserId: () => "teacher",
  clearOfflineData: vi.fn(async () => {}),
  pendingCount: vi.fn(),
  signOut: vi.fn(),
}));
vi.mock("@/app/login/actions", () => ({ signOut: mocks.signOut }));
vi.mock("@/lib/offline", () => mocks);

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it("keeps queued edits when the teacher cancels sign-out", async () => {
  mocks.pendingCount.mockResolvedValue(1);
  render(<SignOutButton />);
  fireEvent.click(screen.getByRole("button", { name: /Sign out and clear/ }));
  expect((await screen.findByRole("alert")).textContent).toContain("1 unsynced edit");
  fireEvent.click(screen.getByRole("button", { name: "Stay signed in" }));
  expect(mocks.clearOfflineData).not.toHaveBeenCalled();
  expect(mocks.signOut).not.toHaveBeenCalled();
});

it("asks before discarding unchecked edits and surfaces a failed request", async () => {
  mocks.pendingCount.mockRejectedValue(new Error("Storage unavailable"));
  mocks.signOut.mockRejectedValue(new Error("Offline"));
  render(<SignOutButton />);
  fireEvent.click(screen.getByRole("button", { name: /Sign out and clear/ }));
  expect((await screen.findByRole("alert")).textContent).toContain("Could not check");
  expect(mocks.clearOfflineData).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Sign out anyway" }));
  await screen.findByText(/Could not confirm sign-out/);
  expect(mocks.clearOfflineData).toHaveBeenCalledOnce();
  expect(mocks.signOut).toHaveBeenCalledOnce();
});
