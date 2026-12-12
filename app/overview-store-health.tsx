"use client";

import {useEffect, useState} from "react";
import type {OverviewStoreCheck, OverviewStoreHealthDetail} from "./overview-store-health-model";
import {HEALTH_METRICS, healthMetricText, type HealthMetricKey} from "./store-health-model";
import "./overview-store-health.css";

const initialStoreCount = 5;
const statuses = {attention:"Needs attention", incomplete:"Incomplete", no_flags:"No flags", missing:"No check"} as const;
const dateLabel = (date: string) => new Date(date + "T00:00:00Z")
  .toLocaleDateString("en-GB", {day: "numeric", month: "short", year: "numeric", timeZone: "UTC"});
const countMetrics = (row: OverviewStoreCheck) =>
  HEALTH_METRICS.filter(metric => row.check && row.check.metrics[metric.key] !== null).length;

function Status({row}: {row: OverviewStoreCheck}) {
  const state = row.check?.state ?? "missing";
  return <span className={"overview-health-status " + state}>{statuses[state]}</span>;
}

function MetricValue({row, metric}: {row: OverviewStoreCheck; metric: HealthMetricKey}) {
  const value = row.check?.metrics[metric] ?? null;
  const flagged = row.check?.flags.includes(metric);
  return <span className={flagged ? "overview-health-metric flagged" : "overview-health-metric"}
    data-missing={value===null || undefined}>
    <span>{value===null ? "No data" : healthMetricText(value, metric)}</span>
    {flagged && <small>Flagged</small>}
  </span>;
}

function StoreMetrics({row}: {row: OverviewStoreCheck}) {
  return <dl className="overview-health-metrics">
    {HEALTH_METRICS.map(metric => <div key={metric.key}>
      <dt>{metric.label}</dt><dd><MetricValue row={row} metric={metric.key}/></dd>
    </div>)}
  </dl>;
}

export type OverviewHealthHighlight = {storeId: string; revision: number; text: string; attention: boolean};

export function OverviewStoreHealth({storeId, refreshKey, onHighlight}: {
  storeId: string; refreshKey: number; onHighlight?: (highlight: OverviewHealthHighlight) => void
}) {
  const [retry, setRetry] = useState(0);
  const [showAll, setShowAll] = useState(false);
  const [result, setResult] = useState<{key: string; data?: OverviewStoreHealthDetail; error?: boolean; denied?: boolean}>();
  const key = JSON.stringify([storeId, refreshKey, retry]);
  const current = result?.key === key ? result : undefined;

  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({storeId, view: "overview", details: "1"});
    async function load() {
      try {
        const response = await fetch("/api/store-health?" + query, {signal: controller.signal, cache: "no-store"});
        if (response.status === 403 || response.status === 401) {
          if (!controller.signal.aborted) setResult({key, denied: true});
          return;
        }
        if (!response.ok) throw Error("Could not load store health");
        const data: OverviewStoreHealthDetail = await response.json();
        if (data.selectedStoreId !== storeId) throw Error("Store selection changed");
        if (!controller.signal.aborted) setResult({key, data});
      } catch {
        if (!controller.signal.aborted) setResult({key, error: true});
      }
    }
    void load();
    return () => controller.abort();
  }, [key, storeId]);

  const data = current?.data;
  useEffect(() => {
    if (!current || current.denied) return;
    const attention = data?.counts.attention ?? 0;
    const gaps = data ? data.counts.incomplete + data.counts.missing : 0;
    const text = current.error ? "Unavailable" : !data?.reportedStores ? "No checks" : storeId === "all"
      ? (attention ? `${attention} need attention` : gaps ? `${gaps} incomplete or missing` : "No flags")
      : (attention ? "Needs attention" : gaps ? "Incomplete" : "No flags");
    onHighlight?.({storeId, revision: refreshKey, text, attention: attention > 0});
  }, [current, data, onHighlight, refreshKey, storeId]);

  if (current?.denied) return null;
  const rows = data?.storeChecks ?? [];
  const selected = storeId === "all" ? undefined : rows[0];
  const visibleRows = showAll ? rows : rows.slice(0, initialStoreCount);
  return <section id="store-health" tabIndex={-1} className="overview-health card" aria-labelledby="overview-health-title" aria-busy={!current}>
    <header className="overview-health-head">
      <h3 id="overview-health-title">Store Health</h3>
      {data?.latestCheckDate && <time dateTime={data.latestCheckDate} className={data.olderThanWeek ? "overview-health-date is-old" : "overview-health-date"}>
        Checked {dateLabel(data.latestCheckDate)}
      </time>}
    </header>
    {!current ? <p className="overview-health-note" role="status">Loading store health…</p>
      : current.error ? <p className="overview-health-note" role="alert">Couldn't load store health. <button type="button" className="overview-health-link" onClick={() => setRetry(value => value + 1)}>Retry</button></p>
      : !data || !rows.length ? <p className="overview-health-note" role="status">No authorized Shopee stores in this selection.</p>
      : selected ? <>
        <div className="overview-health-context"><Status row={selected}/><span>{countMetrics(selected)}/{HEALTH_METRICS.length} metrics available</span></div>
        <StoreMetrics row={selected}/>
      </> : <>
        <dl className="overview-health-totals" aria-label="Health check coverage">
          <div><dt>Stores checked</dt><dd>{data.reportedStores}<small> / {data.eligibleStores}</small></dd></div>
          <div className={data.counts.attention ? "needs-attention" : undefined}><dt>Need attention</dt><dd>{data.counts.attention}</dd></div>
          <div><dt>Incomplete or missing</dt><dd>{data.counts.incomplete + data.counts.missing}</dd></div>
        </dl>
        <div id="overview-health-stores" className="overview-health-stores">{visibleRows.map(row => <details key={row.storeId}>
          <summary>
            <span className="overview-health-store">
              <b>{row.storeName}</b>
              {row.check?.flags.length ? <small>
                {HEALTH_METRICS.find(metric => metric.key === row.check?.flags[0])?.label} {healthMetricText(row.check.metrics[row.check.flags[0]], row.check.flags[0])}
                {row.check.flags.length > 1 && " · +" + (row.check.flags.length - 1)}
              </small> : null}
            </span>
            <Status row={row}/>
          </summary>
          <StoreMetrics row={row}/>
        </details>)}</div>
        {rows.length > initialStoreCount && <button className="overview-health-expand" type="button" aria-expanded={showAll} aria-controls="overview-health-stores"
          onClick={() => setShowAll(previous => !previous)}>{showAll ? "Show fewer stores" : "Show all " + rows.length + " stores"}</button>}
      </>}
  </section>;
}
