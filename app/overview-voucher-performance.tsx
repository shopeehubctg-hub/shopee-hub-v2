"use client";

import {useEffect, useState, type CSSProperties} from "react";
import type {VoucherOverview} from "./voucher-performance-data";
import {dateForVoucherMonth, formatVoucherCount, formatVoucherMonth, formatVoucherSavings} from "./voucher-performance-format";
import "./overview-voucher-performance.css";

type SnapshotResult =
  | {status: "ready"; report: VoucherOverview}
  | {status: "unavailable" | "denied" | "error"};

type Metric = "savingsHalfCents" | "used";
type Month = VoucherOverview["months"][number];
const metrics = [
  {id: "savingsHalfCents", label: "Estimated Savings", format: formatVoucherSavings},
  {id: "used", label: "Vouchers Used", format: formatVoucherCount},
] as const;
const monthTick = new Intl.DateTimeFormat("en-US", {month: "short", timeZone: "UTC"});
const axisNumber = new Intl.NumberFormat("en-MY", {notation: "compact", maximumFractionDigits: 1});

function VoucherMonthlyChart({months, selected, metric, onSelect}: {
  months: Month[]; selected: string; metric: Metric; onSelect: (month: string) => void;
}) {
  const money = metric === "savingsHalfCents";
  const definition = money ? metrics[0] : metrics[1];
  const unitsPerValue = money ? 200 : 1;
  const divisions = money ? 4 : 3;
  const largest = Math.max(0, ...months.map(month => month[metric] ?? 0)) / unitsPerValue;
  const roughStep = Math.max(1, largest / divisions);
  const magnitude = 10 ** Math.floor(Math.log10(roughStep));
  const step = ([1, 2, 2.5, 5, 10].find(increment => increment * magnitude >= roughStep) ?? 10) * magnitude;
  const maximum = step * divisions;
  const ticks = Array.from({length: divisions + 1}, (_, index) => index / divisions);
  const year = months[0].month.slice(0, 4);
  const singleYear = year === months[months.length - 1].month.slice(0, 4);

  return <div className="overview-voucher-chart" id="overview-voucher-monthly-chart">
    <div className="overview-voucher-chart-heading">
      <h3 id="overview-voucher-chart-title">{definition.label} by Month</h3>
      {singleYear && <span>{year}</span>}
    </div>
    <div className="overview-voucher-chart-body" data-savings={money} role="group" aria-labelledby="overview-voucher-chart-title">
      <div className="overview-voucher-axis" aria-hidden="true">
        {ticks.map(tick => <span key={tick} style={{bottom: `${tick * 100}%`}}>{money && "RM "}{axisNumber.format(tick * maximum)}</span>)}
      </div>
      <div className="overview-voucher-chart-scroll">
        <div className="overview-voucher-months" style={{"--voucher-months": months.length} as CSSProperties}>
          <div className="overview-voucher-gridlines" aria-hidden="true">
            {ticks.map(tick => <i key={tick} style={{bottom: `${tick * 100}%`}}/>)}
          </div>
          {months.map(row => {
            const value = row[metric];
            const label = `${formatVoucherMonth(row.month)} · ${definition.label} ${value === null ? "unavailable" : definition.format(value)}`;
            return <button key={row.month} type="button" className="overview-voucher-month" aria-pressed={row.month === selected}
              aria-label={row.partial ? `${label} · Partial data` : label} title={label} onClick={() => onSelect(row.month)}>
              <span className="overview-voucher-month-plot" aria-hidden="true">
                <i data-value={value === null ? "missing" : value === 0 ? "zero" : "positive"}
                  style={{height: `${(value ?? 0) / unitsPerValue / maximum * 100}%`}}/>
              </span>
              <span className="overview-voucher-month-label" aria-hidden="true">
                {monthTick.format(dateForVoucherMonth(row.month))}{!singleYear && ` ’${row.month.slice(2, 4)}`}
              </span>
            </button>;
          })}
        </div>
      </div>
    </div>
  </div>;
}

export function OverviewVoucherPerformance({storeId, refreshKey}: {storeId: string; refreshKey: number}) {
  const [retry, setRetry] = useState(0);
  const [metric, setMetric] = useState<Metric>("savingsHalfCents");
  const [selection, setSelection] = useState<{storeId: string; month: string}>();
  const [result, setResult] = useState<{key: string; value: SnapshotResult}>();
  const key = JSON.stringify([storeId, refreshKey, retry]);

  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({store: storeId, view: "summary"});
    async function load() {
      try {
        const response = await fetch(`/api/voucher-performance?${query}`, {signal: controller.signal, cache: "no-store"});
        if (controller.signal.aborted) return;
        if (response.status === 401 || response.status === 403) {
          const failure = await response.json();
          if (!controller.signal.aborted) setResult({key, value: {status:
            response.status === 401 || failure.code === "voucher_access_denied" ? "denied" : "unavailable"}});
          return;
        }
        if (!response.ok) throw new Error("Voucher performance unavailable");
        const report: VoucherOverview = await response.json();
        if (!controller.signal.aborted) setResult({key, value: {status: "ready", report}});
      } catch {
        if (!controller.signal.aborted) setResult({key, value: {status: "error"}});
      }
    }
    void load();
    return () => controller.abort();
  }, [key, storeId]);

  const current = result?.key === key ? result.value : undefined;
  if (current?.status === "denied") return null;
  const report = current?.status === "ready" ? current.report : null;
  const months = report?.months ?? [];
  const selected = months.find(month => selection?.storeId === storeId && month.month === selection.month) ?? report?.summary;
  const reportQuery = new URLSearchParams({section: "voucher_performance", voucherStore: storeId});
  if (selected) reportQuery.set("voucherMonth", selected.month);

  return <section className="card overview-voucher-performance" aria-labelledby="overview-voucher-title" aria-busy={!current}>
    <div className="overview-voucher-layout">
      <div className="overview-voucher-heading">
        <h2 id="overview-voucher-title">Voucher Performance</h2>
        <p>{selected ? `Shopee Malaysia · Issued in ${formatVoucherMonth(selected.month)}` : "Shopee Malaysia"}</p>
      </div>
      {selected ? <div className="overview-voucher-metrics" role="group" aria-label="Voucher chart metric">
        {metrics.map(({id, label, format}) => <button type="button" key={id} aria-pressed={metric === id}
          aria-controls="overview-voucher-monthly-chart" onClick={() => setMetric(id)}>
          <span>{label}</span><strong>{format(selected[id])}</strong>
          {metric === id && <i aria-hidden="true">✓</i>}
        </button>)}
      </div> : <div className="overview-voucher-status">
        {!current ? <p role="status">Loading voucher performance…</p>
          : current.status === "error" ? <><p role="alert">Could not load voucher performance.</p>
            <button type="button" onClick={() => setRetry(count => count + 1)}>Retry</button></>
          : <p role="status">No voucher data available for this selection.</p>}
      </div>}
    </div>
    {selected && months.length > 0 && <VoucherMonthlyChart months={months} selected={selected.month} metric={metric}
      onSelect={month => setSelection({storeId, month})}/>}
    {current?.status === "ready" && <footer className="overview-voucher-footer">
      <a className="overview-voucher-link" href={`?${reportQuery}`}>View Voucher Performance <span aria-hidden="true">›</span></a>
    </footer>}
  </section>;
}
