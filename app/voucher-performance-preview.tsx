"use client";

import {useEffect, useState, type CSSProperties} from "react";
import {knownTotal, type VoucherReport, type VoucherStore} from "./voucher-performance-data";
import "./voucher-performance-preview.css";

const monthFormatter = new Intl.DateTimeFormat("en-MY", {month: "short", year: "numeric", timeZone: "UTC"});
const shortMonthFormatter = new Intl.DateTimeFormat("en-MY", {month: "short", timeZone: "UTC"});
const periodFormatter = new Intl.DateTimeFormat("en-MY", {day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kuala_Lumpur"});
const moneyFormatter = new Intl.NumberFormat("en-MY", {style: "currency", currency: "MYR", currencyDisplay: "narrowSymbol"});
const axisFormatter = new Intl.NumberFormat("en-MY", {notation: "compact", maximumFractionDigits: 2});
const dateFor = (month: string) => new Date(month + "-01T00:00:00Z");
const monthName = (month: string) => monthFormatter.format(dateFor(month));
const money = (cents: number | null) => cents === null ? "—" : moneyFormatter.format(cents / 100).replace(/\u00a0/g, " ");
const savings = (halfCents: number | null) => money(halfCents === null ? null : Math.round(halfCents / 2));
const count = (value: number | null) => value === null ? "—" : value.toLocaleString("en-MY");
const pageSize = 12;
const chartSteps = [0, 1, 2, 3, 4];
const filterTypes = [["all", "All Voucher Types"], ["fixed", "Fixed Amount"], ["percentage", "Percentage"]] as const;
type VoucherMonth = VoucherReport["comparison"][number];
const voucherMetrics = {
  savingsHalfCents: {label: "Estimated Savings", shortLabel: "Savings", format: savings},
  voucherTypes: {label: "Voucher Offers", shortLabel: "Offers", format: count},
  issued: {label: "Vouchers Issued", shortLabel: "Issued", format: count},
  used: {label: "Vouchers Used", shortLabel: "Used", format: count},
} as const;
type VoucherMetric = keyof typeof voucherMetrics;
const metricKeys = Object.keys(voucherMetrics) as VoucherMetric[];

function voucherPeriod(voucher: VoucherReport["vouchers"][number]) {
  const usePeriod = voucher.useFrom || voucher.useTo;
  const first = usePeriod ? voucher.useFrom : voucher.claimFrom;
  const last = usePeriod ? voucher.useTo : voucher.claimTo;
  const from = first && periodFormatter.format(new Date(first));
  const to = last && periodFormatter.format(new Date(last));
  const period = from && to ? (from === to ? from : `${from} – ${to}`) : from ? `From ${from}` : to ? `Until ${to}` : null;
  return period ? `${usePeriod ? "Use" : "Claim"} · ${period}` : "Voucher Period Unavailable";
}

function VoucherActivity({months, selected, metric, compareCounts, onCompareCounts, onSelect}: {
  months: readonly VoucherMonth[];
  selected: VoucherMonth;
  metric: VoucherMetric;
  compareCounts: boolean;
  onCompareCounts: () => void;
  onSelect: (month: string) => void;
}) {
  const chronological = [...months].sort((a, b) => a.month.localeCompare(b.month));
  const showYears = chronological[0].month.slice(0, 4) !== chronological[chronological.length - 1].month.slice(0, 4);
  const canCompare = metric === "issued" || metric === "used";
  const comparing = canCompare && compareCounts;
  const series: readonly VoucherMetric[] = comparing ? ["issued", "used"] : [metric];
  const currency = metric === "savingsHalfCents";
  const chartValue = (month: VoucherMonth, key: VoucherMetric) => {
    const value = month[key];
    return key === "savingsHalfCents" && value !== null ? Math.round(value / 2) : value;
  };
  const largest = Math.max(0, ...months.flatMap(month => series.map(key => chartValue(month, key) ?? 0)));
  const roughStep = Math.max(1, largest / 4);
  const magnitude = 10 ** Math.floor(Math.log10(roughStep));
  const step = Math.ceil(([1, 2, 2.5, 5, 10].find(unit => unit * magnitude >= roughStep) ?? 10) * magnitude);
  const maximum = step * 4;
  const title = comparing ? "Issued and Used by Month" : `${voucherMetrics[metric].label} by Month`;

  return <section id="voucher-monthly-activity" className="voucher-preview-panel voucher-activity" aria-labelledby="voucher-monthly-title">
    <header className="voucher-preview-panel-head">
      <div><h2 id="voucher-monthly-title">{title}</h2><p>Select a month to see its vouchers.</p></div>
      <div className="voucher-chart-tools">
        {comparing && <ul className="voucher-chart-legend" aria-label="Chart legend">
          <li><i data-series="issued" aria-hidden="true"/>Issued</li>
          <li><i data-series="used" aria-hidden="true"/>Used</li>
        </ul>}
        {currency && <span className="voucher-chart-unit">MYR (RM)</span>}
        {canCompare && <button type="button" className="voucher-chart-compare" aria-pressed={comparing}
          onClick={onCompareCounts}>Compare Issued &amp; Used</button>}
      </div>
    </header>
    <div className="voucher-chart">
      <div className="voucher-chart-axis" aria-hidden="true">
        {chartSteps.map(value => <span key={value} style={{bottom: `${value * 25}%`}}>{axisFormatter.format(value * step / (currency ? 100 : 1))}</span>)}
      </div>
      <div className="voucher-chart-scroll">
        <div className="voucher-chart-months" role="group" aria-label={title}
          style={{"--voucher-month-count": chronological.length} as CSSProperties}>
          <div className="voucher-chart-grid" aria-hidden="true">
            {chartSteps.map(value => <i key={value} style={{bottom: `${value * 25}%`}}/>)}
          </div>
          {chronological.map(month => {
            const values = series.map(key => {
              const {shortLabel, format} = voucherMetrics[key];
              return `${shortLabel} ${month[key] === null ? "unavailable" : format(month[key])}`;
            });
            const label = [monthName(month.month), ...values].join(" · ");
            return <button type="button" key={month.month} className="voucher-chart-month"
              aria-label={label} title={label} aria-pressed={month.month === selected.month} aria-controls="voucher-detail"
              onClick={() => onSelect(month.month)}>
              <span className="voucher-chart-bars" aria-hidden="true">
                {series.map(key => {
                  const value = chartValue(month, key);
                  return <i key={key} data-series={key}
                    data-value={value === null ? "unknown" : value === 0 ? "zero" : "positive"}
                    style={{height: `${(value ?? 0) / maximum * 100}%`}}/>;
                })}
              </span>
              <span className="voucher-chart-month-label" aria-hidden="true">{shortMonthFormatter.format(dateFor(month.month))}
                {showYears && <small>{month.month.slice(0, 4)}</small>}
              </span>
            </button>;
          })}
        </div>
      </div>
    </div>
    <div className="voucher-chart-readout">
      <div aria-live="polite" aria-atomic="true">
        <strong>{monthName(selected.month)}</strong>
        {series.map(key => <span key={key}>{voucherMetrics[key].shortLabel} <b>{voucherMetrics[key].format(selected[key])}</b></span>)}
      </div>
      <a href="#voucher-detail">View Vouchers <span aria-hidden="true">↓</span></a>
    </div>
    {months.some(month => series.some(key => month[key] === null)) && <p className="voucher-chart-note">Dashes show unavailable values.</p>}
  </section>;
}

export function VoucherPerformancePreview({refreshKey}: {refreshKey: number}) {
  const [period, setPeriod] = useState("all");
  const [store, setStore] = useState("all");
  const [type, setType] = useState("all");
  const [chartMetric, setChartMetric] = useState<VoucherMetric>("savingsHalfCents");
  const [compareCounts, setCompareCounts] = useState(false);
  const [retry, setRetry] = useState(0);
  const [detailMonth, setDetailMonth] = useState("");
  const [upcomingOnly, setUpcomingOnly] = useState(false);
  const [voucherQuery, setVoucherQuery] = useState("");
  const [visibleRows, setVisibleRows] = useState(pageSize);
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
  const total = (read: (month: VoucherMonth) => number | null) =>
    comparison.length ? knownTotal(comparison.map(read)) : null;
  const partial = comparison.some(month => month.storesVerified < month.storesExpected
    || month.missingIssued > 0 || month.missingUsed > 0 || month.missingIssuedValue > 0 || month.missingSavings > 0);
  const selectedMonth = comparison.find(month => month.month === detailMonth) ?? comparison[0];
  const upcoming = current?.report?.upcoming ?? [];
  const monthVouchers = upcomingOnly ? upcoming : vouchers.filter(voucher => voucher.month === selectedMonth?.month);
  const search = voucherQuery.trim().toLowerCase();
  const matchingVouchers = monthVouchers.filter(voucher => `${voucher.name} ${voucher.code} ${voucher.store}`.toLowerCase().includes(search));

  function resetVoucherList() {
    setVoucherQuery("");
    setVisibleRows(pageSize);
  }

  return <section className="voucher-preview" aria-labelledby="voucher-preview-title" aria-busy={!current}>
    <header className="voucher-preview-header dashboard-brand-banner">
      <div><h1 id="voucher-preview-title">Voucher Performance</h1><p>Shopee Malaysia · Co-Funded Vouchers</p></div>
      <button className="voucher-upcoming-action" type="button" onClick={() => {
        setUpcomingOnly(value => !value);
        resetVoucherList();
      }}>{upcomingOnly ? "Back to Performance" : "Upcoming Vouchers"}{!upcomingOnly && upcoming.length > 0 && <span>{count(upcoming.length)}</span>}</button>
    </header>
    <div className="voucher-preview-filters" role="group" aria-label="Report filters">
      <label>Store<select value={store} onChange={event => setStore(event.target.value)}>
        <option value="all">All Stores</option>
        {stores.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
      </select></label>
      {!upcomingOnly && <label>Issued In<select value={period} onChange={event => setPeriod(event.target.value)}>
        <option value="all">All</option>
        {[...new Set([...months,...(period === "all" ? [] : [period])])].sort().reverse().map(month =>
          <option key={month} value={month}>{monthName(month)}</option>)}
      </select></label>}
      <label>Voucher Type<select value={type} onChange={event => setType(event.target.value)}>
          {filterTypes.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
    </div>

    {!current ? <p className="voucher-preview-state" role="status">Loading voucher report…</p>
      : current.error ? <div className="voucher-preview-state" role="alert">
        <p>{current.error}</p><button type="button" onClick={() => setRetry(value => value + 1)}>Retry</button>
      </div> : !stores.length ? <p className="voucher-preview-state" role="status">No authorized Shopee Malaysia stores.</p>
      : !upcomingOnly && !selectedMonth ? <p className="voucher-preview-state" role="status">No voucher records for this store.</p> : <>
      {!upcomingOnly && selectedMonth && <>
        <div>
          <p className="voucher-metric-hint" id="voucher-metric-hint">Choose a metric to chart.</p>
          <div className="voucher-preview-total" role="group" aria-labelledby="voucher-metric-hint">
            {metricKeys.map(key => <button key={key} type="button" aria-pressed={chartMetric === key}
              aria-controls="voucher-monthly-activity" onClick={() => {
                setChartMetric(key);
                setCompareCounts(false);
              }}>
              <span>{voucherMetrics[key].label}</span><strong>{voucherMetrics[key].format(total(month => month[key]))}</strong>
              {key === "savingsHalfCents" && <small>Shopee’s share of voucher costs</small>}
            </button>)}
          </div>
        </div>
        <div className="voucher-preview-context">
          <p>Total Voucher Value <strong>{money(total(month => month.issuedValueCents))}</strong></p>
          <details className="voucher-preview-coverage">
            <summary>{partial ? "Some Data Is Missing" : "About These Figures"}</summary>
            <p>Figures use available records. A dash means a value is unavailable. Usage is counted in the month the voucher was issued.</p>
            <p>Total voucher value uses issued quantity × fixed voucher value. Estimated savings use vouchers used × fixed value ÷ 2. Percentage vouchers need the actual discount amount.</p>
            {store === "all" && <p>{monthName(selectedMonth.month)} · {selectedMonth.storesReported} of {selectedMonth.storesExpected} stores with data.</p>}
            {selectedMonth.missingIssuedValue > 0 && <p>{count(selectedMonth.missingIssuedValue)} {selectedMonth.missingIssuedValue === 1 ? "offer has" : "offers have"} no known voucher value total this month.</p>}
            {selectedMonth.missingSavings > 0 && <p>{count(selectedMonth.missingSavings)} {selectedMonth.missingSavings === 1 ? "offer has" : "offers have"} no known savings this month.</p>}
          </details>
        </div>
        <VoucherActivity months={comparison} selected={selectedMonth} metric={chartMetric} compareCounts={compareCounts}
          onCompareCounts={() => setCompareCounts(value => !value)} onSelect={month => {
          setDetailMonth(month);
          resetVoucherList();
        }}/>
      </>}

      <section id="voucher-detail" className="voucher-preview-panel" tabIndex={-1} aria-labelledby="voucher-preview-detail-title">
        <header className="voucher-preview-panel-head">
          <div>
            <h2 id="voucher-preview-detail-title">{upcomingOnly ? "Upcoming Vouchers" : selectedMonth && `${monthName(selectedMonth.month)} Vouchers`}</h2>
            {(!upcomingOnly || monthVouchers.length > 0) && <p>{count(matchingVouchers.length)} {matchingVouchers.length === 1 ? "offer" : "offers"}
              {upcomingOnly ? ` · ${count(knownTotal(matchingVouchers.map(voucher => voucher.issued)))} allocated` : selectedMonth &&
                ` · ${money(selectedMonth.issuedValueCents)} total voucher value · ${savings(selectedMonth.savingsHalfCents)} estimated savings`}
            </p>}
          </div>
          {monthVouchers.length > 0 && <input className="voucher-preview-search" type="search" value={voucherQuery}
            aria-label={store === "all" ? "Search voucher name, code or store" : "Search voucher name or code"}
            placeholder={store === "all" ? "Search voucher, code or store" : "Search voucher or code"}
            onChange={event => {setVoucherQuery(event.target.value); setVisibleRows(pageSize);}}/>}
        </header>
        {!matchingVouchers.length ? <p className="voucher-preview-empty" role="status">
          {search ? "No vouchers match this search." : upcomingOnly ? "No upcoming vouchers in the records." : "No voucher offers match the selected filters."}
        </p> : <>
          <table className="voucher-preview-table" aria-labelledby="voucher-preview-detail-title" role="table">
            <thead role="rowgroup"><tr role="row">
              <th scope="col" role="columnheader">Voucher</th><th scope="col" role="columnheader">Voucher Value</th>
              <th scope="col" role="columnheader">{upcomingOnly ? "Allocated" : "Issued"}</th>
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
                <td role="cell" data-label={upcomingOnly ? "Allocated" : "Issued"}>{count(voucher.issued)}</td>
                {!upcomingOnly && <><td role="cell" data-label="Used">{count(voucher.used)}</td>
                  <td role="cell" data-label="Savings" className="voucher-preview-money">{savings(voucher.savingsHalfCents)}</td></>}
              </tr>)}
            </tbody>
          </table>
          {visibleRows < matchingVouchers.length && <footer className="voucher-preview-panel-foot">
            <span>Showing {count(visibleRows)} of {count(matchingVouchers.length)}</span>
            <button type="button" onClick={() => setVisibleRows(rows => rows + pageSize)}>Show More Vouchers</button>
          </footer>}
        </>}
      </section>
    </>}
  </section>;
}
