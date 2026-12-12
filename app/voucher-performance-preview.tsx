"use client";

import {useEffect, useState} from "react";
import {voucherPreviewPeriods, voucherTypes, type VoucherPreviewResponse, type VoucherStore} from "./voucher-preview-data";
import "./voucher-performance-preview.css";

const monthFormatter = new Intl.DateTimeFormat("en-MY", {month: "short", year: "numeric", timeZone: "UTC"});
const monthShortFormatter = new Intl.DateTimeFormat("en-MY", {month: "short", timeZone: "UTC"});
const rebateFormatter = new Intl.NumberFormat("en-MY", {style: "currency", currency: "MYR", currencyDisplay: "narrowSymbol"});
const dateFor = (month: string) => new Date(month + "-01T00:00:00Z");
const monthName = (month: string) => monthFormatter.format(dateFor(month));
const rebate = (cents: number) => rebateFormatter.format(cents / 100);
const count = (orders: number) => orders.toLocaleString("en-MY");

export function VoucherPerformancePreview({refreshKey}: {refreshKey: number}) {
  const [period, setPeriod] = useState("last-three");
  const [store, setStore] = useState("all");
  const [type, setType] = useState("all");
  const [retry, setRetry] = useState(0);
  const [stores, setStores] = useState<VoucherStore[]>([]);
  const [result, setResult] = useState<{key: string; report?: VoucherPreviewResponse; error?: string}>();
  const key = JSON.stringify([period, store, type, refreshKey, retry]);

  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({period, store, type});
    async function load() {
      try {
        const response = await fetch("/api/voucher-performance?" + query, {signal: controller.signal, cache: "no-store"});
        const data = await response.json();
        if (controller.signal.aborted) return;
        if (response.status === 403) setStores([]);
        if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : "Could not load voucher performance.");
        setStores(data.stores);
        setResult({key, report: data});
      } catch (error) {
        if (!controller.signal.aborted) setResult({key, error: error instanceof Error ? error.message : "Could not load voucher performance."});
      }
    }
    void load();
    return () => controller.abort();
  }, [key, period, store, type]);

  const current = result?.key === key ? result : undefined;
  const comparison = current?.report?.comparison ?? [];
  const vouchers = current?.report?.vouchers ?? [];
  const reporting = comparison.filter(month => month.storesReported > 0);
  const totalOrders = reporting.reduce((total, month) => total + month.orders, 0);
  const showCoFundAmounts = type === "all" || type === "Co-Fund";
  const totalUsed = reporting.reduce((total, month) => total + month.usedCents, 0);
  const totalRebate = reporting.reduce((total, month) => total + month.rebateCents, 0);
  const peak = Math.max(1, ...reporting.map(month => month.orders));
  const partial = comparison.some(month => month.storesReported < month.storesExpected);
  const monthGroups = [...new Set(vouchers.map(voucher => voucher.month))];

  return <section className="voucher-preview" aria-labelledby="voucher-preview-title" aria-busy={!current}>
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
        {voucherPreviewPeriods.slice(1).reverse().map(month => <option key={month} value={month}>{monthName(month)}</option>)}
      </select></label>
      <label>Store<select value={store} onChange={event => setStore(event.target.value)}>
        <option value="all">All authorized stores</option>
        {stores.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
      </select></label>
      <label>Voucher type<select value={type} onChange={event => setType(event.target.value)}>
        <option value="all">All voucher types</option>
        {voucherTypes.map(name => <option key={name}>{name}</option>)}
      </select></label>
    </div>

    {!current ? <p className="voucher-preview-state" role="status">Loading voucher report…</p>
      : current.error ? <div className="voucher-preview-state" role="alert">
        <p>{current.error}</p><button type="button" onClick={() => setRetry(value => value + 1)}>Retry</button>
      </div> : !stores.length ? <p className="voucher-preview-state" role="status">No authorized Shopee Malaysia stores.</p> : <>
      <section className="voucher-preview-overview" aria-label="Voucher orders and Shopee rebate by month">
        <div className="voucher-preview-total" aria-live="polite">
          <h2>Orders using vouchers</h2>
          {reporting.length > 0 ? <>
            <strong>{count(totalOrders)}</strong>
            {showCoFundAmounts && <dl className="voucher-preview-cofund">
              <div><dt>Total CoFund Voucher Amount Used</dt><dd>{rebate(totalUsed)}</dd></div>
              <div><dt>Total Shopee Rebate</dt><dd>{rebate(totalRebate)}</dd></div>
            </dl>}
            {partial && <p className="voucher-preview-scope">Totals reflect available reports.</p>}
          </> : <p>No report imported for the selected period.</p>}
        </div>
        <ul className="voucher-preview-months" aria-label="Monthly comparison" aria-live="polite">
          {comparison.map(month => {
            const incomplete = month.storesReported < month.storesExpected;
            const coverage = month.storesReported + "/" + month.storesExpected + " stores reporting";
            return <li className="voucher-preview-month" key={month.month}>
              <div className="voucher-preview-month-label">
                <span>{monthName(month.month)}</span>
                {month.storesReported > 0 && (incomplete
                  ? <span className="voucher-preview-partial" aria-label={"Partial · " + coverage}>Partial · {month.storesReported}/{month.storesExpected}</span>
                  : <small>{coverage}</small>)}
              </div>
              {month.storesReported > 0 ? <>
                <div className="voucher-preview-track" aria-hidden="true">
                  <span className={incomplete ? "voucher-preview-bar partial" : "voucher-preview-bar"}
                    style={{width: 100 * month.orders / peak + "%"}}/>
                </div>
                <div className="voucher-preview-month-value"><b>{count(month.orders)} orders</b>{showCoFundAmounts && <small>{rebate(month.rebateCents)} rebate</small>}</div>
              </> : <small className="voucher-preview-missing">Not imported</small>}
            </li>;
          })}
        </ul>
      </section>

      <section className="voucher-preview-detail" aria-labelledby="voucher-preview-detail-title">
        <div className="voucher-preview-detail-head">
          <div>
            <h2 id="voucher-preview-detail-title">Voucher breakdown</h2>
            <p>Orders are counted once in monthly totals, even when vouchers are combined.</p>
            {showCoFundAmounts && <p>Co-Fund amount used is the voucher amount × orders using it. Shopee rebate is 50% of that amount.</p>}
          </div>
          {vouchers.length > 0 && <span>{vouchers.length} voucher records</span>}
        </div>
        {vouchers.length ? <table className="voucher-preview-table" aria-labelledby="voucher-preview-detail-title">
          <thead><tr><th scope="col">Voucher</th><th scope="col" className="voucher-preview-store">Store</th><th scope="col" aria-label="Orders using this voucher">Orders</th><th scope="col">Shopee rebate</th></tr></thead>
          {monthGroups.map(month => <tbody key={month}>
            <tr className="voucher-preview-table-month"><th scope="rowgroup" colSpan={4}>{monthName(month)}</th></tr>
            {vouchers.filter(voucher => voucher.month === month).map(voucher => <tr key={voucher.storeId + "-" + voucher.code}>
              <th scope="row">
                <span>{voucher.name}</span>
                <small>{voucher.code} · {voucher.type}{voucher.amountCents === null ? "" : " · " + rebate(voucher.amountCents) + " each"}</small>
                <small className="voucher-preview-mobile-store">{voucher.store} · {voucher.from}–{voucher.to} {monthShortFormatter.format(dateFor(month))}</small>
              </th>
              <td className="voucher-preview-store">{voucher.store}<small>Valid {voucher.from}–{voucher.to} {monthShortFormatter.format(dateFor(month))}</small></td>
              <td>{count(voucher.orders)}</td><td>{voucher.rebateCents === null ? "—" : rebate(voucher.rebateCents)}</td>
            </tr>)}
          </tbody>)}
        </table> : <p className="voucher-preview-empty" role="status">No voucher report for these filters.</p>}
      </section>
    </>}
  </section>;
}
