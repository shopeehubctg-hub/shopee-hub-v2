"use client";

import { useEffect, useRef, useState } from "react";
import type { PackageUpdate, PackageUpdatePage } from "./package-updates-model";
import { PackageChangeBadge } from "./package-update-badge";
import "./package-updates.css";

type UpdateEntry = PackageUpdate & { storeName: string };
type UpdatePage = { entries: UpdateEntry[]; next: PackageUpdatePage["next"] };
const updateTime = new Intl.DateTimeFormat("en-MY", {
  timeZone: "Asia/Kuala_Lumpur", day: "numeric", month: "short", hour: "numeric", minute: "2-digit",
});

export function PackageUpdates({ refreshKey, onOpen }: { refreshKey: number; onOpen: (entry: PackageUpdate) => void }) {
  const [page, setPage] = useState<UpdatePage>();
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(false);
  const activeLoad = useRef<AbortController>(null);

  async function load(cursor: UpdatePage["next"] = null) {
    activeLoad.current?.abort();
    const controller = new AbortController();
    activeLoad.current = controller;
    setError(false);
    setLoading(true);
    try {
      const query = new URLSearchParams({ view: "queue", ...cursor });
      const response = await fetch("/api/package-updates?" + query, { cache: "no-store", signal: controller.signal });
      if (!response.ok) throw new Error("Package updates could not load.");
      const result: UpdatePage = await response.json();
      if (controller.signal.aborted) return;
      setPage(current => cursor && current ? { ...result, entries: [...current.entries, ...result.entries] } : result);
    } catch {
      if (!controller.signal.aborted) setError(true);
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    return () => activeLoad.current?.abort();
  }, [refreshKey]);

  return <section className="card package-updates" aria-labelledby="package-updates-title">
    <h2 id="package-updates-title">Package Updates</h2>
    {error && <p className="package-updates-state" role="alert">
      Could not load package updates. <button type="button" onClick={() => void load()}>Retry</button>
    </p>}
    {!page && !error && <p className="package-updates-state" role="status">Loading package updates…</p>}
    {page && !page.entries.length && !error && !loading && <p className="package-updates-state" role="status">No package updates to process.</p>}
    {!!page?.entries.length && <ul className="package-updates-list">
      {page.entries.map(entry => <li key={entry.versionId}>
        <button type="button" className="package-updates-entry" onClick={() => onOpen(entry)}>
          <span className="package-updates-main">
            <strong>{entry.packageName}</strong>
            <small>{entry.storeName}<span aria-hidden="true"> · </span><time dateTime={entry.savedAt}>{updateTime.format(new Date(entry.savedAt))}</time></small>
          </span>
          <PackageChangeBadge update={entry} />
        </button>
      </li>)}
    </ul>}
    {page?.next && !error && <button className="package-updates-more" type="button" disabled={loading} onClick={() => void load(page.next)}>
      {loading ? "Loading…" : "Show more updates"}
    </button>}
  </section>;
}
