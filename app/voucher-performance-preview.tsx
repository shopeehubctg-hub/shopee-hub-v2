"use client";

import {useState} from "react";
import {demoMonths, demoStores, getVoucherPreview, voucherTypes} from "./voucher-preview-data";
import "./voucher-performance-preview.css";

const monthFormatter = new Intl.DateTimeFormat("en-MY", {month: "short", year: "numeric", timeZone: "UTC"});
const salesFormatter = new Intl.NumberFormat("en-MY", {style: "currency", currency: "MYR", currencyDisplay: "narrowSymbol"});
const monthName = (month: string) => monthFormatter.format(new Date(`${month}-01T00:00:00Z`));
const sales = (cents: number) => salesFormatter.format(cents / 100);

export function VoucherPerformancePreview() {
  const [period, setPeriod] = useState("last-three");
  const [store, setStore] = useState("all");
  const [type, setType] = useState("all");
  const {comparison, vouchers} = getVoucherPreview(period === "last-three" ? demoMonths : [period], store, type);

  return <section className="voucher-preview" aria-labelledby="voucher-preview-title">
    <header className="voucher-preview-heading">
      <div>
        <p className="kicker">ANALYTICS · SHOPEE MY</p>
        <h1 id="voucher-preview-title">Voucher Performance</h1>
        <p>Compare confirmed sales and orders that used a voucher.</p>
      </div>
      <span className="voucher-preview-label">Staging · Sample data</span>
    </header>

    <div className="voucher-preview-filters">
      <label>Period<select value={period} onChange={event => setPeriod(event.target.value)}>
        <option value="last-three">Last 3 complete months</option>
        {[...demoMonths, "2026-12"].reverse().map(month => <option key={month} value={month}>{monthName(month)}</option>)}
      </select></label>
      <label>Store<select value={store} onChange={event => setStore(event.target.value)}>
        <option value="all">All sample stores</option>
        {demoStores.map(name => <option key={name}>{name}</option>)}
      </select></label>
      <label>Voucher type<select value={type} onChange={event => setType(event.target.value)}>
        <option value="all">All voucher types</option>
        {voucherTypes.map(name => <option key={name}>{name}</option>)}
      </select></label>
    </div>

    <div className="voucher-preview-months" aria-label="Monthly comparison" aria-live="polite">
      {comparison.map(month => <article className="card voucher-preview-month" key={month.month}>
        <h2>{monthName(month.month)}</h2>
        {month.storesReported ? <>
          <strong>{sales(month.cents)}</strong>
          <p>{month.orders} confirmed voucher {month.orders === 1 ? "order" : "orders"}</p>
          <small>{month.storesReported === month.storesExpected
            ? `${month.storesReported}/${month.storesExpected} stores reporting`
            : `Partial · ${month.storesReported}/${month.storesExpected} stores reporting`}</small>
        </> : <p className="voucher-preview-missing">Not imported</p>}
      </article>)}
    </div>

    <section className="card voucher-preview-detail" aria-labelledby="voucher-preview-detail-title">
      <div className="voucher-preview-detail-head">
        <h2 id="voucher-preview-detail-title">Voucher breakdown</h2>
        <p>Monthly totals count each order once, even when it used multiple vouchers.</p>
      </div>
      {vouchers.length ? <table className="voucher-preview-table" aria-labelledby="voucher-preview-detail-title">
        <thead><tr><th scope="col">Voucher</th><th scope="col">Orders</th><th scope="col">Confirmed sales</th></tr></thead>
        <tbody>{vouchers.map(voucher => <tr key={`${voucher.store}-${voucher.month}-${voucher.code}`}>
          <th scope="row">
            <span>{voucher.name}</span>
            <small>{voucher.code} · {voucher.type}</small>
            <small>{voucher.store} · {voucher.from}–{voucher.to} {monthName(voucher.month)}</small>
          </th>
          <td>{voucher.orders}</td><td>{sales(voucher.cents)}</td>
        </tr>)}</tbody>
      </table> : <p className="voucher-preview-empty" role="status">No voucher report for these filters.</p>}
    </section>
  </section>;
}
