"use client";

import {useEffect, useState} from "react";
import type {VoucherOverviewSummary} from "./voucher-performance-data";
import {formatVoucherCount, formatVoucherMonth, formatVoucherSavings} from "./voucher-performance-format";
import "./overview-voucher-performance.css";

type SnapshotResult =
  | {status: "ready"; summary: VoucherOverviewSummary | null}
  | {status: "unavailable" | "error"};

export function OverviewVoucherPerformance({storeId, refreshKey}: {storeId: string; refreshKey: number}) {
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<{key: string; value: SnapshotResult}>();
  const key = JSON.stringify([storeId, refreshKey, retry]);

  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({store: storeId, view: "summary"});
    async function load() {
      try {
        const response = await fetch(`/api/voucher-performance?${query}`, {signal: controller.signal, cache: "no-store"});
        if (controller.signal.aborted) return;
        if (response.status === 403) {
          setResult({key, value: {status: "unavailable"}});
          return;
        }
        if (!response.ok) throw new Error("Voucher performance unavailable");
        const data: {summary: VoucherOverviewSummary | null} = await response.json();
        if (!controller.signal.aborted) setResult({key, value: {status: "ready", summary: data.summary}});
      } catch {
        if (!controller.signal.aborted) setResult({key, value: {status: "error"}});
      }
    }
    void load();
    return () => controller.abort();
  }, [key, storeId]);

  const current = result?.key === key ? result.value : undefined;
  const summary = current?.status === "ready" ? current.summary : null;
  const reportQuery = new URLSearchParams({section: "voucher_performance", voucherStore: storeId});
  if (summary) reportQuery.set("voucherMonth", summary.month);

  return <section className="card overview-voucher-performance" aria-labelledby="overview-voucher-title" aria-busy={!current}>
    <div className="overview-voucher-layout">
      <div className="overview-voucher-heading">
        <h2 id="overview-voucher-title">Voucher Performance</h2>
        <p>{summary ? `Shopee Malaysia · Issued in ${formatVoucherMonth(summary.month)}` : "Shopee Malaysia"}</p>
      </div>
      {summary ? <dl className="overview-voucher-metrics">
        <div><dt>Estimated Savings</dt><dd>{formatVoucherSavings(summary.savingsHalfCents)}</dd></div>
        <div><dt>Vouchers Used</dt><dd>{formatVoucherCount(summary.used)}</dd></div>
      </dl> : <div className="overview-voucher-status">
        {!current ? <p role="status">Loading voucher performance…</p>
          : current.status === "error" ? <><p role="alert">Could not load voucher performance.</p>
            <button type="button" onClick={() => setRetry(count => count + 1)}>Retry</button></>
          : <p role="status">No voucher data available for this selection.</p>}
      </div>}
      {current?.status === "ready" && <a className="overview-voucher-link" href={`?${reportQuery}`}>
        View Voucher Performance <span aria-hidden="true">›</span>
      </a>}
      {summary?.partial && <p className="overview-voucher-coverage">Some usage or savings data is incomplete.</p>}
    </div>
  </section>;
}
