import { afterEach, expect, it, vi } from "vitest";
import { signOut } from "@/app/login/actions";
import { createClient } from "@/lib/supabase/server";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({
    getAll: () => Array.from(jar, ([name, value]) => ({ name, value })),
    set: (name: string, value: string) => value ? jar.set(name, value) : jar.delete(name),
  }),
}));
vi.mock("@/lib/auth", () => ({ getAccountContext: vi.fn() }));

afterEach(() => {
  jar.clear();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

async function signIn() {
  vi.stubEnv("SUPABASE_INTERNAL_URL", "http://kong:8000");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://api.example.test");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "test-key");
  const request = vi.fn().mockResolvedValueOnce(Response.json({
    user: { id: "teacher" },
    access_token: "test-access",
    refresh_token: "test-refresh",
    expires_in: 3600,
    token_type: "bearer",
  }));
  vi.stubGlobal("fetch", request);
  const client = await createClient();
  const { error } = await client.auth.signInWithPassword({ email: "teacher@example.test", password: "test" });
  expect(error).toBeNull();
  expect((await (await createClient()).auth.getSession()).data.session).toBeTruthy();
  return request;
}

it("ends the server session when internal and public Supabase hosts differ", async () => {
  const request = await signIn();
  request.mockResolvedValueOnce(new Response(null, { status: 204 }));

  await expect(signOut()).rejects.toThrow("NEXT_REDIRECT");

  expect(String(request.mock.calls.at(-1)?.[0])).toBe("http://kong:8000/auth/v1/logout?scope=local");
  expect((await (await createClient()).auth.getSession()).data.session).toBeNull();
});

it("reports a failed sign-out instead of redirecting to login", async () => {
  const request = await signIn();
  request.mockResolvedValueOnce(Response.json({ message: "Unavailable" }, { status: 400 }));
  await expect(signOut()).resolves.toMatchObject({ message: expect.stringContaining("Sign-out failed") });
});
