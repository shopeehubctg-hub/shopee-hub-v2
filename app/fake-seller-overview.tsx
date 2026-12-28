import type { ReactNode } from "react";
import { brandIpStatuses } from "./brand-ip-case-import";
import { reportCaseOutcomeCounts, reportListingTotals, reportSellerCoverage, type FakeSellerHistoryCase } from "./fake-seller-history";
import "./fake-seller-overview.css";

const number = new Intl.NumberFormat("en-MY");
const share = new Intl.NumberFormat("en-MY", { style: "percent", maximumFractionDigits: 1 });
const caseTones = {
  Approved: "approved",
  "Partially Approved": "partial",
  Rejected: "rejected",
  "Under Review": "review",
  Withdrawn: "withdrawn",
};
const percentWidth = (count: number, total: number) => total ? `${count / total * 100}%` : "0%";

export function FakeSellerOverview({ cases, filters }: { cases: readonly FakeSellerHistoryCase[]; filters: ReactNode }) {
  const listings = reportListingTotals(cases);
  const { byStatus, submitted, decided, approvedOrPartial } = reportCaseOutcomeCounts(cases);
  const sellers = reportSellerCoverage(cases);
  const sellerNote = sellers.source === "case" ? "Seller Count Reported by Shopee"
    : sellers.source === "verified" ? "Verified Unique Shops" : "Unique Shopee Shops";
  const unknownCases = submitted - brandIpStatuses.reduce((total, label) => total + (byStatus.get(label) ?? 0), 0);
  const caseRate = submitted && !unknownCases ? share.format(approvedOrPartial / submitted) : "—";
  const listingOutcomes = brandIpStatuses.map(label => ({
    label,
    status: caseTones[label],
    count: listings?.byCaseStatus.get(label) ?? 0,
  }));
  const unknownListings = (listings?.reported ?? 0) - listingOutcomes.reduce((total, outcome) => total + outcome.count, 0);
  const visibleOutcomes = [...listingOutcomes.filter(outcome => outcome.status !== "withdrawn" || outcome.count > 0),
    ...(unknownListings ? [{ label: "Outcome Unavailable", status: "unknown", count: unknownListings }] : [])];
  const stages = [
    { key: "reported", label: "Cases Submitted", count: submitted },
    { key: "decided", label: "Cases With Decisions", count: decided },
    { key: "approved", label: "Approved or Partially Approved", count: approvedOrPartial },
  ];

  return <section className="seller-overview" aria-labelledby="seller-overview-title">
    <header className="seller-insights">
      <h3 id="seller-overview-title">Enforcement Overview</h3>
      {filters}
    </header>
    <div className="seller-overview-panel">
      <dl className="seller-overview-metrics">
        <div className="seller-overview-metric">
          <dt>Cases Submitted</dt>
          <dd><strong>{number.format(submitted)}</strong></dd>
        </div>
        <div className="seller-overview-metric">
          <dt>No of Fake Sellers</dt>
          <dd><strong>{number.format(sellers.count)}</strong><small>{sellerNote}</small>
            {sellers.source === "verified" && <small>
              {number.format(sellers.incompleteCases)} {sellers.incompleteCases === 1 ? "Case" : "Cases"} Missing Shop IDs
            </small>}
          </dd>
        </div>
        <div className="seller-overview-metric">
          <dt>Case Success Rate</dt>
          <dd><strong>{caseRate}</strong>
            {submitted > 0 && <small>{unknownCases ? "Some Case Outcomes Are Unavailable"
              : `${number.format(approvedOrPartial)} of ${number.format(submitted)} Approved or Partially Approved`}</small>}
          </dd>
        </div>
      </dl>
      {submitted === 0 ? <p className="seller-chart-empty" role="status">No cases in this view.</p>
        : <>
          <div className="seller-overview-grid">
            <section className="seller-funnel" aria-labelledby="seller-funnel-title">
              <h4 id="seller-funnel-title">Case Outcome Funnel</h4>
              <p className="seller-chart-subtitle">Share of Submitted Cases</p>
              <ol className="seller-funnel-stages" role="list">
                {stages.map(stage => <li key={stage.key} className="seller-funnel-stage"
                  data-stage={stage.key} data-empty={stage.count === 0}>
                  <div className="seller-funnel-label">
                    <span>{stage.label}</span>
                    <div className="seller-funnel-value">
                      <strong>{number.format(stage.count)}</strong>
                      <small>{share.format(stage.count / submitted)}</small>
                    </div>
                  </div>
                  <div className="seller-funnel-bar" aria-hidden="true">
                    <span style={{ width: percentWidth(stage.count, submitted) }}/>
                  </div>
                </li>)}
              </ol>
              <p className="seller-outcome-note">Decisions include Approved, Partially Approved and Rejected.</p>
            </section>
            <section className="seller-outcomes" aria-labelledby="seller-outcome-title">
              <h4 id="seller-outcome-title">Reported Listings by Case Outcome</h4>
              <p className="seller-chart-subtitle">Listings grouped by the status of their case.</p>
              {listings ? <>
                {listings.reported > 0 && <div className="seller-outcome-bar" aria-hidden="true">
                  {visibleOutcomes.filter(outcome => outcome.count > 0).map(outcome => <span key={outcome.status}
                    data-status={outcome.status} style={{ width: percentWidth(outcome.count, listings.reported) }}/>)}
                </div>}
                <dl className="seller-outcome-list">
                  {visibleOutcomes.map(outcome => <div key={outcome.status} data-status={outcome.status}>
                    <dt><span className="seller-outcome-dot" aria-hidden="true"/>{outcome.label}</dt>
                    <dd><strong>{number.format(outcome.count)}</strong>
                      <small>{listings.reported ? share.format(outcome.count / listings.reported) : "—"}</small>
                    </dd>
                  </div>)}
                </dl>
              </> : <p className="seller-chart-empty">Listing totals are unavailable.</p>}
            </section>
          </div>
          <section className="seller-listing-summary" aria-labelledby="seller-listing-summary-title">
            <h4 id="seller-listing-summary-title">Listing Summary</h4>
            {listings ? <>
              <dl className="seller-listing-notes">
                <div><dt>Reported Listings</dt><dd>{number.format(listings.reported)}</dd></div>
                <div><dt>Approved Listings</dt><dd>{number.format(listings.approved)}</dd></div>
                <div><dt>Rejected Listings</dt><dd>{number.format(listings.rejected)}</dd></div>
                <div><dt>No Confirmed Decision</dt><dd>{number.format(listings.unconfirmed)}</dd></div>
              </dl>
              {listings.partialRejected > 0 && <p className="seller-outcome-note">
                <strong>{number.format(listings.partialRejected)}</strong> {listings.partialRejected === 1 ? "listing" : "listings"} rejected in partially approved cases
              </p>}
            </> : <p className="seller-chart-empty">Listing totals are unavailable.</p>}
          </section>
        </>}
    </div>
  </section>;
}
