"use client";

import { LogOut } from "lucide-react";
import { unstable_rethrow } from "next/navigation";
import { useState, useTransition } from "react";
import { signOut } from "@/app/login/actions";
import { activeOfflineUserId, clearOfflineData, pendingCount } from "@/lib/offline";

export function SignOutButton() {
  const [warning, setWarning] = useState("");
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();

  function requestSignOut(discard = false) {
    setError("");
    startTransition(async () => {
      if (!discard) {
        try {
          const userId = activeOfflineUserId();
          const count = userId ? await pendingCount(userId) : 0;
          if (count > 0) {
            setWarning(`${count} unsynced edit${count === 1 ? "" : "s"} on this device will be lost if you sign out now.`);
            return;
          }
        } catch {
          setWarning("Could not check for unsynced edits. Signing out may discard them.");
          return;
        }
      }

      setWarning("");
      await Promise.allSettled([
        clearOfflineData(),
        "caches" in window
          ? caches.keys().then((keys) => Promise.all(keys.filter((key) => key.startsWith("teachnotes-")).map((key) => caches.delete(key))))
          : Promise.resolve(),
      ]);
      try {
        const result = await signOut();
        setError(result.message);
      } catch (cause) {
        unstable_rethrow(cause);
        setError("Could not confirm sign-out. Check your connection and try again.");
      }
    });
  }

  if (warning) {
    return (
      <span>
        <span className="form-error" role="alert">{warning}</span>{" "}
        <button className="danger-button" disabled={pending} onClick={() => requestSignOut(true)} type="button">
          Sign out anyway
        </button>{" "}
        <button className="button-secondary" disabled={pending} onClick={() => setWarning("")} type="button">
          Stay signed in
        </button>
      </span>
    );
  }

  return (
    <>
      {error && <span className="form-error" role="alert">{error}</span>}
      <button disabled={pending} onClick={() => requestSignOut()} type="button">
        <LogOut size={16} /> {pending ? "Signing out…" : "Sign out and clear this device"}
      </button>
    </>
  );
}
