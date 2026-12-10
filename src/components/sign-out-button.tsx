"use client";

import { LogOut } from "lucide-react";
import { useState } from "react";
import { activeOfflineUserId, clearOfflineData, pendingCount } from "@/lib/offline";
import { createClient } from "@/lib/supabase/client";

export function SignOutButton() {
  const [unsynced, setUnsynced] = useState<number | null>(null);

  async function clearAndSignOut() {
    await Promise.allSettled([
      clearOfflineData(),
      "caches" in window
        ? caches.keys().then((keys) => Promise.all(keys.filter((key) => key.startsWith("teachnotes-")).map((key) => caches.delete(key))))
        : Promise.resolve(),
    ]);
    await createClient()?.auth.signOut().catch(() => undefined);
    window.location.assign("/login");
  }

  async function requestSignOut() {
    const userId = activeOfflineUserId();
    let count = 0;
    if (userId) {
      try {
        count = await pendingCount(userId);
      } catch {
        count = 0;
      }
    }
    if (count > 0) {
      setUnsynced(count);
      return;
    }
    await clearAndSignOut();
  }

  if (unsynced !== null) {
    return (
      <span>
        <span className="form-error" role="alert">
          {unsynced} unsynced edit{unsynced === 1 ? "" : "s"} on this device will be lost if you sign out now.
        </span>{" "}
        <button className="danger-button" onClick={() => void clearAndSignOut()} type="button">
          Sign out anyway
        </button>{" "}
        <button className="button-secondary" onClick={() => setUnsynced(null)} type="button">
          Stay signed in
        </button>
      </span>
    );
  }

  return <button onClick={() => void requestSignOut()} type="button"><LogOut size={16} /> Sign out and clear this device</button>;
}
