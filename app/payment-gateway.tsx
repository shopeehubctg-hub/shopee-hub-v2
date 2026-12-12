"use client";

import { useEffect, useRef, useState } from "react";
import { OVERVIEW_PAYMENT_GATEWAY_PERMISSION } from "./module-permissions";
import { isShopeePaymentPlatform, previousMalaysiaMonth, reportPeriod, reportShare, type PaymentCount, type PaymentReport } from "./payment-gateway-model.mjs";
import "./payment-gateway.css";

type ReportResponse = {
  month: string;
  months: string[];
  report: PaymentReport | null;
  sample?: boolean;
  coverage?: { eligibleStores: number; reportingStores: number };
};

const palette = ["var(--navy)", "#3d809c", "var(--red)", "#6a93a2", "#535e85", "#a76e33", "#267568", "#926780", "#71808f"];
const monthName = new Intl.DateTimeFormat("en-MY", { month: "long", year: "numeric", timeZone: "UTC" });
const dayName = new Intl.DateTimeFormat("en-MY", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const shares = new Intl.NumberFormat("en-MY", { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1 });
const date = (day: string) => new Date(day + "T00:00:00Z");

function Breakdown({ title, column, share, rows, total }: { title: string; column: string; share: string; rows: PaymentCount[]; total: number }) {
  const cumulative = rows.map((_, index) => rows.slice(0, index + 1).reduce((sum, row) => sum + row.orders, 0));
  const arcs = cumulative.map((subtotal, index) => {
    const start = reportShare(cumulative[index - 1] ?? 0, total) * 100;
    const end = reportShare(subtotal, total) * 100;
    return `${palette[index % palette.length]} ${start}% ${index === rows.length - 1 ? 100 : end}%`;
  });
  return <section className="pg-breakdown" aria-label={title}>
    <div className="pg-table-wrap">
      <h3>{title}</h3>
      <table className="pg-table">
        <thead><tr><th scope="col">{column}</th><th scope="col">Orders</th><th scope="col">{share}</th></tr></thead>
        <tbody>{rows.map((row, index) => <tr key={row.label}>
          <th scope="row"><span className="pg-swatch" style={{ backgroundColor: palette[index % palette.length] }} />{row.label}</th>
          <td>{row.orders.toLocaleString("en-MY")}</td><td>{shares.format(reportShare(row.orders, total))}</td>
        </tr>)}</tbody>
        <tfoot><tr><th scope="row">Grand Total</th><td>{total.toLocaleString("en-MY")}</td><td>{total ? "100.0%" : "—"}</td></tr></tfoot>
      </table>
    </div>
    {rows.length > 0 && <div className="pg-chart" aria-hidden="true">
      <div className="pg-doughnut" style={{ backgroundImage: `conic-gradient(${arcs.join(",")})` }} />
      <div className="pg-chart-total"><strong>{total.toLocaleString("en-MY")}</strong><span>orders</span></div>
    </div>}
  </section>;
}

export function PaymentGateway({ storeId, storePlatform, refreshKey }: { storeId: string; storePlatform?: string; refreshKey: number }) {
  const [month, setMonth] = useState(previousMalaysiaMonth);
  const [data, setData] = useState<ReportResponse | null>(null);
  const [failure, setFailure] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [downloadFailure, setDownloadFailure] = useState("");
  const [downloading, setDownloading] = useState(false);
  const downloadRequest = useRef<AbortController | null>(null);
  useEffect(() => () => downloadRequest.current?.abort(), []);
  const allStores = storeId === "all";
  const validStore = allStores || Boolean(storeId && isShopeePaymentPlatform(storePlatform));
  const query = new URLSearchParams({ storeId, month });
  const endpoint = `/api/payment-gateway?${query}`;
  useEffect(() => {
    if (!validStore) return;
    const controller = new AbortController();
    fetch(endpoint, { cache: "no-store", signal: controller.signal }).then(async (response) => {
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not load the payment report.");
      if (!controller.signal.aborted) { setData(body); setFailure(""); }
    }).catch((error: Error) => {
      if (!controller.signal.aborted) setFailure(error.message);
    });
    return () => controller.abort();
  }, [endpoint, validStore, attempt, refreshKey]);

  const report = data?.month === month && !failure ? data.report : null;
  const coverage = data?.month === month && !failure ? data.coverage : undefined;
  const coverageLabel = coverage ? `${coverage.reportingStores} of ${coverage.eligibleStores} stores reporting` : "";
  const months = [...new Set([month, previousMalaysiaMonth(), ...(data?.months ?? [])])].sort().reverse();
  const period = reportPeriod(month);
  async function downloadReport() {
    const controller = new AbortController();
    downloadRequest.current = controller;
    setDownloadFailure("");
    setDownloading(true);
    try {
      const response = await fetch(endpoint + "&format=xlsx", { cache: "no-store", signal: controller.signal });
      if (!response.ok) {
        const error = await response.json().catch(() => null);
        const message = error?.error || "Excel download failed. Please try again.";
        if (!controller.signal.aborted && (response.status === 401 || response.status === 403)) {
          setFailure(message);
          setData(null);
          return;
        }
        throw new Error(message);
      }
      const workbook = await response.blob();
      if (controller.signal.aborted) return;
      const fileUrl = URL.createObjectURL(workbook);
      const link = document.createElement("a");
      link.href = fileUrl;
      const publishedName = response.headers.get("content-disposition")?.match(/filename="([^"]+)"/)?.[1];
      link.download = publishedName ?? `payment-gateway-${month}.xlsx`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(fileUrl), 1000);
    } catch (error) {
      if (!controller.signal.aborted) setDownloadFailure(error instanceof Error ? error.message : "Excel download failed.");
    } finally {
      if (downloadRequest.current === controller) downloadRequest.current = null;
      if (!controller.signal.aborted) setDownloading(false);
    }
  }

  return <section id="payment-gateway" tabIndex={-1} className="card pg-page" aria-labelledby="pg-title">
    <header className="pg-heading">
      <div>
        <h2 id="pg-title">{OVERVIEW_PAYMENT_GATEWAY_PERMISSION.label}</h2>
        <p>{allStores ? "All Stores · " : ""}Shopee Malaysia · Income Released</p>
      </div>
      {validStore && <div className="pg-controls">
        <label>Month <select value={month} disabled={downloading} onChange={(event) => {
          setFailure("");
          setDownloadFailure("");
          setMonth(event.target.value);
        }}>
          {months.map((item) => <option key={item} value={item}>{monthName.format(date(item + "-01"))}</option>)}
        </select></label>
        {report && <button className="pg-download" type="button" onClick={downloadReport} disabled={downloading}>
          {downloading ? "Downloading…" : "Download Excel"}
        </button>}
      </div>}
    </header>
    {downloadFailure && <p className="pg-error" role="alert">{downloadFailure}</p>}
    {!validStore ? <p className="pg-status">Select a Shopee Malaysia store from the Project menu to view its payment report.</p>
      : failure ? <div className="pg-status" role="alert"><p>{failure}</p><button type="button" onClick={() => { setFailure(""); setData(null); setAttempt((n) => n + 1); }}>Retry</button></div>
      : data?.month !== month ? <p className="pg-status" role="status">Loading payment report…</p>
      : coverage?.eligibleStores === 0 ? <p className="pg-status" role="status">No Shopee Malaysia stores are available in your current access.</p>
      : !report ? <p className="pg-status" role="status">Awaiting the Income Released report for {monthName.format(date(period.from))}.{coverageLabel && <> {coverageLabel}.</>}</p>
      : <>
        <dl className="pg-summary">
          <div><dt>Total orders</dt><dd>{report.totalOrders.toLocaleString("en-MY")}</dd></div>
          <div><dt>SPayLater orders</dt><dd>{report.spayLaterOrders.toLocaleString("en-MY")}</dd></div>
          <div><dt>SPayLater share</dt><dd>{report.totalOrders ? shares.format(reportShare(report.spayLaterOrders, report.totalOrders)) : "—"}</dd></div>
        </dl>
        <p className="pg-period">{dayName.format(date(period.from))} – {dayName.format(date(period.to))}{coverageLabel && <span className={coverage?.reportingStores === coverage?.eligibleStores ? "" : "pg-coverage-partial"}>{coverageLabel}</span>}{data.sample && <span className="pg-sample">Staging sample data</span>}</p>
        <details className="pg-details">
          <summary>Payment breakdown</summary>
          <div className="pg-breakdowns">
            <Breakdown title="Payment Method Breakdown" column="Payment method" share="% of total" rows={report.methods} total={report.totalOrders} />
            {report.spayLaterOrders
              ? <Breakdown title="SPayLater Instalments" column="Instalment plan" share="% of SPayLater" rows={report.installments} total={report.spayLaterOrders} />
              : <section className="pg-breakdown"><div className="pg-table-wrap"><h3>SPayLater Instalments</h3><p className="pg-status">No SPayLater orders this period.</p></div></section>}
          </div>
        </details>
      </>}
  </section>;
}
