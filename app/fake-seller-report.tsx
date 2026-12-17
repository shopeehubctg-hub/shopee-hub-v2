"use client";

import { useEffect, useState } from "react";
import { reportedListingApprovals, reportedSellerCount, reportedShops, type FakeSellerHistoryCase } from "./fake-seller-history";
import "./fake-seller-report.css";

const statusTone: Record<string, string> = {
  Approved: "approved", "Partially Approved": "partial", Rejected: "rejected", "Under Review": "review",
};
const caseStatuses = ["Approved", "Partially Approved", "Rejected", "Under Review"];
const shopPageSize = 8;

const dateLabel = (value: string) => new Intl.DateTimeFormat("en-MY", {
  day: "2-digit", month: "short", year: "numeric", timeZone: "UTC",
}).format(new Date(value + "T00:00:00Z"));

type Report = { kind: "loading" } | { kind: "ready"; cases: FakeSellerHistoryCase[] } | { kind: "error"; message: string };

export function FakeSellerReport({ storeName, storeId, refreshKey }: {
  storeName: string; storeId: string; refreshKey: number;
}) {
  const [report, setReport] = useState<Report>({ kind: "loading" });
  const [retry, setRetry] = useState(0);
  const [status, setStatus] = useState("");
  const [range, setRange] = useState("all");
  const [query, setQuery] = useState("");
  const [openCase, setOpenCase] = useState("");
  const [visibleShops, setVisibleShops] = useState(shopPageSize);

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
  const latestDate = cases.reduce((latest, item) => item.createdOn && item.createdOn > latest ? item.createdOn : latest, "");
  const rangeStart = range === "7" && latestDate ? new Date(latestDate + "T00:00:00Z").getTime() - 6 * 86400000 : null;
  const text = query.trim().toLowerCase();
  const filtered = cases.filter(item => (!status || item.status === status) &&
    (range === "all" || (rangeStart !== null && item.createdOn !== null && Date.parse(item.createdOn) >= rangeStart)) &&
    `${item.caseId} ${item.brand} ${item.storeName ?? ""}`.toLowerCase().includes(text));
  const links = filtered.flatMap(item => item.links);
  const outcomeCounts = caseStatuses.map(label => ({ label, count: filtered.filter(item => item.status === label).length }));
  const successfulCases = outcomeCounts[0].count + outcomeCounts[1].count;
  const successRate = filtered.length && outcomeCounts.reduce((sum, item) => sum + item.count, 0) === filtered.length
    ? `${Math.round(successfulCases / filtered.length * 100)}%` : "—";

  return <div className="fake-seller-module">
    <section className="fake-seller-hero">
      <div><p className="kicker">BRAND PROTECTION</p><h2>Fake Seller Reporting</h2><p>{storeName} · Shopee Malaysia</p></div>
    </section>
    {report.kind === "loading" && <p className="card protection-empty" role="status">Loading reports…</p>}
    {report.kind === "error" && <div className="card protection-empty" role="alert">
      <p>{report.message}</p><button type="button" onClick={() => setRetry(value => value + 1)}>Retry</button>
    </div>}
    {report.kind === "ready" && <>
      <div className="report-context">
        <span className="live-dot"/>Source: Shopee Brand IP Portal · Case and listing records
        {latestDate && <b>· Latest case {dateLabel(latestDate)}</b>}
      </div>
      <section className="metric-grid protection-metrics" aria-label="Report summary">
        <article className="metric"><span>Cases submitted</span><strong>{filtered.length}</strong><em>Selected period</em></article>
        <article className="metric"><span>Fake sellers reported</span><strong>{reportedSellerCount(links) ?? "—"}</strong>
          <em>Unique Shopee shops</em></article>
        <article className="metric"><span>Reported Listings</span><strong>{links.length}</strong><em>Selected period</em></article>
        <article className="metric protection-success"><span>Successful cases</span><strong>{successfulCases}</strong>
          <em>Approved or partially approved</em></article>
        <article className="metric"><span>Success rate</span><strong>{successRate}</strong><em>Case outcomes</em></article>
      </section>
      <section className="protection-breakdown card">
        <div><p className="kicker">CASE OUTCOME</p><h3>Enforcement result</h3></div>
        {outcomeCounts.map(({ label, count }) => <div className="outcome" key={label}>
          <span className={`case-status ${statusTone[label]}`}>{label}</span>
          <b>{count}</b><small>{count === 1 ? "case" : "cases"}</small>
          <i aria-hidden="true"><span style={{ width: filtered.length ? `${count / filtered.length * 100}%` : "0%" }}/></i>
        </div>)}
      </section>
      <section className="protection-list">
        <div className="protection-list-head">
          <div><p className="kicker">REPORT LOG</p><h3>Cases reported for this project</h3></div>
          <div className="protection-filters">
            <select aria-label="Reporting period" value={range} onChange={event => setRange(event.target.value)}>
              <option value="all">All available dates</option><option value="7">Latest 7 days</option>
            </select>
            <select aria-label="Case status" value={status} onChange={event => setStatus(event.target.value)}>
              <option value="">All</option>
              {caseStatuses.map(value => <option key={value}>{value}</option>)}
            </select>
            <input type="search" aria-label="Search case, brand or store" value={query} onChange={event => setQuery(event.target.value)}
              placeholder="Search case or brand"/>
          </div>
        </div>
        <div className="card table-card" role="region" aria-label="Fake Seller case history" tabIndex={0}><table className="protection-table">
          <thead><tr><th scope="col">Case ID</th><th scope="col">Brand / Project</th><th scope="col">Submitted</th>
            <th scope="col">Fake sellers</th><th scope="col">Listings</th><th scope="col">Result</th>
            <th scope="col">Approved listings</th><th scope="col">Trademark Registration No.</th></tr></thead>
          {filtered.map((item, index) => {
            const key = JSON.stringify([item.caseId, item.brand]);
            const open = key === openCase;
            const {approved, unknown} = reportedListingApprovals(item.links);
            const shops = open ? reportedShops(item.links) : [];
            return <tbody key={key}>
              <tr>
                <td><b>#{item.caseId}</b></td>
                <td><b>{item.brand}</b><small>{item.storeName ?? "Store unassigned"}</small></td>
                <td>{item.createdOn ? dateLabel(item.createdOn) : "Date unavailable"}</td>
                <td>{reportedSellerCount(item.links) ?? "—"}</td>
                <td><button type="button" className="protection-link-toggle" aria-expanded={open}
                  aria-controls={`fake-seller-listings-${index}`}
                  aria-label={`${open ? "Hide" : "View"} ${item.links.length} listing records for case ${item.caseId}`}
                  onClick={() => {setOpenCase(open ? "" : key); setVisibleShops(shopPageSize);}}>{item.links.length}</button></td>
                <td><span className={`case-status ${statusTone[item.status ?? ""] ?? "review"}`}>{item.status ?? "Unavailable"}</span>
                  {item.observedOn && <small>Checked {dateLabel(item.observedOn)}</small>}</td>
                <td>
                  {unknown === item.links.length ? "—" : unknown ? `${approved} confirmed` : `${approved} / ${item.links.length}`}
                  {unknown > 0 && <small className="protection-listing-unknown">{unknown} awaiting status</small>}
                </td>
                <td>{item.registrationNumbers.length ? item.registrationNumbers.map(number => <div key={number}>{number}</div>) : "—"}</td>
              </tr>
              <tr id={`fake-seller-listings-${index}`} hidden={!open}><td colSpan={8}>
                {open && <div className="protection-listing-panel">
                  <header className="protection-listing-head">
                    <h4>Listing summary</h4>
                    <span>{shops.filter(group=>group.shop).length} shops · {item.links.length} listings · {approved} approved</span>
                  </header>
                  <ul className="protection-link-list" aria-label={`Case ${item.caseId} shops`}>
                    {shops.slice(0,visibleShops).map(({key,shop,count,results}) => <li key={key}>
                      <div className="protection-shop-label"><strong>{shop?.id ?? "Shop ID unavailable"}</strong>
                        <small>{count} {count === 1 ? "listing" : "listings"}</small></div>
                      <div className="protection-shop-results">{[...results].map(([review,number]) =>
                        <span key={review} className={`case-status ${statusTone[review] ?? "review"}`}>{number} {review.toLowerCase()}</span>)}</div>
                      {shop && <a href={shop.href} target="_blank" rel="noopener noreferrer"
                        aria-label={`Open Shopee shop ${shop.id} in a new tab`}>Open shop <span aria-hidden="true">↗</span></a>}
                    </li>)}
                  </ul>
                  {shops.length > visibleShops && <footer className="protection-listing-foot">
                    <span>Showing {visibleShops} of {shops.length}</span>
                    <button type="button" onClick={() => setVisibleShops(n=>n+shopPageSize)}>Show more shops</button>
                  </footer>}
                </div>}
              </td></tr>
            </tbody>;
          })}
          {!filtered.length && <tbody><tr><td colSpan={8} className="protection-empty">
            {cases.length ? "No cases match these filters." : "No reports available for this store."}
          </td></tr></tbody>}
        </table></div>
        <p className="report-note">Trademark Registration No. lists Malaysian registrations for the matched brand.</p>
      </section>
    </>}
  </div>;
}
