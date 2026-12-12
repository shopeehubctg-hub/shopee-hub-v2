"use client";

import {useEffect, useState} from "react";
import type {OverviewStoreCheck, OverviewStoreHealthDetail} from "./overview-store-health-model";
import {HEALTH_METRICS, healthMetricText, type HealthMetricKey} from "./store-health-model";
import "./overview-store-health.css";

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
    aria-label={flagged ? "Flagged: " + (value === null ? "Not available" : healthMetricText(value, metric)) : undefined}>
    {healthMetricText(value, metric)}{flagged && <small>Flagged</small>}
  </span>;
}

function StoreMetrics({row}: {row: OverviewStoreCheck}) {
  return <dl className="overview-health-metrics">
    {HEALTH_METRICS.map(metric => <div key={metric.key}>
      <dt>{metric.label}</dt><dd><MetricValue row={row} metric={metric.key}/></dd>
    </div>)}
  </dl>;
}

export function OverviewStoreHealth({storeId, refreshKey}: {storeId: string; refreshKey: number}) {
  const [retry, setRetry] = useState(0);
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

  useEffect(() => {
    const legacyLink = new URLSearchParams(window.location.search).get("section") === "health";
    if (legacyLink || window.location.hash === "#store-health") document.getElementById("store-health")?.scrollIntoView();
  }, []);

  if (current?.denied) return null;
  const data = current?.data;
  const rows = data?.storeChecks ?? [];
  const selected = storeId === "all" ? undefined : rows[0];
  return <section id="store-health" className="overview-health card" aria-labelledby="overview-health-title" aria-busy={!current}>
    <header className="overview-health-head">
      <h3 id="overview-health-title">Store Health</h3>
      {data?.latestCheckDate && <span className={data.olderThanWeek ? "overview-health-date is-old" : "overview-health-date"}>
        Checked {dateLabel(data.latestCheckDate)}
      </span>}
    </header>
    {!current ? <p className="overview-health-note" role="status">Loading store health…</p>
      : current.error ? <p className="overview-health-note" role="alert">Couldn't load store health. <button type="button" className="overview-health-link" onClick={() => setRetry(value => value + 1)}>Retry</button></p>
      : !data || !rows.length ? <p className="overview-health-note" role="status">No authorized Shopee stores in this selection.</p>
      : selected ? <>
        <div className="overview-health-context"><Status row={selected}/><span>{countMetrics(selected)}/{HEALTH_METRICS.length} metrics available</span></div>
        <StoreMetrics row={selected}/>
      </> : <>
        <p className="overview-health-context">
          <span>{data.reportedStores}/{data.eligibleStores} stores checked</span>
          <b className="overview-health-attention">{data.counts.attention} need attention</b>
          {data.counts.incomplete + data.counts.missing > 0 && <span>{data.counts.incomplete + data.counts.missing} incomplete or missing</span>}
        </p>
        <div className="overview-health-table-wrap" tabIndex={0} role="region" aria-label="Store Health metrics table">
          <table className="overview-health-table">
            <thead><tr><th scope="col">Store</th><th scope="col">Status</th>{HEALTH_METRICS.map(metric=><th key={metric.key} scope="col">{metric.label}</th>)}</tr></thead>
            <tbody>{rows.map(row => <tr key={row.storeId}>
              <th scope="row">{row.storeName}</th><td><Status row={row}/></td>
              {HEALTH_METRICS.map(metric=><td key={metric.key}><MetricValue row={row} metric={metric.key}/></td>)}
            </tr>)}</tbody>
          </table>
        </div>
        <div className="overview-health-phone">{rows.map(row => <details key={row.storeId}>
          <summary><b>{row.storeName}</b><Status row={row}/></summary>
          <StoreMetrics row={row}/>
        </details>)}</div>
      </>}
  </section>;
}
