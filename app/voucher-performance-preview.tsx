"use client";

import {useEffect, useRef, useState} from "react";
import {knownTotal, type VoucherReport, type VoucherStore} from "./voucher-performance-data";
import "./voucher-performance-preview.css";

const monthFormatter = new Intl.DateTimeFormat("en-MY", {month: "short", year: "numeric", timeZone: "UTC"});
const periodFormatter = new Intl.DateTimeFormat("en-MY", {day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kuala_Lumpur"});
const moneyFormatter = new Intl.NumberFormat("en-MY", {style: "currency", currency: "MYR", currencyDisplay: "narrowSymbol"});
const dateFor = (month: string) => new Date(month + "-01T00:00:00Z");
const monthName = (month: string) => monthFormatter.format(dateFor(month));
const money = (cents: number | null) => cents === null ? "—" : moneyFormatter.format(cents / 100).replace(/\u00a0/g, " ");
const savings = (halfCents: number | null) => money(halfCents === null ? null : Math.round(halfCents / 2));
const count = (value: number | null) => value === null ? "—" : value.toLocaleString("en-MY");
const pageSize = 12;

function voucherPeriod(voucher: VoucherReport["vouchers"][number]) {
  const usePeriod = voucher.useFrom || voucher.useTo;
  const first = usePeriod ? voucher.useFrom : voucher.claimFrom;
  const last = usePeriod ? voucher.useTo : voucher.claimTo;
  const from = first && periodFormatter.format(new Date(first));
  const to = last && periodFormatter.format(new Date(last));
  const period = from && to ? (from === to ? from : `${from} – ${to}`) : from ? `From ${from}` : to ? `Until ${to}` : null;
  return period ? `${usePeriod ? "Use" : "Claim"} · ${period}` : "Voucher period unavailable";
}

export function VoucherPerformancePreview({refreshKey}: {refreshKey: number}) {
  const [period, setPeriod] = useState("all");
  const [store, setStore] = useState("all");
  const [type, setType] = useState("all");
  const [retry, setRetry] = useState(0);
  const [detailMonth, setDetailMonth] = useState("");
  const [upcomingOnly, setUpcomingOnly] = useState(false);
  const [voucherQuery, setVoucherQuery] = useState("");
  const [visibleRows, setVisibleRows] = useState(pageSize);
  const detailHeading = useRef<HTMLHeadingElement>(null);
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
        setDetailMonth("");
        setVoucherQuery("");
        setVisibleRows(pageSize);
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

  const selectedMonth = comparison.find(month => month.month === detailMonth) ?? comparison[0];
  const upcoming = current?.report?.upcoming ?? [];
  const monthVouchers = upcomingOnly ? upcoming : vouchers.filter(voucher => voucher.month === selectedMonth?.month);
  const search = voucherQuery.trim().toLowerCase();
  const matchingVouchers = monthVouchers.filter(voucher => `${voucher.name} ${voucher.code} ${voucher.store}`.toLowerCase().includes(search));

  return <section className="voucher-preview" aria-labelledby="voucher-preview-title" aria-busy={!current}>
    <header className="voucher-preview-header dashboard-brand-banner">
      <div className="voucher-title-block">
        <h1 id="voucher-preview-title">Voucher Performance</h1>
        <p>Shopee Malaysia · Co-Fund Vouchers</p>
      </div>
      {current?.report && stores.length > 0 && (upcomingOnly ?
        <dl className="voucher-preview-total voucher-upcoming-total" aria-label="Upcoming voucher totals">
          <div><dt>Upcoming Offers</dt><dd>{count(upcoming.length)}</dd></div>
          <div><dt>Allocated Quantity</dt><dd>{count(knownTotal(upcoming.map(voucher=>voucher.issued)))}</dd></div>
        </dl> : comparison.length > 0 &&
        <dl className="voucher-preview-total" aria-label="Selected period totals" aria-live="polite">
          <div><dt>Estimated Savings</dt><dd>{savings(total(month=>month.savingsHalfCents))}</dd><small>50% of known redeemed value</small></div>
          <div><dt>Total Voucher Value</dt><dd>{money(total(month=>month.issuedValueCents))}</dd><small>Issued × fixed voucher value</small></div>
          <div><dt>Voucher Offers</dt><dd>{count(total(month=>month.voucherTypes))}</dd><small>Distinct voucher codes per store</small></div>
        </dl>)}
    </header>
    <div className="voucher-workspace-controls">
      <div className="voucher-view-toggle" role="group" aria-label="Voucher View">
        <button type="button" aria-pressed={!upcomingOnly} onClick={()=>{
          if(!upcomingOnly)return;
          setUpcomingOnly(false);setVoucherQuery("");setVisibleRows(pageSize);
        }}>Monthly Performance</button>
        <button type="button" aria-pressed={upcomingOnly} onClick={()=>{
          if(upcomingOnly)return;
          setUpcomingOnly(true);setVoucherQuery("");setVisibleRows(pageSize);
        }}>Upcoming Vouchers{current?.report && <span>{count(upcoming.length)}</span>}</button>
      </div>
      <div className="voucher-preview-filters" aria-label="Report filters">
        {!upcomingOnly && <label>Issued In<select value={period} onChange={event => setPeriod(event.target.value)}>
          <option value="all">All</option>
          {[...new Set([...months,...(period === "all" ? [] : [period])])].sort().reverse().map(month =>
            <option key={month} value={month}>{monthName(month)}</option>)}
        </select></label>}
        <label>Store<select value={store} onChange={event => setStore(event.target.value)}>
          <option value="all">All authorized stores</option>
          {stores.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
        </select></label>
        <label>Voucher Type<select value={type} onChange={event => setType(event.target.value)}>
          <option value="all">All Voucher Types</option>
          <option value="fixed">Fixed Amount</option>
          <option value="percentage">Percentage</option>
        </select></label>
      </div>
    </div>

    {!current ? <p className="voucher-preview-state" role="status">Loading voucher report…</p>
      : current.error ? <div className="voucher-preview-state" role="alert">
        <p>{current.error}</p><button type="button" onClick={() => setRetry(value => value + 1)}>Retry</button>
      </div> : !stores.length ? <p className="voucher-preview-state" role="status">No authorized Shopee Malaysia stores.</p>
      : !upcomingOnly && !selectedMonth ? <p className="voucher-preview-state" role="status">No voucher records imported for this store.</p> : <>
      {!upcomingOnly && <>
      <section className="voucher-preview-panel" aria-labelledby="voucher-monthly-title">
        <header className="voucher-preview-panel-head">
          <div><h2 id="voucher-monthly-title">Monthly Performance</h2><p>Choose a month to see its voucher details.</p></div>
          {partial && <details className="voucher-preview-coverage">
            <summary>Data coverage</summary>
            <p>Totals sum known values. A dash means the value is unavailable. Uses are cumulative by issuance month. Savings use customer usage × voucher value ÷ 2. Percentage vouchers need actual discount amounts.</p>
          </details>}
        </header>
        <table className="voucher-preview-table voucher-monthly-table" aria-labelledby="voucher-monthly-title" role="table">
          <thead role="rowgroup"><tr role="row">
            <th scope="col" role="columnheader">Issuance month</th><th scope="col" role="columnheader">Offers</th>
            <th scope="col" role="columnheader">Issued</th><th scope="col" role="columnheader">Used</th>
            <th scope="col" role="columnheader">Total Voucher Value</th><th scope="col" role="columnheader">Savings</th>
          </tr></thead>
          <tbody role="rowgroup">
            {comparison.map(month => <tr key={month.month} role="row" data-selected={month.month === selectedMonth?.month ? "true" : undefined}>
              <th scope="row" role="rowheader">
                <button className="voucher-month-button" type="button" aria-pressed={month.month === selectedMonth?.month}
                  aria-controls="voucher-detail" onClick={() => {
                    setDetailMonth(month.month);
                    setVoucherQuery("");
                    setVisibleRows(pageSize);
                    requestAnimationFrame(() => {
                      detailHeading.current?.focus({preventScroll:true});
                      detailHeading.current?.scrollIntoView({block:"start"});
                    });
                  }}>{monthName(month.month)} <span aria-hidden="true">›</span></button>
                {!month.available ? <small>No Source Records</small> : store === "all" &&
                  <small>{month.storesReported}/{month.storesExpected} Stores With Data</small>}
              </th>
              <td role="cell" data-label="Offers">{count(month.voucherTypes)}</td>
              <td role="cell" data-label="Issued">{count(month.issued)}</td>
              <td role="cell" data-label="Used">{count(month.used)}</td>
              <td role="cell" data-label="Total Voucher Value">{money(month.issuedValueCents)}</td>
              <td role="cell" data-label="Savings" className="voucher-preview-money">{savings(month.savingsHalfCents)}</td>
            </tr>)}
          </tbody>
        </table>
      </section>
      </>}

      <section id="voucher-detail" className="voucher-preview-panel" aria-labelledby="voucher-preview-detail-title">
        <header className="voucher-preview-panel-head">
          <div>
            <h2 id="voucher-preview-detail-title" tabIndex={-1} ref={detailHeading}>
              {upcomingOnly ? "Upcoming Vouchers" : selectedMonth && `${monthName(selectedMonth.month)} Vouchers`}
            </h2>
            <p>{count(matchingVouchers.length)} {matchingVouchers.length === 1 ? "offer" : "offers"}
              {upcomingOnly && <>{` · ${count(knownTotal(matchingVouchers.map(voucher=>voucher.issued)))} allocated`}</>}
              {!upcomingOnly && selectedMonth && selectedMonth.missingIssuedValue > 0 && ` · ${selectedMonth.missingIssuedValue} without a known total value`}
              {!upcomingOnly && selectedMonth && selectedMonth.missingSavings > 0 && ` · ${selectedMonth.missingSavings} without known savings`}
            </p>
          </div>
          {monthVouchers.length > 0 && <input className="voucher-preview-search" type="search" value={voucherQuery}
            aria-label="Search voucher name, code or store" placeholder="Search voucher, code or store"
            onChange={event => {setVoucherQuery(event.target.value); setVisibleRows(pageSize);}}/>}
        </header>
        {!matchingVouchers.length ? <p className="voucher-preview-empty" role="status">
          {search ? "No vouchers match this search." : upcomingOnly ? "No upcoming vouchers in the imported records." : "No voucher offers match the selected filters."}
        </p> : <>
          <table className="voucher-preview-table voucher-details-table" aria-labelledby="voucher-preview-detail-title" role="table">
            <thead role="rowgroup"><tr role="row">
              <th scope="col" role="columnheader">Voucher</th><th scope="col" role="columnheader">Voucher Value</th>
              <th scope="col" role="columnheader">{upcomingOnly ? "Allocated quantity" : "Issued"}</th>
              {!upcomingOnly && <><th scope="col" role="columnheader">Used</th>
                <th scope="col" role="columnheader">Savings</th></>}
            </tr></thead>
            <tbody role="rowgroup">
              {matchingVouchers.slice(0,visibleRows).map(voucher => <tr key={`${voucher.storeId}-${voucher.month}-${voucher.code}`} role="row">
                <th scope="row" role="rowheader">
                  <span>{voucher.name}</span>
                  <small>{store === "all" && `${voucher.store} · `}{voucher.code}</small>
                  <small>{voucherPeriod(voucher)}</small>
                </th>
                <td role="cell" data-label="Voucher Value">{voucher.faceValue || "—"}</td>
                <td role="cell" data-label={upcomingOnly ? "Allocated quantity" : "Issued"}>{count(voucher.issued)}</td>
                {!upcomingOnly && <><td role="cell" data-label="Used">{count(voucher.used)}</td>
                  <td role="cell" data-label="Savings" className="voucher-preview-money">{savings(voucher.savingsHalfCents)}</td></>}
              </tr>)}
            </tbody>
          </table>
          {visibleRows < matchingVouchers.length && <footer className="voucher-preview-panel-foot">
            <span>Showing {count(visibleRows)} of {count(matchingVouchers.length)}</span>
            <button type="button" onClick={() => setVisibleRows(rows => rows + pageSize)}>Show more vouchers</button>
          </footer>}
        </>}
      </section>
    </>}
  </section>;
}
