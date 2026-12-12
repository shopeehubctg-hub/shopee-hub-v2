"use client";

import {Fragment, useState} from "react";
import {demoMonths, demoStores, getVoucherPreview, voucherTypes} from "./voucher-preview-data";
import "./voucher-performance-preview.css";

const monthFormatter = new Intl.DateTimeFormat("en-MY", {month: "short", year: "numeric", timeZone: "UTC"});
const monthShortFormatter = new Intl.DateTimeFormat("en-MY", {month: "short", timeZone: "UTC"});
const salesFormatter = new Intl.NumberFormat("en-MY", {style: "currency", currency: "MYR", currencyDisplay: "narrowSymbol"});
const dateFor = (month: string) => new Date(month + "-01T00:00:00Z");
const monthName = (month: string) => monthFormatter.format(dateFor(month));
const sales = (cents: number) => salesFormatter.format(cents / 100);

export function VoucherPerformancePreview() {
  const [period, setPeriod] = useState("last-three");
  const [store, setStore] = useState("all");
  const [type, setType] = useState("all");
  const {comparison, vouchers} = getVoucherPreview(period === "last-three" ? demoMonths : [period], store, type);
  const reporting = comparison.filter(month => month.storesReported > 0);
  const complete = reporting.filter(month => month.storesReported === month.storesExpected);
  const totalSales = reporting.reduce((total, month) => total + month.cents, 0);
  const totalOrders = reporting.reduce((total, month) => total + month.orders, 0);
  const peak = Math.max(1, ...reporting.map(month => month.cents));
  const best = complete.reduce<(typeof comparison)[number] | undefined>(
    (result, month) => !result || month.cents > result.cents ? month : result, undefined,
  );
  const monthGroups = [...new Set(vouchers.map(voucher => voucher.month))];

  return <section className="voucher-preview" aria-labelledby="voucher-preview-title">
    <header className="voucher-preview-heading">
      <div className="voucher-preview-title-row">
        <h1 id="voucher-preview-title">Voucher Performance</h1>
        <span className="voucher-preview-label">Staging · Sample data</span>
      </div>
      <p>Shopee Malaysia</p>
    </header>

    <div className="voucher-preview-filters" aria-label="Report filters">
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

    <section className="voucher-preview-overview" aria-label="Voucher sales by month">
      <div className="voucher-preview-total" aria-live="polite">
        <h2>Confirmed voucher sales</h2>
        {reporting.length > 0 ? <>
          <strong>{sales(totalSales)}</strong>
          <p>{totalOrders} confirmed voucher {totalOrders === 1 ? "order" : "orders"}</p>
          {complete.length < comparison.length && <p className="voucher-preview-scope">Total includes available store reports only.</p>}
          {comparison.length > 1 && best && <p className="voucher-preview-best">Top month with full coverage <b>{monthName(best.month)}</b></p>}
        </> : <p>No report imported for the selected period.</p>}
      </div>
      <ul className="voucher-preview-months" aria-label="Monthly comparison" aria-live="polite">
        {comparison.map(month => {
          const partial = month.storesReported < month.storesExpected;
          const coverage = month.storesReported + "/" + month.storesExpected + " stores reporting";
          return <li className="voucher-preview-month" key={month.month}>
            <div className="voucher-preview-month-label">
              <span>{monthName(month.month)}</span>
              {month.storesReported > 0 && (partial
                ? <span className="voucher-preview-partial" aria-label={"Partial · " + coverage}>Partial · {month.storesReported}/{month.storesExpected}</span>
                : <small>{coverage}</small>)}
            </div>
            {month.storesReported > 0 ? <>
              <div className="voucher-preview-track" aria-hidden="true">
                <span className={partial ? "voucher-preview-bar partial" : "voucher-preview-bar"}
                  style={{width: 100 * month.cents / peak + "%"}}/>
              </div>
              <div className="voucher-preview-month-value"><b>{sales(month.cents)}</b><small>{month.orders} orders</small></div>
            </> : <small className="voucher-preview-missing">Not imported</small>}
          </li>;
        })}
      </ul>
    </section>

    <section className="voucher-preview-detail" aria-labelledby="voucher-preview-detail-title">
      <div className="voucher-preview-detail-head">
        <div>
          <h2 id="voucher-preview-detail-title">Voucher breakdown</h2>
          <p>Monthly totals count each order once, even when it used multiple vouchers.</p>
        </div>
        {vouchers.length > 0 && <span>{vouchers.length} voucher records</span>}
      </div>
      {vouchers.length ? <table className="voucher-preview-table" aria-labelledby="voucher-preview-detail-title">
        <thead><tr><th scope="col">Voucher</th><th scope="col" className="voucher-preview-store">Store</th><th scope="col">Orders</th><th scope="col">Confirmed sales</th></tr></thead>
        {monthGroups.map(month => <tbody key={month}>
          <tr className="voucher-preview-table-month"><th scope="rowgroup" colSpan={4}>{monthName(month)}</th></tr>
          {vouchers.filter(voucher => voucher.month === month).map(voucher => <tr key={voucher.store + "-" + voucher.code}>
            <th scope="row">
              <span>{voucher.name}</span>
              <small>{voucher.code} · {voucher.type}</small>
              <small className="voucher-preview-mobile-store">{voucher.store} · {voucher.from}–{voucher.to} {monthShortFormatter.format(dateFor(month))}</small>
            </th>
            <td className="voucher-preview-store">{voucher.store}<small>Valid {voucher.from}–{voucher.to} {monthShortFormatter.format(dateFor(month))}</small></td>
            <td>{voucher.orders}</td><td>{sales(voucher.cents)}</td>
          </tr>)}
        </tbody>)}
      </table> : <p className="voucher-preview-empty" role="status">No voucher report for these filters.</p>}
    </section>
  </section>;
}
