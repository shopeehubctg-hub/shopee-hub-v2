"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { PackageUpdate, PackageUpdatePage } from "./package-updates-model";
import { PackageChangeBadge } from "./package-update-badge";
import "./package-updates.css";

type UpdateEntry = PackageUpdate & { storeName: string };
type UpdatePage = { entries: UpdateEntry[]; next: PackageUpdatePage["next"] };
type QueueState = { revision: number; page?: UpdatePage; error?: boolean };

const refreshInterval = 15_000;
const updateTime = new Intl.DateTimeFormat("en-MY", {
  timeZone: "Asia/Kuala_Lumpur", day: "numeric", month: "short", hour: "numeric", minute: "2-digit",
});

export function PackageUpdates({ refreshKey, onOpen }: { refreshKey: number; onOpen: (entry: PackageUpdate) => void }) {
  const titleId = useId();
  const dialogId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const activeLoad = useRef<AbortController | null>(null);
  const lastRefresh = useRef(0);
  const [queue, setQueue] = useState<QueueState>();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const current = queue?.revision === refreshKey ? queue : undefined;
  const page = current?.page;
  const pending = Boolean(page?.entries.length);

  const load = useCallback(async (cursor: UpdatePage["next"] = null) => {
    activeLoad.current?.abort();
    const controller = new AbortController();
    activeLoad.current = controller;
    if (!cursor) lastRefresh.current = Date.now();
    setQueue(previous => previous?.revision === refreshKey ? { revision: refreshKey, page: previous.page } : undefined);
    setLoading(true);
    try {
      const query = new URLSearchParams({ view: "queue", ...cursor });
      const response = await fetch("/api/package-updates?" + query, { cache: "no-store", signal: controller.signal });
      if (controller.signal.aborted) return;
      if (response.status === 401 || response.status === 403) {
        setQueue({ revision: refreshKey, error: true });
        return;
      }
      if (!response.ok) throw new Error("Package updates could not load.");
      const result: UpdatePage = await response.json();
      if (controller.signal.aborted) return;
      setQueue(previous => ({
        revision: refreshKey,
        page: cursor && previous?.revision === refreshKey && previous.page
          ? { ...result, entries: [...previous.page.entries, ...result.entries] }
          : result,
      }));
    } catch {
      if (!controller.signal.aborted) {
        setQueue(previous => ({
          revision: refreshKey,
          page: previous?.revision === refreshKey ? previous.page : undefined,
          error: true,
        }));
      }
    } finally {
      if (activeLoad.current === controller) {
        activeLoad.current = null;
        if (!controller.signal.aborted) setLoading(false);
      }
    }
  }, [refreshKey]);

  const recheck = useCallback(() => {
    if (!activeLoad.current && Date.now() - lastRefresh.current >= refreshInterval) void load();
  }, [load]);

  useEffect(() => {
    void load();
    function onVisible() {
      if (document.visibilityState === "visible") recheck();
    }
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      activeLoad.current?.abort();
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [load, recheck]);

  function showNotifications() {
    dialog.current?.showModal();
    setOpen(true);
    recheck();
  }

  return <div className="package-notification">
    <button ref={trigger} className="package-notification-trigger" type="button"
      aria-label={pending ? "Notification Center, package updates pending" : "Notification Center"}
      aria-haspopup="dialog" aria-controls={dialogId} aria-expanded={open} title="Notification Center"
      onClick={showNotifications}>
      <svg aria-hidden="true" viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor"
        strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
        <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-8 12a2 2 0 0 0 4 0"/>
      </svg>
      {pending && <span className="package-notification-dot" aria-hidden="true"/>}
    </button>
    <dialog id={dialogId} ref={dialog} className="package-notification-dialog package-updates" aria-labelledby={titleId}
      onClose={() => { setOpen(false); trigger.current?.focus(); }}>
      <header className="package-notification-heading">
        <div><h2 id={titleId}>Notification Center</h2><p>Package updates · Your accessible stores</p></div>
        <button type="button" className="package-notification-close" aria-label="Close notifications" onClick={() => dialog.current?.close()}>×</button>
      </header>
      {current?.error && <p className="package-updates-state" role="alert">
        Could not load package updates. <button type="button" onClick={() => void load()}>Retry</button>
      </p>}
      {!page && !current?.error && <p className="package-updates-state" role="status">Loading package updates…</p>}
      {page && !pending && !current?.error && !loading && <p className="package-updates-state" role="status">No package updates to process.</p>}
      {pending && !current?.error && <ul className="package-updates-list">
        {page?.entries.map(entry => <li key={entry.versionId}>
          <button type="button" className="package-updates-entry" onClick={() => {
            dialog.current?.close();
            onOpen(entry);
          }}>
            <span className="package-updates-main">
              <strong>{entry.packageName}</strong>
              <small>{entry.storeName}<span aria-hidden="true"> · </span><time dateTime={entry.savedAt}>{updateTime.format(new Date(entry.savedAt))}</time></small>
            </span>
          </button>
          <PackageChangeBadge update={entry} />
        </li>)}
      </ul>}
      {page?.next && !current?.error && <button className="package-updates-more" type="button" disabled={loading} onClick={() => void load(page.next)}>
        {loading ? "Loading…" : "Show more updates"}
      </button>}
    </dialog>
  </div>;
}
