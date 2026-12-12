"use client";

import {useEffect, useState} from "react";
import type {OverviewStoreHealthData} from "./overview-store-health-model";
import {HEALTH_METRICS, healthMetricText, type HealthMetricKey} from "./store-health-model";
import "./overview-store-health.css";

const statusLabels = {attention: "Needs attention", incomplete: "Incomplete", no_flags: "No flags"} as const;
const dateLabel = (date: string) => new Date(date + "T00:00:00Z")
  .toLocaleDateString("en-GB", {day: "numeric", month: "short", year: "numeric", timeZone: "UTC"});

function FlagValue({flag}: {flag: {key: HealthMetricKey; value: number | null}}) {
  const label = HEALTH_METRICS.find(metric => metric.key === flag.key)?.label;
  return <span className="overview-health-flag">
    <span>{label}</span> <b>{flag.value === null ? "Unavailable" : healthMetricText(flag.value, flag.key)}</b>
  </span>;
}

export function OverviewStoreHealth({storeId, refreshKey, onOpen}: {
  storeId: string;
  refreshKey: number;
  onOpen: () => void;
}) {
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<{key: string; data?: OverviewStoreHealthData; error?: boolean; denied?: boolean}>();
  const key = JSON.stringify([storeId, refreshKey, retry]);
  const current = result?.key === key ? result : undefined;

  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({storeId, view: "overview"});
    async function load() {
      try {
        const response = await fetch("/api/store-health?" + query, {signal: controller.signal, cache: "no-store"});
        if (response.status === 403 || response.status === 401) {
          if (!controller.signal.aborted) setResult({key, denied: true});
          return;
        }
        if (!response.ok) throw Error("Could not load health summary");
        const data: OverviewStoreHealthData = await response.json();
        if (data.selectedStoreId !== storeId) throw Error("Store selection changed");
        if (!controller.signal.aborted) setResult({key, data});
      } catch {
        if (!controller.signal.aborted) setResult({key, error: true});
      }
    }
    void load();
    return () => controller.abort();
  }, [key, storeId]);

  if (current?.denied || current?.data?.eligibleStores === 0) return null;
  const data = current?.data;
  const selected = data?.selectedStore;
  const counts = data ? [
    {key: "attention", label: "Needs attention", count: data.counts.attention},
    {key: "incomplete", label: "Incomplete / missing", count: data.counts.incomplete + data.counts.missing},
    {key: "no_flags", label: "No flags", count: data.counts.noFlags},
  ] : [];
  return <section className="overview-health card" aria-labelledby="overview-health-title" aria-busy={!current}>
    <header className="overview-health-head">
      <div>
        <h3 id="overview-health-title">Store Health</h3>
        {data?.latestCheckDate && <span className={data.olderThanWeek ? "overview-health-date is-old" : "overview-health-date"}>
          Checked {dateLabel(data.latestCheckDate)}
        </span>}
      </div>
      <button className="overview-health-link" type="button" onClick={onOpen}>View Store Health</button>
    </header>
    {!current ? <p className="overview-health-note" role="status">Loading store health…</p>
      : current.error ? <p className="overview-health-note" role="alert">Couldn't load store health. <button type="button" className="overview-health-link" onClick={() => setRetry(value => value + 1)}>Retry</button></p>
      : !data?.reportedStores ? <p className="overview-health-note" role="status">No check available for {storeId === "all" ? "your Shopee stores" : "this store"}.</p>
      : selected ? <div className="overview-health-single">
        <div className="overview-health-single-status">
          <b className={"overview-health-status " + selected.state}>{statusLabels[selected.state]}</b>
          <span>{selected.metricsAvailable}/{HEALTH_METRICS.length} metrics available</span>
        </div>
        {selected.flags.length > 0 && <ul className="overview-health-single-flags" aria-label="Flagged health metrics">
          {selected.flags.map(flag => <li key={flag.key}><FlagValue flag={flag}/></li>)}
          {selected.flagCount > selected.flags.length && <li className="overview-health-note">+{selected.flagCount - selected.flags.length} more</li>}
        </ul>}
      </div> : <>
        <div className="overview-health-overall">
          <div className="overview-health-bar" aria-hidden="true">
            {counts.map(state => <span key={state.key} className={state.key} style={{flexGrow: state.count}}/>)}
          </div>
          <dl className="overview-health-counts">
            {counts.map(state => <div key={state.key} className={state.key}><dt>{state.label}</dt><dd>{state.count}</dd></div>)}
          </dl>
          <p className="overview-health-note">{data.reportedStores}/{data.eligibleStores} stores checked · {data.metricsAvailable}/{data.expectedMetrics} metrics available</p>
        </div>
        {data.flaggedStores.length > 0 && <ul className="overview-health-alerts" aria-label="Stores needing attention">
          {data.flaggedStores.map(store => <li key={store.id}>
            <b className="overview-health-store">{store.name}</b>
            <FlagValue flag={store.flags[0]}/>
            {store.flagCount > 1 && <small>+{store.flagCount - 1}</small>}
          </li>)}
        </ul>}
      </>}
  </section>;
}
