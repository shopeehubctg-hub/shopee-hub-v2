"use client";

import { useState } from "react";

const xlsxType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export function ActiveListingsExport() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function download() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/packages/active-listings", { cache: "no-store" });
      if (!response.ok || response.headers.get("content-type") !== xlsxType) {
        const failure = await response.json().catch(() => null);
        throw Error(failure?.error || "Could not export active listings. Try again.");
      }
      const file = await response.blob();
      const url = URL.createObjectURL(file);
      const link = document.createElement("a");
      link.href = url;
      link.download = response.headers.get("content-disposition")?.match(/filename="(active-listings-[\d-]+\.xlsx)"/)?.[1] ?? "active-listings.xlsx";
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not export active listings. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return <div className="package-active-listings-action">
    <button type="button" className="secondary" onClick={() => void download()} disabled={busy}>
      {busy ? "Preparing Excel…" : "Export Active Listings"}
    </button>
    {error && <small className="package-image-error" role="alert">{error}</small>}
  </div>;
}
