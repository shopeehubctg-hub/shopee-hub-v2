"use client";

import { useEffect, useState } from "react";
import { isShopeePaymentPlatform, previousMalaysiaMonth, reportPeriod, reportShare, type PaymentCount, type PaymentReport } from "./payment-gateway-model.mjs";
import "./payment-gateway.css";

type ReportResponse = {
  month: string;
  months: string[];
  report: PaymentReport | null;
  sample?: boolean;
  workbookUrl?: string;
};

const palette = ["#c0504d", "#9bbb59", "#8064a2", "#4bacc6", "#df873d", "#4f81bd", "#748a9c", "#c25c89", "#86734a"];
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
  return <section className="card pg-breakdown" aria-label={title}>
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
  const validStore = Boolean(storeId && storeId !== "all" && isShopeePaymentPlatform(storePlatform));
  const query = new URLSearchParams({ storeId, month });
  const endpoint = `/api/payment-gateway?${query}`;
  useEffect(() => {
    if (!validStore) return;
    const controller = new AbortController();
    fetch(endpoint, { cache: "no-store", signal: controller.signal }).then(async (response) => {
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not load the payment report.");
      if (!controller.signal.aborted) setData(body);
    }).catch((error: Error) => {
      if (!controller.signal.aborted) setFailure(error.message);
    });
    return () => controller.abort();
  }, [endpoint, validStore, attempt, refreshKey]);

  const report = data?.month === month ? data.report : null;
  const months = [...new Set([month, previousMalaysiaMonth(), ...(data?.months ?? [])])].sort().reverse();
  const period = reportPeriod(month);
  return <div className="page pg-page" aria-label="Payment Gateway">
    <div className="page-title pg-heading">
      <div><p className="kicker">ANALYTICS</p><h2>Payment Gateway</h2></div>
      {validStore && <div className="pg-controls">
        <label>Month <select value={month} onChange={(event) => { setFailure(""); setMonth(event.target.value); }}>
          {months.map((item) => <option key={item} value={item}>{monthName.format(date(item + "-01"))}</option>)}
        </select></label>
        {report && <a className="action-link" href={endpoint + "&format=xlsx"}>Download store report</a>}
        {data?.month === month && data.workbookUrl && <a className="action-link" href={data.workbookUrl} target="_blank" rel="noopener noreferrer">Open Google Sheet</a>}
      </div>}
    </div>
    {!validStore ? <p className="card pg-status">Select a Shopee Malaysia store to view its monthly payment report.</p>
      : failure ? <div className="card pg-status" role="alert"><p>{failure}</p><button type="button" onClick={() => { setFailure(""); setData(null); setAttempt((n) => n + 1); }}>Retry</button></div>
      : data?.month !== month ? <p className="card pg-status" role="status">Loading payment report…</p>
      : !report ? <p className="card pg-status" role="status">Awaiting the Income Released report for {monthName.format(date(period.from))}.</p>
      : <>
        <div className="card pg-summary"><div><span>Total Orders</span><strong>{report.totalOrders.toLocaleString("en-MY")}</strong></div>
          <p>Income Released · {dayName.format(date(period.from))} – {dayName.format(date(period.to))}{data.sample && <strong className="pg-sample">Staging sample data</strong>}</p>
        </div>
        <Breakdown title="Payment Method" column="Payment method" share="% of Total" rows={report.methods} total={report.totalOrders} />
        {report.spayLaterOrders
          ? <Breakdown title="SPayLater Instalment Plan" column="Instalment plan" share="% of SPayLater" rows={report.installments} total={report.spayLaterOrders} />
          : <section className="card pg-status"><h3>SPayLater Instalment Plan</h3><p>No SPayLater orders this period.</p></section>}
      </>}
  </div>;
}
