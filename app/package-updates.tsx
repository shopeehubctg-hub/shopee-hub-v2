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

function PackageUpdateDetails({ storeId, onHandled, onOpen }: {
  storeId: string; onHandled: (entry: PackageUpdate) => void; onOpen: OpenPackage;
}) {
  const [page, setPage] = useState<PackageUpdatePage>();
  const [loadError, setLoadError] = useState(false);
  const [saving, setSaving] = useState("");
  const [saveError, setSaveError] = useState(false);
  const [loading, setLoading] = useState(false);
  const activeLoad = useRef<AbortController | undefined>(undefined);
  const activeSave = useRef(false);
  const entriesList = useRef<HTMLUListElement>(null);

  async function load(next: PackageUpdatePage["next"] = null) {
    activeLoad.current?.abort();
    const controller = new AbortController();
    activeLoad.current = controller;
    setLoadError(false);
    setLoading(true);
    try {
      const params = new URLSearchParams({ storeId, ...(next ?? {}) });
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
  }, [storeId]);

  async function markHandled(entry: PackageUpdate) {
    if (activeSave.current || loading) return;
    activeSave.current = true;
    setSaving(entry.versionId);
    setSaveError(false);
    const previousFocus = document.activeElement;
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ versionId: entry.versionId }),
      });
      if (!response.ok || (await response.json()).ok !== true) throw Error("Could not mark update as done.");
      const rows = Array.from(entriesList.current?.querySelectorAll("li") ?? []);
      const focusedRow = rows.findIndex(row => row.contains(previousFocus));
      if (focusedRow >= 0 && document.activeElement === previousFocus) {
        const nextRow = rows[focusedRow + 1] ?? rows[focusedRow - 1];
        (nextRow?.querySelector<HTMLButtonElement>("button") ?? document.getElementById("package-updates-title"))?.focus();
      }
      setPage(current => current && { ...current, entries: current.entries.filter(item => item.versionId !== entry.versionId) });
      onHandled(entry);
      void load();
    } catch {
      setSaveError(true);
    } finally {
      activeSave.current = false;
      setSaving("");
    }
  }

  return <div className="package-updates-details">
    {loadError && <p role="alert">Could not load updates for this store. <button type="button" onClick={() => void load()}>Retry</button></p>}
    {saveError && <p role="alert">Could not mark this update as done. Click its status to try again.</p>}
    {loading && <p role="status">Loading updates…</p>}
    {page && !page.entries.length && !loading && !loadError && <p role="status">No updates to process for this store.</p>}
    {!!page?.entries.length && <ul ref={entriesList} className="package-updates-entries">
      {page.entries.map(entry => <li key={entry.versionId}>
        <div>
          <button type="button" className="package-updates-link" onClick={() => onOpen(entry)}>{entry.packageName}</button>
          <small>{entry.sku && <>{entry.sku} · </>}v{entry.version} · <time dateTime={entry.savedAt}>{dateTime.format(new Date(entry.savedAt))}</time></small>
        </div>
        <PackageChangeBadge update={entry} pending={saving === entry.versionId} disabled={Boolean(saving) || loading} onHandle={() => void markHandled(entry)} />
      </li>)}
    </ul>}
    {page?.next && !loadError && <button type="button" className="package-updates-link package-updates-more" disabled={loading}
      onClick={() => void load(page.next)}>Show more updates</button>}
  </div>;
}

export function PackageUpdates({ refreshKey, onOpen }: { refreshKey: number; onOpen: OpenPackage }) {
  const [stores, setStores] = useState<PackageUpdateStore[]>();
  const [handledMessage, setHandledMessage] = useState("");
  const [loadError, setLoadError] = useState(false);
  const [sequence, setSequence] = useState(0);
  const [openStore, setOpenStore] = useState<string>();
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams();
    setLoadError(false);
    void readUpdates<{ stores: PackageUpdateStore[] }>(params, controller.signal)
      .then(result => { if (!controller.signal.aborted) setStores(result.stores); })
      .catch(() => { if (!controller.signal.aborted) setLoadError(true); });
    return () => controller.abort();
  }, [refreshKey, sequence]);

  const visible = showAll ? stores : stores?.slice(0, 4);
  const storeCount = stores?.length ?? 0;

  return <section className="card package-updates" aria-labelledby="package-updates-title">
    <header className="package-updates-header">
      <div>
        <h2 id="package-updates-title" tabIndex={-1}>Package Updates</h2>
        {!loadError && (stores ? <span role="status">
          {storeCount ? storeCount + (storeCount === 1 ? " store" : " stores") + " with updates to process"
            : "No package updates to process."}
        </span> : <span role="status">Loading package updates…</span>)}
      </div>
      {!loadError && !!visible?.length && <p className="package-updates-hint">Click New or Updated when you’re done.</p>}
    </header>
    <span className="package-updates-announcement" role="status">{handledMessage}</span>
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
          {expanded && <PackageUpdateDetails key={store.storeId} storeId={store.storeId}
            onHandled={entry => {
              setHandledMessage(entry.packageName + " marked as done.");
              setSequence(value => value + 1);
            }} onOpen={onOpen} />}
        </li>;
      })}
    </ul>}
    {!loadError && storeCount > 4 && <button type="button" className="package-updates-link package-updates-more" onClick={() => setShowAll(!showAll)}>
      {showAll ? "Show fewer stores" : "Show all " + storeCount + " stores"}
    </button>}
  </section>;
}
