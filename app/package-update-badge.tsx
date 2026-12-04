"use client";

import { useEffect, useRef, useState } from "react";
import type { PackageUpdate } from "./package-updates-model";
import "./package-update-badge.css";

const empty = new Map<string, PackageUpdate>();
const batchSize = 30;

export function hasPendingPackageChange(update?: PackageUpdate): update is PackageUpdate {
  return Boolean(update && !update.read);
}

export function PackageChangeBadge({ update, onHandle, pending, disabled }: {
  update?: PackageUpdate;
  onHandle?: () => void;
  pending?: boolean;
  disabled?: boolean;
}) {
  if (!hasPendingPackageChange(update)) return null;
  const kind = update.kind === "new" ? "new" : "updated";
  const label = kind === "new" ? "New" : "Updated";
  if (onHandle) return <button
    type="button"
    className="package-change-badge"
    data-kind={kind}
    aria-label={label + " · Mark " + update.packageName + " v" + update.version + " as done"}
    aria-disabled={disabled || undefined}
    title="Mark as done"
    onClick={disabled ? undefined : onHandle}
  >{pending ? "Saving…" : label}</button>;
  return <span className="package-change-badge" data-kind={kind}>{label}</span>;
}

export function usePackageChangeBadges(storeId: string, packages: readonly { id: string; version: number }[]) {
  const key = storeId && packages.length ? JSON.stringify(packages.map(({ id, version }) => [id, version])) : "";
  const [revision, setRevision] = useState(0);
  const [handling, setHandling] = useState("");
  const [handleError, setHandleError] = useState("");
  const [announcement, setAnnouncement] = useState("");
  const activeRead = useRef<AbortController>(null);
  const activeWrite = useRef<AbortController>(null);
  const [snapshot, setSnapshot] = useState<{ storeId: string; key: string; entries: Map<string, PackageUpdate> }>();

  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    activeRead.current = controller;
    const ids = (JSON.parse(key) as [string, number][]).map(([id]) => id);
    async function load(offset: number) {
      const params = new URLSearchParams({ view: "badges", storeId });
      for (const id of ids.slice(offset, offset + batchSize)) params.append("packageId", id);
      const response = await fetch("/api/package-updates?" + params, { cache: "no-store", signal: controller.signal });
      if (!response.ok) throw new Error("Package update badges unavailable");
      const { entries }: { entries: PackageUpdate[] } = await response.json();
      return entries;
    }
    void Promise.all(Array.from({ length: Math.ceil(ids.length / batchSize) }, (_, index) => load(index * batchSize)))
      .then(batches => {
        if (!controller.signal.aborted) {
          setSnapshot({ storeId, key, entries: new Map(batches.flat().map(entry => [entry.packageId, entry])) });
        }
      }).catch(() => {
        if (!controller.signal.aborted) setSnapshot(undefined);
      });
    return () => controller.abort();
  }, [key, storeId, revision]);

  useEffect(() => {
    setHandling("");
    setHandleError("");
    setAnnouncement("");
    return () => {
      activeWrite.current?.abort();
      activeWrite.current = null;
    };
  }, [storeId]);

  async function markHandled(update: PackageUpdate) {
    if (activeWrite.current || !storeId || update.storeId !== storeId || update.read) return;
    const controller = new AbortController();
    activeWrite.current = controller;
    setHandling(update.versionId);
    setHandleError("");
    setAnnouncement("");
    try {
      const response = await fetch("/api/package-updates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ surface: "packages", storeId, versionId: update.versionId }),
        signal: controller.signal,
      });
      if (!response.ok || (await response.json()).ok !== true) throw new Error("Could not mark package update as done");
      if (controller.signal.aborted) return;
      activeRead.current?.abort();
      setSnapshot(current => {
        if (current?.storeId !== storeId || current.entries.get(update.packageId)?.versionId !== update.versionId) return current;
        const entries = new Map(current.entries);
        entries.delete(update.packageId);
        return { ...current, entries };
      });
      setAnnouncement(update.packageName + " marked as done.");
      setRevision(value => value + 1);
    } catch {
      if (!controller.signal.aborted) setHandleError("Could not mark " + update.packageName + " as done. Click its status to try again.");
    } finally {
      if (activeWrite.current === controller) {
        activeWrite.current = null;
        setHandling("");
      }
    }
  }

  const entries = snapshot?.storeId === storeId && snapshot.key === key ? snapshot.entries : empty;
  function renderBadge(packageId: string) {
    const update = entries.get(packageId);
    if (!update) return null;
    return <PackageChangeBadge update={update} pending={handling === update.versionId}
      disabled={Boolean(handling)} onHandle={() => void markHandled(update)} />;
  }

  return { entries, renderBadge, announcement, handleError };
}
