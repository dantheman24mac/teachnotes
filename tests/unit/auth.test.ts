import { beforeEach, describe, expect, it, vi } from "vitest";
import type { User } from "@supabase/supabase-js";

const mocks = vi.hoisted(() => ({
  isSupabaseConfigured: vi.fn(),
  createClient: vi.fn(),
  getUser: vi.fn(),
  from: vi.fn(),
  select: vi.fn(),
  eq: vi.fn(),
  maybeSingle: vi.fn(),
}));

vi.mock("server-only", () => ({}));
// React `cache()` memoizes per request in production; identity keeps each
// test isolated so mock changes between cases are always re-read.
vi.mock("react", () => ({ cache: (fn: unknown) => fn }));
vi.mock("@/lib/supabase/server", () => ({
  isSupabaseConfigured: mocks.isSupabaseConfigured,
  createClient: mocks.createClient,
}));

import {
  accountDestination,
  AuthorizationError,
  getAccountContext,
  requireAdminUser,
  requireApprovedUser,
  type Account,
} from "@/lib/auth";

const user = { id: "user-1", email: "teacher@example.test" } as User;

function accountRow(overrides: Record<string, unknown> = {}) {
  return {
    user_id: "user-1",
    email: "teacher@example.test",
    role: "user",
    status: "approved",
    must_change_password: false,
    is_protected: false,
    created_at: "2026-01-01T00:00:00.000Z",
    reviewed_at: "2026-01-02T00:00:00.000Z",
    reviewed_by: "admin-1",
    ...overrides,
  };
}

function setup(options: {
  configured?: boolean;
  user?: User | null;
  userError?: Error | null;
  row?: Record<string, unknown> | null;
  accountError?: Error | null;
} = {}) {
  mocks.isSupabaseConfigured.mockReturnValue(options.configured ?? true);
  mocks.getUser.mockResolvedValue({
    data: { user: options.user === undefined ? user : options.user },
    error: options.userError ?? null,
  });
  mocks.maybeSingle.mockResolvedValue({
    data: options.row === undefined ? accountRow() : options.row,
    error: options.accountError ?? null,
  });
  const query = { select: mocks.select, eq: mocks.eq, maybeSingle: mocks.maybeSingle };
  mocks.select.mockReturnValue(query);
  mocks.eq.mockReturnValue(query);
  mocks.from.mockReturnValue(query);
  mocks.createClient.mockResolvedValue({
    auth: { getUser: mocks.getUser },
    from: mocks.from,
  });
}

async function catchError(promise: Promise<unknown>) {
  return promise.catch((error: unknown) => error);
}

describe("getAccountContext", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns null without touching Supabase when it is not configured", async () => {
    setup({ configured: false });

    await expect(getAccountContext()).resolves.toBeNull();
    expect(mocks.createClient).not.toHaveBeenCalled();
  });

  it("returns null when there is no signed-in user or getUser errors", async () => {
    setup({ user: null });
    await expect(getAccountContext()).resolves.toBeNull();

    setup({ userError: new Error("auth unavailable") });
    await expect(getAccountContext()).resolves.toBeNull();
  });

  it("maps an approved account row onto the typed account", async () => {
    setup({ row: accountRow({ must_change_password: true, reviewed_at: null, reviewed_by: null }) });

    const context = await getAccountContext();

    expect(context?.user.id).toBe("user-1");
    expect(context?.account).toEqual({
      userId: "user-1",
      email: "teacher@example.test",
      role: "user",
      status: "approved",
      mustChangePassword: true,
      protectedAdmin: false,
      createdAt: "2026-01-01T00:00:00.000Z",
      reviewedAt: null,
      reviewedBy: null,
    });
    expect(mocks.from).toHaveBeenCalledWith("accounts");
    expect(mocks.eq).toHaveBeenCalledWith("user_id", "user-1");
  });

  it("returns a null account (not an error) when no account row exists", async () => {
    setup({ row: null });

    await expect(getAccountContext()).resolves.toEqual({ user, account: null });
  });

  it("propagates a Supabase accounts query error", async () => {
    const dbError = new Error("accounts table unavailable");
    setup({ accountError: dbError });

    await expect(getAccountContext()).rejects.toBe(dbError);
  });
});

describe("requireApprovedUser", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("passes an approved account that does not need a password change", async () => {
    setup();

    const context = await requireApprovedUser();

    expect(context.user.id).toBe("user-1");
    expect(context.account.status).toBe("approved");
    expect(context.account.mustChangePassword).toBe(false);
  });

  it("rejects pending and rejected accounts with 403", async () => {
    for (const status of ["pending", "rejected"]) {
      setup({ row: accountRow({ status }) });

      const error = await catchError(requireApprovedUser());

      expect(error).toBeInstanceOf(AuthorizationError);
      expect(error).toMatchObject({ status: 403, message: "Your account is not approved for application access" });
    }
  });

  it("rejects an approved account that must change its password with 403", async () => {
    setup({ row: accountRow({ must_change_password: true }) });

    const error = await catchError(requireApprovedUser());

    expect(error).toBeInstanceOf(AuthorizationError);
    expect(error).toMatchObject({ status: 403 });
  });

  it("rejects a signed-in user with no account row with 403", async () => {
    setup({ row: null });

    const error = await catchError(requireApprovedUser());

    expect(error).toBeInstanceOf(AuthorizationError);
    expect(error).toMatchObject({ status: 403 });
  });

  it("rejects signed-out requests with 401", async () => {
    setup({ user: null });

    const error = await catchError(requireApprovedUser());

    expect(error).toBeInstanceOf(AuthorizationError);
    expect(error).toMatchObject({ status: 401, message: "You must be signed in" });
  });

  it("rejects with 401 when Supabase is not configured", async () => {
    setup({ configured: false });

    const error = await catchError(requireApprovedUser());

    expect(error).toBeInstanceOf(AuthorizationError);
    expect(error).toMatchObject({ status: 401 });
  });

  it("propagates a Supabase accounts query error instead of masking it as 403", async () => {
    const dbError = new Error("accounts table unavailable");
    setup({ accountError: dbError });

    await expect(requireApprovedUser()).rejects.toBe(dbError);
  });
});

describe("requireAdminUser", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("passes an approved admin", async () => {
    setup({ row: accountRow({ role: "admin", is_protected: true }) });

    const context = await requireAdminUser();

    expect(context.account.role).toBe("admin");
    expect(context.account.protectedAdmin).toBe(true);
  });

  it("rejects an approved non-admin with 403", async () => {
    setup();

    const error = await catchError(requireAdminUser());

    expect(error).toBeInstanceOf(AuthorizationError);
    expect(error).toMatchObject({ status: 403, message: "Administrator access is required" });
  });
});

describe("accountDestination", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("routes each account state to its landing page", () => {
    const account = (overrides: Partial<Account> = {}): Account => ({
      userId: "user-1",
      email: "teacher@example.test",
      role: "user",
      status: "approved",
      mustChangePassword: false,
      protectedAdmin: false,
      createdAt: "2026-01-01T00:00:00.000Z",
      reviewedAt: null,
      reviewedBy: null,
      ...overrides,
    });

    expect(accountDestination(null)).toBe("/login");
    expect(accountDestination({ user, account: null })).toBe("/pending");
    expect(accountDestination({ user, account: account({ status: "pending" }) })).toBe("/pending");
    expect(accountDestination({ user, account: account({ status: "rejected" }) })).toBe("/pending");
    expect(accountDestination({ user, account: account({ mustChangePassword: true }) })).toBe("/change-password");
    expect(accountDestination({ user, account: account() })).toBe("/today");
  });
});
