"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import { marketDate } from "./markets";
import type { AnnualSellerOverview } from "./fake-seller-annual";
import { caseReportCounts, caseResubmissionRatio, caseResubmissions, fakeSellerAnnualCases, findFakeSellerCases, reportedShop, trademarkExpiry,
  type FakeSellerHistoryCase, type FakeSellerHistoryLink, type FakeSellerRegistration } from "./fake-seller-history";
import { FakeSellerOverview } from "./fake-seller-overview";
import { FakeSellerTrademarkSettings } from "./fake-seller-trademark-settings";
import { brandIpStatuses } from "./brand-ip-case-import";
import "./fake-seller-report.css";

const statusTone: Record<string, string> = {
  Approved: "approved", "Partially Approved": "partial", Rejected: "rejected", "Under Review": "review",
};
const caseStatuses = brandIpStatuses;
const casePageSizes = [10, 20, 50, 100] as const;
const caseNumber = new Intl.NumberFormat("en-MY");

const caseKey = (item: FakeSellerHistoryCase) => JSON.stringify([item.caseId,item.brand,item.storeName]);
const selectionKey = (item: FakeSellerHistoryCase, link: FakeSellerHistoryLink) => JSON.stringify([caseKey(item),link.url]);

function ListingsExport({cases,storeId,filename,label}: {
  cases: {caseId:string;links:FakeSellerHistoryLink[]}[];
  storeId: string;
  filename: string;
  label: string;
}) {
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [result,setResult]=useState<{csv:string;missing:number;restricted:boolean}>();
  const download=useRef<HTMLAnchorElement>(null);
  const controller=useRef<AbortController>(null);
  const selection=JSON.stringify(cases.flatMap(item=>item.links.map(link=>[item.caseId,link.url])));
  useEffect(()=>{
    setResult(undefined);setError("");setBusy(false);
    return ()=>controller.current?.abort();
  },[selection,storeId]);
  useEffect(()=>{
    if(result) download.current?.click();
  },[result]);

  async function prepare() {
    const abort=new AbortController();
    controller.current=abort;
    setBusy(true);setError("");
    try {
      const response=await fetch("/api/fake-seller-history",{
        method:"POST",headers:{"Content-Type":"application/json"},cache:"no-store",signal:abort.signal,
        body:`{"storeId":${JSON.stringify(storeId)},"listings":${selection}}`,
      });
      const outcome=await response.json();
      if(!response.ok || typeof outcome.csv!=="string") throw Error(outcome.error??"Could not prepare the CSV.");
      if(!abort.signal.aborted) setResult(outcome);
    } catch(error) {
      if(!abort.signal.aborted) setError(error instanceof Error?error.message:"Could not prepare the CSV.");
    } finally {
      if(!abort.signal.aborted) setBusy(false);
    }
  }
  return <>
    <button type="button" className="protection-export" disabled={!cases.length||busy} onClick={()=>void prepare()}>
      {busy?"Preparing CSV…":label}
    </button>
    {error&&<span className="protection-export-message" role="alert">{error}</span>}
    {result&&<>
      <a ref={download} className="protection-export" href={`data:text/csv;charset=utf-8,${encodeURIComponent(result.csv)}`} download={filename}>Download CSV</a>
      <span className="protection-export-message" role="status">{result.missing>0
        ? `${result.missing} ${result.missing===1?"listing has":"listings have"} no verified shop name.${result.restricted?" Shopee restricted public lookups.":""}`
        : "CSV Ready."}</span>
    </>}
  </>;
}

const dateLabel = (value: string) => new Intl.DateTimeFormat("en-MY", {
  day: "2-digit", month: "short", year: "numeric", timeZone: "UTC",
}).format(new Date(value + "T00:00:00Z"));

type Report = { kind: "loading" } | { kind: "ready"; cases: FakeSellerHistoryCase[];
  assignedRegistrations: FakeSellerRegistration[]; annualOverview?: AnnualSellerOverview } | { kind: "error"; message: string };

