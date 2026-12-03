"use client";

import { useEffect, useState } from "react";
import "./late-shipment-orders.css";
import { malaysiaDate } from "./ad-balance-validation.js";

type ShipmentOrder = { key: string; orderNo: string; storeId: string; storeName: string; expiresAt: string | null };
type ShipmentBatch = { orders: ShipmentOrder[]; importDate: string | null; importStatus: "ready" | "not_imported" | "incomplete" };
type ShipmentResult = { today: ShipmentBatch; previous?: ShipmentBatch; previousUnavailable?: boolean } | { error: true };
const deadline = new Intl.DateTimeFormat("en-MY", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Kuala_Lumpur",
});
const batchDate = new Intl.DateTimeFormat("en-MY", { dateStyle: "medium", timeZone: "UTC" });

export function LateShipmentOrders({ storeId, canPreview = false }: { storeId: string; canPreview?: boolean }) {
  const [preview, setPreview] = useState(false);
  const showingExamples = canPreview && preview;
  const allStores = !storeId || storeId === "all";

  return <section className="page late-shipment" aria-labelledby="late-shipment-title">
    <header className="late-shipment-header">
      <h2 id="late-shipment-title">Late Shipment</h2>
      {canPreview && <button className="late-shipment-example-button" type="button" aria-pressed={showingExamples} onClick={() => setPreview(value => !value)}>
        {showingExamples ? "Back to imported orders" : "Preview example orders"}
      </button>}
    </header>
    {showingExamples ? <>
      <p className="late-shipment-note" role="status">Staging example · Sample orders</p>
      <ShipmentTable allStores={allStores} result={{ importDate: null, importStatus: "ready", orders: [
        { key: "demo-1", storeId: "demo-a", orderNo: "DEMO-001", storeName: "Example Store A", expiresAt: `${malaysiaDate()}T12:00:00+08:00` },
        { key: "demo-2", storeId: "demo-b", orderNo: "DEMO-002", storeName: "Example Store B", expiresAt: `${malaysiaDate()}T16:30:00+08:00` },
      ] }} />
    </> : <ShipmentResults key={storeId} storeId={storeId || "all"} allStores={allStores} />}
  </section>;
}

async function readShipmentBatch(storeId: string, mode: "today" | "latest", signal: AbortSignal): Promise<ShipmentBatch> {
  const query = new URLSearchParams({ storeId, mode });
  const response = await fetch(`/api/late-shipment-orders?${query}`, { cache: "no-store", signal });
  if (!response.ok) throw Error("Unable to load orders");
  return response.json();
}

async function readShipmentList(storeId: string, signal: AbortSignal): Promise<ShipmentResult> {
  const today = await readShipmentBatch(storeId, "today", signal);
  if (today.importStatus !== "not_imported") return { today };
  try {
    const previous = await readShipmentBatch(storeId, "latest", signal);
    // An import can arrive between requests. Confirm its actual status through today's read.
    if (previous.importDate === malaysiaDate()) return { today: await readShipmentBatch(storeId, "today", signal) };
    return { today, previous };
  } catch {
    return { today, previousUnavailable: true };
  }
}

function ShipmentResults({ storeId, allStores }: { storeId: string; allStores: boolean }) {
  const [result, setResult] = useState<ShipmentResult | null>(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void readShipmentList(storeId, controller.signal)
      .then(data => { if (!controller.signal.aborted) setResult(data); })
      .catch(() => { if (!controller.signal.aborted) setResult({ error: true }); });
    return () => controller.abort();
  }, [storeId, retry]);

  function retryLoad() {
    setResult(null);
    setRetry(value => value + 1);
  }

  if (result === null) return <div className="late-shipment-state" role="status">Loading orders…</div>;
  if ("error" in result) return <div className="late-shipment-state" data-tone="warning" role="alert">
    <p>Unable to load orders.</p>
    <button type="button" onClick={retryLoad}>Try again</button>
  </div>;

  const { today, previous, previousUnavailable } = result;
  if (today.importStatus === "not_imported") return <>
    <p className="late-shipment-notice" role="status">Today’s Late Shipment list hasn’t been updated yet.</p>
    {previous?.importDate && previous.orders.length > 0 && <ShipmentTable result={previous} allStores={allStores} previous />}
    {previousUnavailable && <div className="late-shipment-state" role="alert">
      <p>Unable to load the previous list.</p>
      <button type="button" onClick={retryLoad}>Try again</button>
    </div>}
  </>;
  if (today.importStatus === "incomplete") return <>
    <p className="late-shipment-notice" role="status">Today’s Late Shipment list is incomplete.</p>
    {today.orders.length > 0 && <ShipmentTable result={today} allStores={allStores} />}
  </>;
  if (!today.orders.length) return <div className="late-shipment-state" role="status">No orders need attention today.</div>;

  return <ShipmentTable result={today} allStores={allStores} />;
}

function ShipmentTable({ result, allStores, previous = false }: {
  result: ShipmentBatch; allStores: boolean; previous?: boolean;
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
        {result.importDate && <> · {previous ? "Previous list · " : ""}<time dateTime={result.importDate}>{batchDate.format(new Date(result.importDate))}</time></>}
      </p>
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
