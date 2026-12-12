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
  const partial = comparison.some(month => month.storesReported < month.storesExpected);
  const totals = reporting.length > 0;
  const numberOfMetrics = showCoFundAmounts ? 3 : 1;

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
      <dl className="voucher-preview-total" aria-label="Selected period totals" aria-live="polite">
        <div><dt>Orders using vouchers</dt><dd>{totals ? count(totalOrders) : "—"}</dd></div>
        {showCoFundAmounts && <>
          <div><dt>Total Co-Fund Used</dt><dd>{totals ? rebate(totalUsed) : "—"}</dd></div>
          <div><dt>Total Shopee Rebate <small>50%</small></dt><dd>{totals ? rebate(totalRebate) : "—"}</dd></div>
        </>}
      </dl>

      <section className="voucher-preview-detail" aria-labelledby="voucher-preview-detail-title">
        <header className="voucher-preview-detail-head">
          <h2 id="voucher-preview-detail-title">Voucher details by month</h2>
          {partial && totals && <p>Totals cover imported reports</p>}
        </header>
        <table className="voucher-preview-table" aria-labelledby="voucher-preview-detail-title">
          <thead><tr>
            <th scope="col">Voucher</th>
            <th scope="col" className="voucher-preview-orders">Orders</th>
            {showCoFundAmounts && <><th scope="col">Co-Fund Used</th><th scope="col">Shopee Rebate</th></>}
          </tr></thead>
          {comparison.map(month => {
            const monthVouchers = vouchers.filter(voucher => voucher.month === month.month);
            const imported = month.storesReported > 0;
            return <tbody key={month.month}>
              <tr className="voucher-preview-table-month">
                <th scope="rowgroup">
                  {monthName(month.month)}
                  {imported && <small>{month.storesReported}/{month.storesExpected} stores reporting</small>}
                </th>
                {imported ? <>
                  <td>{count(month.orders)}</td>
                  {showCoFundAmounts && <><td>{rebate(month.usedCents)}</td><td>{rebate(month.rebateCents)}</td></>}
                </> : <td colSpan={numberOfMetrics} className="voucher-preview-missing">Not imported</td>}
              </tr>
              {monthVouchers.map(voucher => <tr key={voucher.storeId + "-" + voucher.code}>
                <th scope="row">
                  <span>{voucher.name}</span>
                  <small>{voucher.store} · {voucher.code}</small>
                  <small>{voucher.type}{voucher.amountCents === null ? "" : " · " + rebate(voucher.amountCents) + " per order"} · {voucher.from}–{voucher.to} {monthShortFormatter.format(dateFor(month.month))}</small>
                </th>
                <td>{count(voucher.orders)}</td>
                {showCoFundAmounts && <>
                  <td>{voucher.usedCents === null ? "—" : rebate(voucher.usedCents)}</td>
                  <td>{voucher.rebateCents === null ? "—" : rebate(voucher.rebateCents)}</td>
                </>}
              </tr>)}
            </tbody>;
          })}
        </table>
      </section>
    </>}
  </section>;
}
