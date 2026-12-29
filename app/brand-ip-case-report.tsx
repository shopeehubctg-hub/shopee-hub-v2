"use client";

import { useEffect, useState } from "react";
import { brandIpStatuses } from "./brand-ip-case-import";
import { BrandIpCaseImport } from "./brand-ip-case-import-panel";
import "./fake-seller-report.css";

type CaseRow = {
  caseId: string; storeName: string; brand: string; project: string; registrationNo: string;
  createdOn: string; updatedOn: string; status: typeof brandIpStatuses[number];
  sellerCount: number; listingCount: number; approvedListings: number;
};
const tone: Record<CaseRow["status"], string> = {
  Approved: "approved", "Partially Approved": "partial", Rejected: "rejected", "Under Review": "review", Withdrawn: "review",
};
const dateFormat = new Intl.DateTimeFormat("en-MY", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
const format = (date: string) => dateFormat.format(new Date(date + "T00:00:00Z"));

export function BrandIpCaseReport({ storeId, storeName, refreshKey }: { storeId: string; storeName: string; refreshKey: number }) {
  const [report, setReport] = useState<{ cases: CaseRow[]; canImportCaseStatus: boolean }>();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);
  const [from, setFrom] = useState("");
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");

  useEffect(() => {
    if (!storeId) return;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    void (async () => {
      try {
        const res = await fetch("/api/brand-ip-case-import?" + new URLSearchParams({ storeId }),
          { cache: "no-store", signal: controller.signal });
        if (!res.ok) {
          if (!controller.signal.aborted && (res.status === 401 || res.status === 403)) setReport(undefined);
          throw Error(res.status === 401 || res.status === 403 ? "You do not have access to this report." : "Case statuses could not load.");
        }
        const data = await res.json();
        if (!Array.isArray(data.cases)) throw Error("Case statuses could not load.");
        if (!controller.signal.aborted) setReport(data);
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Case statuses could not load.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [storeId, refreshKey, retry]);

  if (!storeId) return <p className="card" role="status">Select a store to view case statuses.</p>;

  const cases = report?.cases ?? [];
  const query = search.trim().toLowerCase();
  const filtered = cases.filter(item => (!from || item.createdOn >= from) && (!status || item.status === status)
    && `${item.caseId} ${item.project} ${item.brand} ${item.storeName}`.toLowerCase().includes(query));
  const listingCount = filtered.reduce((sum, item) => sum + item.listingCount, 0);
  const approvedListings = filtered.reduce((sum, item) => sum + item.approvedListings, 0);
  const approvedCases = filtered.filter(item => item.status === "Approved" || item.status === "Partially Approved").length;

  return <section className="fake-seller-module">
    <section className="fake-seller-hero dashboard-brand-banner">
      <div><p className="kicker">BRAND PROTECTION</p><h2>Fake Seller Reporting</h2><p>{storeName} · Shopee Malaysia</p></div>
    </section>
    {report?.canImportCaseStatus && <BrandIpCaseImport onSaved={() => setRetry(value => value + 1)}/>}
    {loading && <p className="card protection-empty" role="status">Loading case statuses…</p>}
    {error && <div className="card protection-empty" role="alert"><p>{error}</p>
      <button type="button" onClick={() => setRetry(value => value + 1)}>Retry</button></div>}
    {report && !error && <>
      <div className="report-context"><span className="live-dot"/>Source: Shopee Brand IP Portal
        {cases[0] && <b> · Latest case {format(cases[0].createdOn)}</b>}</div>
      <section className="metric-grid protection-metrics" aria-label="Report summary">
        <article className="metric"><span>Cases submitted</span><strong>{filtered.length}</strong><em>Selected period</em></article>
        <article className="metric"><span>Reported listings</span><strong>{listingCount}</strong><em>Selected period</em></article>
        <article className="metric protection-success"><span>Approved listings</span><strong>{approvedListings}</strong><em>Confirmed by Shopee</em></article>
        <article className="metric"><span>Successful cases</span><strong>{approvedCases}</strong><em>Approved or partially approved</em></article>
      </section>
      <section className="protection-list">
        <div className="protection-list-head">
          <h3>Reported Cases</h3>
          <div className="protection-filters">
            <label>From date <input type="date" aria-label="Cases created on or after" value={from} onChange={e => setFrom(e.target.value)}/></label>
            <select aria-label="Case status" value={status} onChange={e => setStatus(e.target.value)}>
              <option value="">All statuses</option>{brandIpStatuses.map(value => <option key={value}>{value}</option>)}
            </select>
            <input type="search" aria-label="Search cases" placeholder="Search case or brand" value={search} onChange={e => setSearch(e.target.value)}/>
          </div>
        </div>
        <div className="card table-card" role="region" aria-label="Fake Seller Case History" tabIndex={0}>
          <table className="protection-table">
            <thead className="protection-main-head"><tr><th>Case ID</th><th>Brand / Project</th><th>Submitted</th><th>Fake Sellers</th><th>Listings</th>
              <th>Result</th><th>Approved Listings</th></tr></thead>
            <tbody>{filtered.map(item => <tr key={item.caseId} className="protection-case-row">
              <td><b>#{item.caseId}</b></td><td><b>{item.project}</b><small>{item.storeName}</small></td>
              <td>{format(item.createdOn)}</td><td>{item.sellerCount}</td><td>{item.listingCount}</td>
              <td><span className={`case-status ${tone[item.status]}`}>{item.status}</span><small>Checked {format(item.updatedOn)}</small></td>
              <td>{item.approvedListings} / {item.listingCount}</td>
            </tr>)}
            {!filtered.length && <tr><td className="protection-empty" colSpan={7}>
              {cases.length ? "No cases match these filters." : "No case statuses have been imported for this store."}
            </td></tr>}</tbody>
          </table>
        </div>
      </section>
    </>}
  </section>;
}
