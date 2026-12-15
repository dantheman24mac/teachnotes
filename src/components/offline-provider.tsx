"use client";

import Link from "next/link";
import { CloudOff, RefreshCw, Wifi } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { flushOutbox, outboxStatus, prepareOfflineUser, setOfflineSessionMarker } from "@/lib/offline";

interface OfflineContextValue {
  online: boolean;
  pending: number;
  ready: boolean;
  userId: string;
  syncNow: () => Promise<void>;
}

const OfflineContext = createContext<OfflineContextValue>({ online: true, pending: 0, ready: false, userId: "demo", syncNow: async () => {} });
const subscribeToConnection = (callback: () => void) => {
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
};
const connectionSnapshot = () => navigator.onLine;
const serverConnectionSnapshot = () => true;

export function useOffline() {
  return useContext(OfflineContext);
}

export function OfflineProvider({ children, userId = "demo" }: { children: React.ReactNode; userId?: string }) {
  const online = useSyncExternalStore(subscribeToConnection, connectionSnapshot, serverConnectionSnapshot);
  const [{ count: pending, oversizedLessonId }, setOutbox] = useState<{ count: number; oversizedLessonId?: string }>({ count: 0 });
  const [syncing, setSyncing] = useState(false);
  const syncingRef = useRef(false);
  const [storage, setStorage] = useState<"preparing" | "ready" | "failed">("preparing");
  const ready = storage === "ready";

  const refresh = useCallback(async () => {
    if (!ready) return;
    try {
      setOutbox(await outboxStatus(userId));
    } catch {
      setStorage("failed");
    }
  }, [ready, userId]);

  const syncNow = useCallback(async () => {
    if (!ready || !navigator.onLine || syncingRef.current) return;
    syncingRef.current = true;
    setSyncing(true);
    try {
      await flushOutbox(userId);
    } catch {
      // The next reconnect/focus event retries with the outbox intact.
    } finally {
      syncingRef.current = false;
      setSyncing(false);
      await refresh();
    }
  }, [ready, refresh, userId]);

  useEffect(() => {
    // A worker may never activate. Re-prime the neutral shell after sign-out
    // independently of the local database and lesson controls.
    void navigator.serviceWorker?.register("/sw.js", { scope: "/", updateViaCache: "none" })
      .then(() => fetch("/offline.html", { cache: "reload", credentials: "same-origin" }))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (storage !== "preparing") return;
    let active = true;
    async function prepare() {
      await prepareOfflineUser(userId);
      if (!active) return;
      await setOfflineSessionMarker(userId);
      const initial = await outboxStatus(userId);
      if (!active) return;
      setOutbox(initial);
      setStorage("ready");
    }
    void prepare().catch(() => {
      if (active) setStorage("failed");
    });
    return () => { active = false; };
  }, [storage, userId]);

  useEffect(() => {
    if (!ready) return;
    void syncNow();
    const onFocus = () => void syncNow();
    const onOnline = () => void syncNow();
    window.addEventListener("focus", onFocus);
    window.addEventListener("online", onOnline);
    window.addEventListener("teachnotes:sync", refresh);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("teachnotes:sync", refresh);
    };
  }, [ready, refresh, syncNow]);

  return (
    <OfflineContext.Provider value={{ online, pending, ready, userId, syncNow }}>
      {children}
      {storage === "failed" ? (
        <div role="alert" className="connectivity is-offline">
          Device storage unavailable. Saving paused.
          <button type="button" onClick={() => setStorage("preparing")}>Retry</button>
        </div>
      ) : ready && online && oversizedLessonId ? (
        <Link className="connectivity is-offline" href={`/lessons/${oversizedLessonId}`}>
          {pending} waiting · Shorten lesson note
        </Link>
      ) : (
        <button className={`connectivity ${online ? "is-online" : "is-offline"}`} disabled={!ready} onClick={() => void syncNow()} type="button" aria-label="Connection and synchronization status">
          {online ? <Wifi size={15} /> : <CloudOff size={15} />}
          <span>{!ready ? "Preparing…" : online ? (pending ? `${pending} waiting` : "Synced") : `${pending} offline edit${pending === 1 ? "" : "s"}`}</span>
          {syncing && <RefreshCw size={14} className="spin" />}
        </button>
      )}
    </OfflineContext.Provider>
  );
}
