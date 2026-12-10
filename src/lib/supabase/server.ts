import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

// True only when demo mode was explicitly enabled. Missing Supabase env
// without DEMO_MODE is a misconfiguration, not demo mode; deployed
// production/staging already fail loudly via assertEnvironmentConfiguration
// (see lib/runtime-environment.ts, enforced by the health route). Existing
// callers key off isSupabaseConfigured() and keep the local demo fallback
// when no env is set, so this split changes no caller behavior.
export function isDemoMode() {
  return process.env.DEMO_MODE === "true";
}

export function isSupabaseConfigured() {
  if (isDemoMode()) return false;
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  );
}

export async function createClient() {
  const cookieStore = await cookies();
  const url = process.env.SUPABASE_INTERNAL_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error("Supabase environment variables are missing");

  return createServerClient(url, key, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options),
          );
        } catch {
          // Server Components cannot set cookies. The proxy refreshes sessions.
        }
      },
    },
  });
}

export async function getCurrentUser() {
  if (!isSupabaseConfigured()) return null;
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  return data.user;
}
