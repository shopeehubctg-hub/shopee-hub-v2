"use client";

import { useEffect, useState } from "react";
import type { FakeSellerHistoryCase } from "./fake-seller-history";
import "./fake-seller-report.css";

const statusTone: Record<string, string> = {
  Approved: "approved", "Partially Approved": "partial", Rejected: "rejected", "Under Review": "review",
};

const dateLabel = (value: string) => new Intl.DateTimeFormat("en-MY", {
  day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
}).format(new Date(value + "T00:00:00Z"));

type Report = { kind: "loading" } | { kind: "ready"; cases: FakeSellerHistoryCase[] } | { kind: "error"; message: string };

export function FakeSellerReport({ storeName, storeId, refreshKey }: {
  storeName: string; storeId: string; refreshKey: number;
}) {
  const [report, setReport] = useState<Report>({ kind: "loading" });
  const [retry, setRetry] = useState(0);
  const [status, setStatus] = useState("");
  const [query, setQuery] = useState("");
  const [openCase, setOpenCase] = useState("");

  useEffect(() => {
    if (!storeId) return;
    const abort = new AbortController();
    setReport({ kind: "loading" });
    void (async () => {
      try {
        const params = new URLSearchParams({ storeId });
        const response = await fetch("/api/fake-seller-history?" + params, { cache: "no-store", signal: abort.signal });
        if (response.status === 401 || response.status === 403) {
          if (!abort.signal.aborted) setReport({ kind: "error", message: "You do not have access to this report." });
          return;
        }
        if (response.status === 422) {
          if (!abort.signal.aborted) setReport({ kind: "error", message: "Too many records. Select an individual store." });
          return;
        }
        if (!response.ok) throw Error("Report unavailable");
        const data: { cases: FakeSellerHistoryCase[] } = await response.json();
        if (!Array.isArray(data.cases)) throw Error("Invalid report");
        if (!abort.signal.aborted) setReport({ kind: "ready", cases: data.cases });
      } catch {
        if (!abort.signal.aborted) setReport({ kind: "error", message: "Fake Seller Reports could not load." });
      }
    })();
    return () => abort.abort();
  }, [storeId, refreshKey, retry]);

  if (!storeId) return <p className="card" role="status">Select a store to view Fake Seller Reports.</p>;

  const cases = report.kind === "ready" ? report.cases : [];
  const text = query.trim().toLowerCase();
  const filtered = cases.filter(item => (!status || item.status === status) &&
    `${item.caseId} ${item.brand} ${item.storeName ?? ""}`.toLowerCase().includes(text));
  const totalLinks = filtered.reduce((total, item) => total + item.links.length, 0);
  const pendingLinks = filtered.reduce((total, item) => total + item.links.filter(link => link.pendingDetails).length, 0);
  const statuses = [...new Set(cases.map(item => item.status).filter(value => value !== null))].sort();

  return <div className="fake-seller-module">
    <section className="fake-seller-hero">
      <div><h2>Fake Seller Reports</h2><p>{storeName} · Shopee Malaysia</p></div>
    </section>
    {report.kind === "loading" && <p className="card protection-empty" role="status">Loading reports…</p>}
    {report.kind === "error" && <div className="card protection-empty" role="alert">
      <p>{report.message}</p><button type="button" onClick={() => setRetry(value => value + 1)}>Retry</button>
    </div>}
    {report.kind === "ready" && <>
      <section className="metric-grid protection-metrics" aria-label="Report summary">
        <article className="metric"><span>Cases</span><strong>{filtered.length}</strong></article>
        <article className="metric"><span>Listing records</span><strong>{totalLinks}</strong></article>
        <article className="metric"><span>Listings pending case details</span><strong>{pendingLinks}</strong></article>
      </section>
      <section className="protection-list">
        <div className="protection-list-head">
          <h3>Case history</h3>
          <div className="protection-filters">
            <select aria-label="Case status" value={status} onChange={event => setStatus(event.target.value)}>
              <option value="">All statuses</option>
              {statuses.map(value => <option key={value}>{value}</option>)}
            </select>
            <input type="search" aria-label="Search case, brand or store" value={query} onChange={event => setQuery(event.target.value)}
              placeholder="Search case, brand or store"/>
          </div>
        </div>
        <div className="card table-card" role="region" aria-label="Fake Seller case history" tabIndex={0}><table className="protection-table">
          <thead><tr><th scope="col">Case</th><th scope="col">Brand / Store</th><th scope="col">Case opened</th>
            <th scope="col">Case status</th><th scope="col">Listing records</th></tr></thead>
          {filtered.map((item, index) => {
            const key = JSON.stringify([item.caseId, item.brand]);
            const open = key === openCase;
            return <tbody key={key}>
              <tr>
                <th scope="row">#{item.caseId}</th>
                <td><b>{item.brand}</b><small>{item.storeName ?? "Store unassigned"}</small></td>
                <td>{item.createdOn ? dateLabel(item.createdOn) : "Date unavailable"}</td>
                <td><span className={`case-status ${statusTone[item.status ?? ""] ?? "review"}`}>{item.status ?? "Unavailable"}</span>
                  {item.observedOn && <small>Checked {dateLabel(item.observedOn)}</small>}</td>
                <td><button type="button" className="protection-link-toggle" aria-expanded={open}
                  aria-controls={`fake-seller-listings-${index}`}
                  onClick={() => setOpenCase(open ? "" : key)}>{item.links.length} {item.links.length === 1 ? "listing" : "listings"}</button></td>
              </tr>
              <tr id={`fake-seller-listings-${index}`} hidden={!open}><td colSpan={5}>
                {open && <ul className="protection-link-list" aria-label={`Case ${item.caseId} listing records`}>
                  {item.links.map(link => <li key={link.url}>
                    <a href={link.url} target="_blank" rel="noopener noreferrer">{link.url}</a>
                    <span>{link.reportedOn ? dateLabel(link.reportedOn) : "Report date unavailable"}</span>
                    {link.pendingDetails && <span>Case details pending</span>}
                  </li>)}
                </ul>}
              </td></tr>
            </tbody>;
          })}
          {!filtered.length && <tbody><tr><td colSpan={5} className="protection-empty">
            {cases.length ? "No cases match these filters." : "No reports available for this store."}
          </td></tr></tbody>}
        </table></div>
      </section>
    </>}
  </div>;
}
