"use client";

import { useEffect, useState } from "react";
import "./late-shipment-orders.css";
import { malaysiaDate } from "./ad-balance-validation.js";

type ShipmentOrder = { key: string; orderNo: string; storeId: string; storeName: string; expiresAt: string | null };
type Result = { orders: ShipmentOrder[]; importDate: string | null; importStatus: "ready" | "not_imported" | "incomplete" } | { error: true };
const deadline = new Intl.DateTimeFormat("en-MY", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Kuala_Lumpur",
});
const batchDate = new Intl.DateTimeFormat("en-MY", { dateStyle: "medium", timeZone: "UTC" });

export function LateShipmentOrders({ storeId, canPreview = false }: { storeId: string; canPreview?: boolean }) {
  const [preview, setPreview] = useState(false);
  const showingExamples = canPreview && preview;
  const [mode, setMode] = useState<"today" | "latest">("today");
  const allStores = !storeId || storeId === "all";

  return <section className="page late-shipment" aria-labelledby="late-shipment-title">
    <header className="late-shipment-header">
      <h2 id="late-shipment-title">Late Shipment</h2>
      <div className="late-shipment-controls">
      <div className="late-shipment-date-tabs" role="group" aria-label="Late Shipment date">
        <button type="button" aria-pressed={mode === "today"} onClick={() => setMode("today")}>Today</button>
        <button type="button" aria-pressed={mode === "latest"} onClick={() => setMode("latest")}>Latest import</button>
      </div>
        {canPreview && <button className="late-shipment-example-button" type="button" aria-pressed={showingExamples} onClick={() => setPreview(value => !value)}>
          {showingExamples ? "Back to imported orders" : "Preview example orders"}
        </button>}
      </div>
    </header>
    {showingExamples ? <>
      <p className="late-shipment-note" role="status">Staging example · Sample orders</p>
      <ShipmentTable mode="today" allStores={allStores} result={{ importDate: null, importStatus: "ready", orders: [
        { key: "demo-1", storeId: "demo-a", orderNo: "DEMO-001", storeName: "Example Store A", expiresAt: `${malaysiaDate()}T12:00:00+08:00` },
        { key: "demo-2", storeId: "demo-b", orderNo: "DEMO-002", storeName: "Example Store B", expiresAt: `${malaysiaDate()}T16:30:00+08:00` },
      ] }} />
    </> : <ShipmentResults key={JSON.stringify([storeId, mode])} storeId={storeId || "all"} mode={mode} allStores={allStores} />}
  </section>;
}

function ShipmentResults({ storeId, mode, allStores }: {
  storeId: string; mode: "today" | "latest"; allStores: boolean;
}) {
  const [result, setResult] = useState<Result | null>(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({ storeId, mode });
    fetch(`/api/late-shipment-orders?${query}`, { cache: "no-store", signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw Error("Unable to load orders");
        const data: Result = await response.json();
        if (!controller.signal.aborted) setResult(data);
      }).catch(() => {
        if (!controller.signal.aborted) setResult({ error: true });
      });
    return () => controller.abort();
  }, [storeId, mode, retry]);

  if (result === null) return <div className="late-shipment-state" role="status">Loading orders…</div>;
  if ("error" in result) return <div className="late-shipment-state" data-tone="warning" role="alert">
    <p>Unable to load orders.</p>
    <button type="button" onClick={() => { setResult(null); setRetry(value => value + 1); }}>Try again</button>
  </div>;
  if (mode === "today" && result.importStatus === "not_imported") return <div className="late-shipment-state" role="status">
    Today’s Late Shipment orders haven’t been imported yet.
  </div>;
  if (mode === "today" && result.importStatus === "incomplete") return <>
    <div className="late-shipment-state" data-tone="warning" role="status">Today’s import is incomplete. The list may be missing orders.</div>
    {result.orders.length > 0 && <ShipmentTable result={result} mode={mode} allStores={allStores} />}
  </>;
  if (!result.orders.length) return <div className="late-shipment-state" role="status">
    {mode === "today" ? "No orders need attention today." : "No orders for your stores in the latest import."}
  </div>;

  return <ShipmentTable result={result} mode={mode} allStores={allStores} />;
}

function ShipmentTable({ result, mode, allStores }: {
  result: Exclude<Result, { error: true }>; mode: "today" | "latest"; allStores: boolean;
}) {
  const groups = new Map<string, ShipmentOrder[]>();
  for (const order of result.orders) {
    const group = groups.get(order.storeId);
    if (group) group.push(order);
    else groups.set(order.storeId, [order]);
  }

  return <div className="late-shipment-results" role="region" aria-label="Late Shipment orders" tabIndex={0}>
    <header className="late-shipment-results-header">
    <p role="status">
      <strong>{result.orders.length} {result.orders.length === 1 ? "order" : "orders"}</strong>{allStores && ` across ${groups.size} ${groups.size === 1 ? "store" : "stores"}`}
      {result.importDate && <> · Batch dated <time dateTime={result.importDate}>{batchDate.format(new Date(result.importDate))}</time></>}
    </p>
    {mode === "latest" && <p>Imported snapshot. Check the platform for current shipment status.</p>}
    </header>
    <table>
      <thead><tr><th scope="col">Order</th><th scope="col">Ship by (MYT)</th></tr></thead>
      {Array.from(groups, ([id, orders]) => <tbody key={id}>
        {allStores && <tr className="late-shipment-store"><th scope="rowgroup" colSpan={2}><span>{orders[0].storeName}</span><small>{orders.length} {orders.length === 1 ? "order" : "orders"}</small></th></tr>}
        {orders.map(order => <tr key={order.key}>
          <th scope="row">{order.orderNo}</th>
          <td>{order.expiresAt ? <time dateTime={order.expiresAt}>{deadline.format(new Date(order.expiresAt))}</time> : "—"}</td>
        </tr>)}
      </tbody>)}
    </table>
  </div>;
}
