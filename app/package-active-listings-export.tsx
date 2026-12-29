"use client";

import { useEffect, useRef, useState } from "react";

const xlsxType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
type Download = { url: string; name: string; count: number };

export function ActiveListingsExport({ storeId }: { storeId: string }) {
  const activeRequest = useRef<AbortController | null>(null);
  useEffect(() => () => activeRequest.current?.abort(), []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [ready, setReady] = useState<Download | null>(null);
  useEffect(() => () => { if (ready) URL.revokeObjectURL(ready.url); }, [ready]);

  async function download() {
    const controller = new AbortController();
    activeRequest.current = controller;
    setBusy(true);
    setError("");
    setReady(null);
    try {
      const params = new URLSearchParams({ storeId });
      const response = await fetch("/api/packages/active-listings?" + params, { cache: "no-store", signal: controller.signal });
      if (!response.ok || response.headers.get("content-type") !== xlsxType) {
        const failure = await response.json().catch(() => null);
        throw Error(failure?.error || "Could not export active listings. Try again.");
      }
      const file = await response.blob();
      if (controller.signal.aborted) return;
      if (!file.size) throw Error("The Excel file was empty. Try again.");
      const name = response.headers.get("content-disposition")?.match(/filename="(active-listings-[\d-]+\.xlsx)"/)?.[1] ?? "active-listings.xlsx";
      const count = Number(response.headers.get("x-listing-count"));
      const url = URL.createObjectURL(file);
      const link = document.createElement("a");
      link.href = url;
      link.download = name;
      link.click();
      setReady({ url, name, count });
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Could not export active listings. Try again.");
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return <div className="package-active-listings-action">
    <button type="button" className="secondary" onClick={() => void download()} disabled={busy}>
      {busy ? "Preparing Excel…" : "Export Active Listings"}
    </button>
    {ready && <div role="status">{ready.count} {ready.count === 1 ? "row" : "rows"} ready ·{" "}
      <a href={ready.url} download={ready.name}>Download Excel</a>
    </div>}
    {error && <small className="package-image-error" role="alert">{error}</small>}
  </div>;
}
