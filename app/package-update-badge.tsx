"use client";

import { useEffect, useState } from "react";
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
  const [snapshot, setSnapshot] = useState<{ storeId: string; key: string; entries: Map<string, PackageUpdate> }>();

  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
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
  }, [key, storeId]);

  return snapshot?.storeId === storeId && snapshot.key === key ? snapshot.entries : empty;
}
