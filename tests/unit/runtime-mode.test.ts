import { afterEach, describe, expect, it, vi } from "vitest";
import { isDemoMode, isSupabaseConfigured } from "@/lib/supabase/server";

describe("runtime mode", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("forces the demo to ignore Supabase configuration", () => {
    vi.stubEnv("DEMO_MODE", "true");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://api.example.test");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "public-test-key");

    expect(isSupabaseConfigured()).toBe(false);
    expect(isDemoMode()).toBe(true);
  });

  it("reports configured Supabase outside demo mode", () => {
    vi.stubEnv("DEMO_MODE", "false");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://api.example.test");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "public-test-key");

    expect(isSupabaseConfigured()).toBe(true);
    expect(isDemoMode()).toBe(false);
  });

  it("does not treat missing Supabase env as explicit demo mode", () => {
    vi.stubEnv("DEMO_MODE", "false");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "");

    expect(isSupabaseConfigured()).toBe(false);
    expect(isDemoMode()).toBe(false);
  });
});