export function FakeSellerReport({ storeName, storeId, refreshKey, canManageTrademarks, canViewWeeklyListingProgress }: {
  storeName: string; storeId: string; refreshKey: number; canManageTrademarks: boolean; canViewWeeklyListingProgress: boolean;
}) {
  const [report, setReport] = useState<Report>({ kind: "loading" });
  const [retry, setRetry] = useState(0);
  const [status, setStatus] = useState("");
  const [range, setRange] = useState("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [query, setQuery] = useState("");
  const [casePageSize, setCasePageSize] = useState<number>(casePageSizes[0]);
  const [casePage, setCasePage] = useState(0);
  const [openCase, setOpenCase] = useState<string | null>(null);
  const [selectedLinks,setSelectedLinks] = useState<Set<string>>(() => new Set());
  const [showTrademarkSettings,setShowTrademarkSettings] = useState(false);

  useEffect(() => {
    if (!storeId) return;
    const abort = new AbortController();
    setReport({ kind: "loading" });
    setOpenCase(null);
    setCasePage(0);
    setSelectedLinks(new Set());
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
        const data: { cases: FakeSellerHistoryCase[]; assignedRegistrations?: FakeSellerRegistration[];
          annualOverview?: AnnualSellerOverview } = await response.json();
        if (!Array.isArray(data.cases)) throw Error("Invalid report");
        if (!abort.signal.aborted) {
          setReport({ kind: "ready", cases: data.cases, assignedRegistrations: data.assignedRegistrations ?? [],
            annualOverview: data.annualOverview });
        }
      } catch {
        if (!abort.signal.aborted) setReport({ kind: "error", message: "Fake Seller Reports could not load." });
      }
    })();
    return () => abort.abort();
  }, [storeId, refreshKey, retry]);

  if (!storeId) return <p className="card" role="status">Select a store to view Fake Seller Reports.</p>;

  const cases = report.kind === "ready" ? report.cases : [];
  const latestDate = cases.reduce((latest, item) => item.createdOn && item.createdOn > latest ? item.createdOn : latest, "");
  const recent = range === "7" || range === "30";
  const rangeStart = recent && latestDate
    ? new Date(Date.parse(latestDate) - (Number(range) - 1) * 86_400_000).toISOString().slice(0, 10) : "";
  const invalidDates = range === "custom" && !!fromDate && !!toDate && fromDate > toDate;
  const { results, listingSearch } = findFakeSellerCases(cases, {
    from: range === "custom" ? fromDate : rangeStart,
    to: range === "custom" ? toDate : recent ? latestDate : "",
    status, query,
  });
  const filtered = invalidDates ? [] : results;
  const lastCasePage = Math.max(0, Math.ceil(filtered.length / casePageSize) - 1);
  const currentCasePage = Math.min(casePage, lastCasePage);
  const firstCaseIndex = currentCasePage * casePageSize;
  const endCaseIndex = Math.min(firstCaseIndex + casePageSize, filtered.length);
  const pageCases = filtered.slice(firstCaseIndex, endCaseIndex);
  const defaultOpenCase = listingSearch && pageCases.length ? caseKey(pageCases[0].item) : "";
  const filtersActive = range !== "all" || !!status || !!query.trim();
  function showCasePage(page: number) {
    setCasePage(page);
    setOpenCase(null);
  }

  function clearFilters() {
    setRange("all"); setFromDate(""); setToDate(""); setStatus(""); setQuery(""); showCasePage(0);
  }
  const visibleKeys=filtered.flatMap(({item,links})=>links.map(link=>selectionKey(item,link)));
  const visibleSelected=visibleKeys.filter(key=>selectedLinks.has(key)).length;
  const selectedCases=cases.flatMap(item=>{
    const links=item.links.filter(link=>selectedLinks.has(selectionKey(item,link)));
    return links.length?[{caseId:item.caseId,links}]:[];
  });
  const selectKeys = (keys: readonly string[], checked: boolean) => setSelectedLinks(current=>{
    const next = new Set(current);
    for (const key of keys) {
      if (checked) next.add(key); else next.delete(key);
    }
    return next;
  });
  const today = marketDate("MY");
  const capture = report.kind === "ready" ? report.annualOverview : undefined;
  const year = capture?.year ?? today.slice(0, 4);
  const annual = fakeSellerAnnualCases(cases, year);
  const { first, last } = capture ?? annual;
  const recordedDates = first && last ? first === last ? dateLabel(first) : dateLabel(first) + " – " + dateLabel(last) : undefined;
  const assignedRegistrations = report.kind==="ready"?report.assignedRegistrations:[];
  const registrations = [...new Map([...cases.flatMap(item => item.registrations),...assignedRegistrations].map(reg => [reg.number,reg])).values()]
    .sort((a,b) => (a.expiresOn ?? "9999-12-31").localeCompare(b.expiresOn ?? "9999-12-31"));
  const datedRegistrations = registrations.flatMap(reg => reg.expiresOn
    ? [{...reg,expiresOn:reg.expiresOn,...trademarkExpiry(reg.expiresOn,today)}] : []);
  const expiring = datedRegistrations.filter(reg => reg.status !== "scheduled");
  const nextExpiry = datedRegistrations.find(reg => reg.status === "scheduled");

  return <div className="fake-seller-module fake-seller-analytics-report">
    <section className="fake-seller-hero dashboard-brand-banner">
      <div><p className="kicker">BRAND PROTECTION</p><h2>Fake Seller Reporting</h2><p>{storeName} · Shopee Malaysia</p></div>
      {canManageTrademarks&&<button type="button" className="trademark-settings-trigger"
        onClick={()=>setShowTrademarkSettings(true)}>Trademark Settings</button>}
    </section>
    {showTrademarkSettings&&canManageTrademarks&&<FakeSellerTrademarkSettings allStores={storeId==="all"}
      onClose={()=>setShowTrademarkSettings(false)} onSaved={()=>setRetry(value=>value+1)}/>}
    {report.kind === "loading" && <p className="card protection-empty" role="status">Loading reports…</p>}
    {report.kind === "error" && <div className="card protection-empty" role="alert">
      <p>{report.message}</p><button type="button" onClick={() => setRetry(value => value + 1)}>Retry</button>
    </div>}
    {report.kind === "ready" && <>
      <div className="report-context">
        <span className="live-dot"/>Source: Shopee Brand IP Portal · Case and listing records
        {latestDate && <b>· Latest case {dateLabel(latestDate)}</b>}
      </div>
      {datedRegistrations.length > 0 && <section className="protection-expiry" aria-label="Trademark Expiry">
        {expiring.length > 0 && <ul className="protection-expiry-alerts">{expiring.map(reg => <li key={reg.number} className="protection-expiry-alert" data-status={reg.status}>
          <strong>{reg.status === "expired" ? "Expired" : reg.status === "today" ? "Expires Today" : `Expires in ${reg.days} ${reg.days === 1 ? "Day" : "Days"}`}</strong>
          <span>{reg.mark} · {reg.number} · {dateLabel(reg.expiresOn)}</span>
        </li>)}</ul>}
        <details>
          <summary>
            <span className="protection-expiry-summary">
              <strong>{nextExpiry ? "Next Trademark Expiry" : "Trademark Expiry"}</strong>
              {nextExpiry && <span>{nextExpiry.mark} · <time dateTime={nextExpiry.expiresOn}>{dateLabel(nextExpiry.expiresOn)}</time></span>}
            </span>
            <span className="protection-expiry-action"><span className="expiry-open-label">View All</span><span className="expiry-close-label">Hide List</span><i aria-hidden="true"/></span>
          </summary>
          <table className="protection-expiry-table">
            <thead><tr><th scope="col">Trademark</th><th scope="col">Registration No.</th><th scope="col">Expiry Date</th></tr></thead>
            <tbody>{datedRegistrations.map(reg => <tr key={reg.number}>
              <th scope="row">{reg.mark}</th><td>{reg.number}</td><td><time dateTime={reg.expiresOn}>{dateLabel(reg.expiresOn)}</time></td>
            </tr>)}</tbody>
          </table>
        </details>
      </section>}
      <FakeSellerOverview cases={annual.cases} year={year} recordedDates={recordedDates} capture={capture}
        canViewWeeklyListingProgress={canViewWeeklyListingProgress} />
      <section className="protection-list">
        <div className="protection-list-head">
          <h3>Cases Reported</h3>
          <div className="protection-filters" role="group" aria-label="Case history filters">
            <select aria-label="Reporting period" value={range} onChange={event => { setRange(event.target.value); showCasePage(0); }}>
              <option value="all">All Dates</option><option value="7">Latest 7 Days</option>
              <option value="30">Latest 30 Days</option><option value="custom">Custom Range</option>
            </select>
            <select aria-label="Case status" value={status} onChange={event => { setStatus(event.target.value); showCasePage(0); }}>
              <option value="">All Statuses</option>
              {caseStatuses.map(value => <option key={value}>{value}</option>)}
            </select>
            <input type="search" aria-label="Search case ID, brand, store or listing link" value={query}
              onChange={event => { setQuery(event.target.value); showCasePage(0); }}
              placeholder="Search Case ID, Brand or Listing Link"/>
            {filtersActive && <button type="button" className="protection-filter-clear" onClick={clearFilters}>Clear Filters</button>}
            {range === "custom" && <div className="protection-filter-dates">
              <label>From <input type="date" aria-label="From date" value={fromDate} max={toDate || undefined}
                onChange={event => { setFromDate(event.target.value); showCasePage(0); }}/></label>
              <label>To <input type="date" aria-label="To date" value={toDate} min={fromDate || undefined}
                onChange={event => { setToDate(event.target.value); showCasePage(0); }}/></label>
            </div>}
            {invalidDates && <p className="protection-filter-error" role="alert">From Date must be on or before To Date.</p>}
          </div>
        </div>
        {filtered.length>0&&<div className="protection-bulk-toolbar">
          <label><input type="checkbox" disabled={!visibleKeys.length} checked={visibleKeys.length>0&&visibleSelected===visibleKeys.length}
            ref={node=>{if(node)node.indeterminate=visibleSelected>0&&visibleSelected<visibleKeys.length;}}
            onChange={event=>selectKeys(visibleKeys,event.target.checked)}/> {listingSearch ? "Select Matching Listings" : "Select All Cases"}</label>
          <span aria-live="polite">{selectedLinks.size} Listings Selected{selectedCases.length>0&&` Across ${selectedCases.length} Cases`}</span>
          <ListingsExport cases={selectedCases} storeId={storeId} filename="fake-seller-selected-listings.csv" label="Export Selected CSV"/>
        </div>}
        <div className="card table-card" role="region" aria-label="Fake Seller Case History" tabIndex={0}><table className="protection-table">
          <colgroup><col/><col/><col/><col/><col/><col/><col/><col/><col/><col/></colgroup>
          <thead className="protection-main-head"><tr><th scope="col" colSpan={2}>Case ID</th><th scope="col" colSpan={2}>Brand / Project</th><th scope="col">Submitted</th>
            <th scope="col">Fake Sellers</th><th scope="col">Listings</th><th scope="col">Result</th>
            <th scope="col">Approved Listings</th>
            <th scope="col" className="protection-case-resubmissions">Resubmitted / Rejected</th>
          </tr></thead>
          {pageCases.map(({ item, links }, index) => {
            const key = caseKey(item);
            const expandedId = `fake-seller-listings-${firstCaseIndex + index}`;
            const open = key === (openCase ?? defaultOpenCase);
            const {approved, rejected, unknown, sellers, listings} = caseReportCounts(item);
            const followUp = caseResubmissions(item.links);
            const resubmissions = caseResubmissionRatio(item.links, rejected, unknown, followUp.resubmittedListings);
            const selected = links.filter(link => selectedLinks.has(selectionKey(item,link)));
            const selectCase = (checked:boolean) => selectKeys(links.map(link=>selectionKey(item,link)),checked);
            const listingGroups=open ? [
              {key:"success",label:"Success Appeal",links:links.filter(link=>link.appeal==="success")},
              {key:"resubmitted",label:"Resubmitted",links:links.filter(link=>link.appeal==="resubmitted")},
              {key:"other",label:"Other Listings",links:links.filter(link=>!link.appeal)},
            ].filter(group=>group.links.length) : [];
            return <Fragment key={key}>
              <tbody><tr className={`protection-case-row${open ? " protection-case-open" : ""}`}>
                <td colSpan={2}><div className="protection-case-id">
                  {links.length > 0 && <><input type="checkbox" aria-label={`${listingSearch ? "Select Matching Listings" : "Select All Listings"} for Case ${item.caseId}`}
                    checked={selected.length===links.length}
                    ref={node=>{if(node)node.indeterminate=selected.length>0&&selected.length<links.length;}}
                    onChange={event=>selectCase(event.target.checked)}/>
                  <button type="button" className="protection-case-toggle" aria-expanded={open} aria-controls={expandedId}
                    aria-label={`${open ? "Collapse" : "Expand"} Case ${item.caseId} Listings`}
                    onClick={() => setOpenCase(open ? "" : key)}>
                    <span aria-hidden="true">{open ? "▾" : "▸"}</span>
                  </button></>}
                  <b>#{item.caseId}</b>
                </div></td>
                <td colSpan={2}><b>{item.brand}</b><small>{item.storeName ?? "Store Unassigned"}</small></td>
                <td>{item.createdOn ? dateLabel(item.createdOn) : "—"}</td>
                <td className="protection-case-count">{sellers ?? "—"}</td>
                <td className="protection-case-count">{listings}</td>
                <td>
                  <div className="protection-case-status">
                    <span className={`case-status ${statusTone[item.status ?? ""] ?? "review"}`}>{item.status ?? "Unavailable"}</span>
                  </div>
                  {item.observedOn && <small>Checked {dateLabel(item.observedOn)}</small>}
                </td>
                <td className="protection-case-count">
                  {unknown === listings ? "—" : unknown ? `${approved} Confirmed` : `${approved} / ${listings}`}
                  {unknown > 0 && <small className="protection-listing-unknown">{unknown} Awaiting Status</small>}
                </td>
                <td className="protection-case-resubmissions" aria-label={resubmissions.description} title={resubmissions.description}>
                  {resubmissions.label}
                  {resubmissions.note && <small>{resubmissions.note}</small>}
                </td>
              </tr></tbody>
              <tbody id={expandedId} className="protection-expanded" aria-label={`Case ${item.caseId} Listings`} hidden={!open}>
                {open && <>
                  <tr className="protection-detail-toolbar"><td colSpan={10}>
                    <div>
                      <label><input type="checkbox" checked={selected.length === links.length && links.length > 0}
                        ref={node => {if (node) node.indeterminate = selected.length > 0 && selected.length < links.length;}}
                        onChange={event => selectCase(event.target.checked)}/> Select All</label>
                      <span>{selected.length} of {links.length} {listingSearch ? "Matching Listings Selected" : "Selected"}</span>
                      <ListingsExport cases={selected.length ? [{caseId:item.caseId,links:selected}] : []} storeId={storeId}
                        filename={`fake-seller-case-${item.caseId}-listings.csv`} label="Export CSV"/>
                    </div>
                    {(followUp.later.length > 0 || followUp.earlier.length > 0) && <div className="protection-related-cases">
                      {followUp.later.length > 0 && <span><b>Later Cases</b> {followUp.later.map(id=>`#${id}`).join(", ")}</span>}
                      {followUp.earlier.length > 0 && <span><b>Resubmitted From</b> {followUp.earlier.map(id=>`#${id}`).join(", ")}</span>}
                    </div>}
                  </td></tr>
                  <tr className="protection-detail-labels"><th scope="col">Select</th>
                    <th scope="col" colSpan={2}>Shop ID</th><th scope="col">Product ID</th><th scope="col" colSpan={3}>Listing Link</th>
                    <th scope="col" colSpan={2}>Review Status</th><th scope="col">Shop Link</th></tr>
                  {listingGroups.map(group=><Fragment key={group.key}>
                    {(group.key!=="other"||listingGroups.length>1)&&<tr className="protection-listing-group" data-group={group.key}>
                      <th colSpan={10}>
                        <span title={group.key==="success"?"The same listing was approved in a later Shopee report."
                          :group.key==="resubmitted"?"The same listing appears in a later report, with no confirmed later approval.":undefined}>
                          {group.label}
                        </span>
                        <small>{group.links.length} {group.links.length===1?"listing":"listings"}</small>
                      </th>
                    </tr>}
                    {group.links.map((link,index) => {
                      const shop = reportedShop(link.url);
                      const review = link.reviewStatus === "Approved" || link.reviewStatus === "Rejected"
                        ? link.reviewStatus : "Under Review";
                      return <tr className="protection-listing-row" key={link.url}>
                        <td><input type="checkbox" aria-label={`Select Listing ${link.productId ?? index+1}`}
                          checked={selectedLinks.has(selectionKey(item,link))}
                          onChange={event=>selectKeys([selectionKey(item,link)],event.target.checked)}/></td>
                        <td colSpan={2}>{link.shopId ?? "—"}</td><td>{link.productId ?? "—"}</td>
                        <td colSpan={3}><a className="protection-listing-link" href={link.url} target="_blank" rel="noopener noreferrer">{link.url}</a></td>
                        <td colSpan={2}><div className="protection-case-status">
                          <span className={`case-status ${statusTone[review] ?? "review"}`}>{review}</span>
                          {review === "Rejected" && !!link.laterCaseIds?.length && <span className="case-follow-up matched"
                            title={`Later cases ${link.laterCaseIds.map(id=>`#${id}`).join(", ")}`}>Resubmitted</span>}
                        </div></td>
                        <td>{shop ? <a href={shop.href} target="_blank" rel="noopener noreferrer"
                          aria-label={`Open Shopee Shop ${shop.id}`}>Open Shop ↗</a> : "—"}</td>
                      </tr>;
                    })}
                  </Fragment>)}
                </>}
              </tbody>
            </Fragment>;
          })}
          {!filtered.length && <tbody><tr><td colSpan={10} className="protection-empty">
            {cases.length ? listingSearch ? "No available listing records match this link and the selected filters."
              : "No cases match these filters." : "No reports available for this store."}
          </td></tr></tbody>}
        </table></div>
        {filtered.length > 0 && <nav className="protection-case-pagination" aria-label="Cases Reported pagination">
          <label>Cases per page
            <select value={casePageSize} onChange={event => {
              setCasePageSize(Number(event.target.value));
              showCasePage(0);
            }}>
              {casePageSizes.map(size => <option key={size} value={size}>{size}</option>)}
            </select>
          </label>
          <div className="protection-case-page-controls">
            <span aria-live="polite" aria-atomic="true">
              {caseNumber.format(firstCaseIndex + 1)}–{caseNumber.format(endCaseIndex)} of {caseNumber.format(filtered.length)}
            </span>
            <div className="protection-case-page-buttons">
              <button type="button" aria-label="Previous page" disabled={currentCasePage === 0}
                onClick={() => showCasePage(currentCasePage - 1)}><i aria-hidden="true"/></button>
              <button type="button" aria-label="Next page" disabled={currentCasePage === lastCasePage}
                onClick={() => showCasePage(currentCasePage + 1)}><i aria-hidden="true"/></button>
            </div>
          </div>
        </nav>}
      </section>
    </>}
  </div>;
}
