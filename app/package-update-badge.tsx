"use client";

import { useEffect, useState } from "react";
import type { PackageUpdate } from "./package-updates-model";
import "./package-update-badge.css";

const empty = new Map<string, PackageUpdate>();
const batchSize = 30;

export function hasPendingPackageChange(update?: PackageUpdate): update is PackageUpdate {
  return Boolean(update && !update.read);
}

export function PackageChangeBadge({ update }: { update?: PackageUpdate }) {
  if (!hasPendingPackageChange(update)) return null;
  const kind = update.kind === "new" ? "new" : "updated";
  return <span className="package-change-badge" data-kind={kind}>{kind === "new" ? "New" : "Updated"}</span>;
}

export function usePackageChangeBadges(storeId: string, packages: readonly { id: string; version: number }[]) {
  const key = storeId && packages.length ? JSON.stringify(packages.map(({ id, version }) => [id, version])) : "";
  const [revision, setRevision] = useState(0);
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
  }, [key, storeId, revision]);

  const entries = snapshot?.storeId === storeId && snapshot.key === key ? snapshot.entries : empty;

  return { entries, refresh: () => setRevision(value => value + 1) };
}
