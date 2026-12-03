"use client";

import { useEffect, useRef, useState } from "react";
import type { PackageUpdate, PackageUpdatePage, PackageUpdateStore } from "./package-updates-model";
import { PackageChangeBadge } from "./package-update-badge";
import "./package-updates.css";

const endpoint = "/api/package-updates";
const dateTime = new Intl.DateTimeFormat("en-MY", {
  timeZone: "Asia/Kuala_Lumpur", month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
});
type OpenPackage = (entry: PackageUpdate) => void;

async function readUpdates<T>(params: URLSearchParams, signal: AbortSignal): Promise<T> {
  const response = await fetch(endpoint + "?" + params, { cache: "no-store", signal });
  if (!response.ok) throw Error("Could not load package updates.");
  return response.json();
}

function PackageUpdateDetails({ storeId, recent, onRead, onOpen }: {
  storeId: string; recent: boolean; onRead: () => void; onOpen: OpenPackage;
}) {
  const [page, setPage] = useState<PackageUpdatePage>();
  const [loadError, setLoadError] = useState(false);
  const [saving, setSaving] = useState("");
  const [saveError, setSaveError] = useState(false);
  const [loading, setLoading] = useState(false);
  const activeLoad = useRef<AbortController | undefined>(undefined);

  async function load(next: PackageUpdatePage["next"] = null) {
    activeLoad.current?.abort();
    const controller = new AbortController();
    activeLoad.current = controller;
    setLoadError(false);
    setLoading(true);
    try {
      const params = new URLSearchParams({ storeId, view: recent ? "recent" : "unread", ...(next ?? {}) });
      const result = await readUpdates<PackageUpdatePage>(params, controller.signal);
      if (controller.signal.aborted) return;
      setPage(current => next && current ? { ...result, entries: [...current.entries, ...result.entries] } : result);
    } catch {
      if (!controller.signal.aborted) setLoadError(true);
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    return () => activeLoad.current?.abort();
  }, [storeId, recent]);

  async function markRead(entry: PackageUpdate) {
    setSaving(entry.versionId);
    setSaveError(false);
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ versionId: entry.versionId }),
      });
      if (!response.ok) throw Error("Could not mark update as read.");
      setPage(current => current && { ...current, entries: recent
        ? current.entries.map(item => item.versionId === entry.versionId ? { ...item, read: true } : item)
        : current.entries.filter(item => item.versionId !== entry.versionId) });
      onRead();
    } catch {
      setSaveError(true);
    } finally {
      setSaving("");
    }
  }

  return <div className="package-updates-details">
    {loadError && <p role="alert">Could not load updates for this store. <button type="button" onClick={() => void load()}>Retry</button></p>}
    {saveError && <p role="alert">Could not mark this update as read. Try again.</p>}
    {loading && <p role="status">Loading updates…</p>}
    {page && !page.entries.length && !loading && !loadError && <p role="status">{recent ? "No recent package updates." : "No unread package updates."}</p>}
    {!!page?.entries.length && <ul className="package-updates-entries">
      {page.entries.map(entry => <li key={entry.versionId}>
        <div>
          <div className="package-change-name">
            <button type="button" className="package-updates-link" onClick={() => onOpen(entry)}>{entry.packageName}</button>
            <PackageChangeBadge update={entry} />
          </div>
          <small>{entry.sku && <>{entry.sku} · </>}v{entry.version} · <time dateTime={entry.savedAt}>{dateTime.format(new Date(entry.savedAt))}</time></small>
        </div>
        {entry.read ? <small>Read</small> : <button type="button" className="package-updates-read"
          aria-label={"Mark " + entry.packageName + " as read"} disabled={Boolean(saving) || loading} onClick={() => void markRead(entry)}>
          {saving === entry.versionId ? "Saving…" : "Mark as read"}
        </button>}
      </li>)}
    </ul>}
    {page?.next && !loadError && <button type="button" className="package-updates-link package-updates-more" disabled={loading}
      onClick={() => void load(page.next)}>Show more updates</button>}
  </div>;
}

export function PackageUpdates({ refreshKey, onOpen }: { refreshKey: number; onOpen: OpenPackage }) {
  const [recent, setRecent] = useState(false);
  const [snapshot, setSnapshot] = useState<{ recent: boolean; stores: PackageUpdateStore[] }>();
  const [loadError, setLoadError] = useState(false);
  const [sequence, setSequence] = useState(0);
  const [openStore, setOpenStore] = useState<string>();
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ view: recent ? "recent" : "unread" });
    setLoadError(false);
    void readUpdates<{ stores: PackageUpdateStore[] }>(params, controller.signal)
      .then(result => { if (!controller.signal.aborted) setSnapshot({ recent, stores: result.stores }); })
      .catch(() => { if (!controller.signal.aborted) setLoadError(true); });
    return () => controller.abort();
  }, [recent, refreshKey, sequence]);

  const stores = snapshot?.recent === recent ? snapshot.stores : undefined;
  const visible = showAll ? stores : stores?.slice(0, 4);
  const storeCount = stores?.length ?? 0;
  function selectView(nextRecent: boolean) {
    if (nextRecent === recent) return;
    setRecent(nextRecent);
    setOpenStore(undefined);
    setShowAll(false);
  }

  return <section className="card package-updates" aria-labelledby="package-updates-title">
    <header className="package-updates-header">
      <div>
        <h2 id="package-updates-title">Package Updates</h2>
        {!loadError && (stores ? <span role="status">
          {storeCount ? storeCount + (storeCount === 1 ? " store" : " stores") + (recent ? " updated · Last 30 days" : " with unread updates · Last 30 days")
            : recent ? "No package updates in the last 30 days." : "No unread package updates."}
        </span> : <span role="status">Loading package updates…</span>)}
      </div>
      <div className="package-updates-tabs" role="group" aria-label="Package update view">
        <button type="button" aria-pressed={!recent} onClick={() => selectView(false)}>Unread</button>
        <button type="button" aria-pressed={recent} onClick={() => selectView(true)}>Recent</button>
      </div>
    </header>
    {loadError && <p role="alert" className="package-updates-error">Could not load package updates. <button type="button" onClick={() => setSequence(value => value + 1)}>Retry</button></p>}
    {!loadError && !!visible?.length && <ul className="package-updates-stores">
      {visible.map(store => {
        const expanded = openStore === store.storeId;
        return <li key={store.storeId}>
          <button type="button" className="package-updates-store" aria-expanded={expanded} onClick={() => setOpenStore(expanded ? undefined : store.storeId)}>
            <span><strong>{store.storeName}</strong><small>{store.latest.packageName} · <time dateTime={store.latest.savedAt}>{dateTime.format(new Date(store.latest.savedAt))}</time></small></span>
            <span className="package-updates-counts">
              {store.newCount > 0 && <span className="package-change-badge" data-kind="new">{store.newCount} new</span>}
              {store.updatedCount > 0 && <span className="package-change-badge" data-kind="updated">{store.updatedCount} updated</span>}
            </span>
            <span className="package-updates-chevron" aria-hidden="true">{expanded ? "▾" : "›"}</span>
          </button>
          {expanded && <PackageUpdateDetails key={store.storeId + recent} storeId={store.storeId} recent={recent}
            onRead={() => setSequence(value => value + 1)} onOpen={onOpen} />}
        </li>;
      })}
    </ul>}
    {!loadError && storeCount > 4 && <button type="button" className="package-updates-link package-updates-more" onClick={() => setShowAll(!showAll)}>
      {showAll ? "Show fewer stores" : "Show all " + storeCount + " stores"}
    </button>}
  </section>;
}
