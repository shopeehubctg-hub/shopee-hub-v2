"use client";

import {useEffect, useState} from "react";
import {knownTotal, voucherTypes, type VoucherReport, type VoucherStore} from "./voucher-performance-data";
import "./voucher-performance-preview.css";

const monthFormatter = new Intl.DateTimeFormat("en-MY", {month: "short", year: "numeric", timeZone: "UTC"});
const captureFormatter = new Intl.DateTimeFormat("en-MY", {day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kuala_Lumpur"});
const moneyFormatter = new Intl.NumberFormat("en-MY", {style: "currency", currency: "MYR", currencyDisplay: "narrowSymbol"});
const dateFor = (month: string) => new Date(month + "-01T00:00:00Z");
const monthName = (month: string) => monthFormatter.format(dateFor(month));
const money = (cents: number | null) => cents === null ? "—" : moneyFormatter.format(cents / 100).replace(/\u00a0/g, " ");
const savings = (halfCents: number | null) => money(halfCents === null ? null : Math.round(halfCents / 2));
const count = (value: number | null) => value === null ? "—" : value.toLocaleString("en-MY");
const typeLabels = {fixed: "Fixed amount", percentage: "Percentage", unknown: "Amount not recorded"};
const pageSize = 12;

export function VoucherPerformancePreview({refreshKey}: {refreshKey: number}) {
  const [period, setPeriod] = useState("all");
  const [store, setStore] = useState("all");
  const [type, setType] = useState("all");
  const [retry, setRetry] = useState(0);
  const [visibleRows, setVisibleRows] = useState<Record<string, number>>({});
  const [months, setMonths] = useState<string[]>([]);
  const [stores, setStores] = useState<VoucherStore[]>([]);
  const [result, setResult] = useState<{key: string; report?: VoucherReport; error?: string}>();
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
        if (period === "all") setMonths(data.months);
        setVisibleRows({});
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
  const total = (read: (month: typeof comparison[number]) => number | null) =>
    comparison.length ? knownTotal(comparison.map(read)) : null;
  const partial = comparison.some(month => month.storesVerified < month.storesExpected
    || month.missingIssued > 0 || month.missingUsed > 0 || month.missingIssuedValue > 0 || month.missingSavings > 0);

  return <section className="voucher-preview" aria-labelledby="voucher-preview-title" aria-busy={!current}>
    <header className="voucher-preview-heading">
      <div className="voucher-preview-title-row">
        <h1 id="voucher-preview-title">Voucher Performance</h1>
        <span className="voucher-preview-label">Staging</span>
      </div>
      <p>Shopee Malaysia · Co-Fund vouchers</p>
    </header>

    <div className="voucher-preview-filters" aria-label="Report filters">
      <label>Issued in<select value={period} onChange={event => setPeriod(event.target.value)}>
        <option value="all">All imported months</option>
        {[...new Set([...months,...(period === "all" ? [] : [period])])].sort().reverse().map(month =>
          <option key={month} value={month}>{monthName(month)}</option>)}
      </select></label>
      <label>Store<select value={store} onChange={event => setStore(event.target.value)}>
        <option value="all">All authorized stores</option>
        {stores.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
      </select></label>
      <label>Voucher type<select value={type} onChange={event => setType(event.target.value)}>
        <option value="all">All voucher types</option>
        {voucherTypes.map(value => <option key={value} value={value}>{typeLabels[value]}</option>)}
      </select></label>
    </div>

    {!current ? <p className="voucher-preview-state" role="status">Loading voucher report…</p>
      : current.error ? <div className="voucher-preview-state" role="alert">
        <p>{current.error}</p><button type="button" onClick={() => setRetry(value => value + 1)}>Retry</button>
      </div> : !stores.length ? <p className="voucher-preview-state" role="status">No authorized Shopee Malaysia stores.</p>
      : !comparison.length ? <p className="voucher-preview-state" role="status">No voucher records imported for this store.</p> : <>
      <dl className="voucher-preview-total" aria-label="Selected period totals" aria-live="polite">
        <div className="voucher-preview-value-total"><dt>Total Voucher Value</dt><dd>{money(total(month => month.issuedValueCents))}</dd></div>
        <div><dt>Voucher offers</dt><dd>{count(total(month => month.voucherTypes))}</dd></div>
        <div><dt>Estimated savings <small>50%</small></dt><dd>{savings(total(month => month.savingsHalfCents))}</dd></div>
      </dl>

      <section className="voucher-preview-detail" aria-labelledby="voucher-preview-detail-title">
        <header className="voucher-preview-detail-head">
          <h2 id="voucher-preview-detail-title">Vouchers by issuance month</h2>
          {partial && <p>Totals use available records. A dash means the value is unavailable.</p>}
        </header>
        <p className="voucher-preview-method">Total Voucher Value = issued × fixed voucher value. Estimated savings = customer used × voucher value ÷ 2. Usage is cumulative across months. Percentage vouchers need the actual discount amount to calculate savings.</p>
        <table className="voucher-preview-table" aria-labelledby="voucher-preview-detail-title">
          <thead><tr>
            <th scope="col">Month / voucher</th>
            <th scope="col">Voucher Value</th>
            <th scope="col">Issued</th>
            <th scope="col">Used</th>
            <th scope="col">Savings</th>
          </tr></thead>
          {comparison.map((month,index) => {
            const monthVouchers = vouchers.filter(voucher => voucher.month === month.month);
            const shown = visibleRows[month.month] ?? (index === 0 ? pageSize : 0);
            const missing = [
              month.missingIssued && `${month.missingIssued} missing issued`,
              month.missingUsed && `${month.missingUsed} missing usage`,
              month.missingIssuedValue && `${month.missingIssuedValue} missing total value`,
              month.missingSavings && `${month.missingSavings} missing savings`,
            ].filter(Boolean);
            return <tbody key={month.month}>
              <tr className="voucher-preview-table-month">
                <th scope="rowgroup">
                  {monthVouchers.length ? <button className="voucher-preview-expand" type="button" aria-expanded={shown > 0}
                    onClick={() => setVisibleRows(rows => ({...rows,[month.month]: shown ? 0 : pageSize}))}>
                      <span aria-hidden="true">{shown ? "▾" : "▸"}</span> {monthName(month.month)}
                    </button> : monthName(month.month)}
                  {month.available ? <small>{month.voucherTypes !== null && `${count(month.voucherTypes)} offers · `}{month.storesReported}/{month.storesExpected} stores with data
                    {month.storesVerified < month.storesExpected && ` · ${month.storesVerified} fully verified`}
                  </small> : <small>No source records</small>}
                  {missing.length > 0 && <small>{missing.join(" · ")}</small>}
                </th>
                <td>{money(month.issuedValueCents)}</td><td>{count(month.issued)}</td>
                <td>{count(month.used)}</td><td>{savings(month.savingsHalfCents)}</td>
              </tr>
              {monthVouchers.slice(0,shown).map(voucher => <tr key={voucher.storeId + "-" + voucher.code}>
                <th scope="row">
                  <span>{voucher.name}</span>
                  <small>{voucher.store} · {voucher.code}</small>
                  <small>As of {captureFormatter.format(new Date(voucher.observedAt))}</small>
                </th>
                <td>{voucher.faceValue || "—"}</td>
                <td>{count(voucher.issued)}</td><td>{count(voucher.used)}</td>
                <td>{savings(voucher.savingsHalfCents)}</td>
              </tr>)}
              {shown > 0 && shown < monthVouchers.length && <tr><td colSpan={5}>
                <button className="voucher-preview-expand" type="button"
                  onClick={() => setVisibleRows(rows => ({...rows,[month.month]: shown + pageSize}))}>
                  Show more · {shown} of {monthVouchers.length}
                </button>
              </td></tr>}
            </tbody>;
          })}
        </table>
      </section>
    </>}
  </section>;
}
