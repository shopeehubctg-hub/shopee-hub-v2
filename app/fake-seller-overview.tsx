import type { ReactNode } from "react";
import { brandIpStatuses } from "./brand-ip-case-import";
import { reportListingFunnel, reportSellerCoverage, type FakeSellerHistoryCase } from "./fake-seller-history";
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
  const listings = reportListingFunnel(cases);
  const sellers = reportSellerCoverage(cases);
  const sellerNote = sellers.source === "case" ? "Seller Count Reported by Shopee"
    : sellers.source === "verified" ? "Verified Unique Shops" : "Unique Shopee Shops";
  const outcomes = brandIpStatuses.map(label => ({
    label,
    status: caseTones[label],
    count: cases.filter(item => item.status === label).length,
  }));
  const unknown = cases.length - outcomes.reduce((total, outcome) => total + outcome.count, 0);
  const successfulCases = cases.filter(item => item.status === "Approved" || item.status === "Partially Approved").length;
  const caseRate = cases.length && !unknown ? `${number.format(Math.round(successfulCases / cases.length * 100))}%` : "—";
  const visibleOutcomes = [...outcomes.filter(outcome => outcome.status !== "withdrawn" || outcome.count > 0),
    ...(unknown ? [{ label: "Outcome Unavailable", status: "unknown", count: unknown }] : [])];
  const stages = listings ? [
    { key: "reported", label: "Reported Listings", count: listings.reported },
    { key: "decided", label: "Confirmed Decisions", count: listings.decided },
    { key: "approved", label: "Approved Listings", count: listings.approved },
  ] : [];

  return <section className="seller-overview" aria-labelledby="seller-overview-title">
    <header className="seller-insights">
      <h3 id="seller-overview-title">Enforcement Overview</h3>
      {filters}
    </header>
    <div className="seller-overview-panel">
      <dl className="seller-overview-metrics">
        <div className="seller-overview-metric">
          <dt>Cases Submitted</dt>
          <dd><strong>{number.format(cases.length)}</strong></dd>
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
            {cases.length > 0 && <small>{unknown ? "Some Case Outcomes Are Unavailable"
              : `${number.format(successfulCases)} of ${number.format(cases.length)} Approved or Partially Approved`}</small>}
          </dd>
        </div>
      </dl>
      {cases.length === 0 ? <p className="seller-chart-empty" role="status">No cases in this view.</p>
        : <div className="seller-overview-grid">
          <section className="seller-funnel" aria-labelledby="seller-funnel-title">
            <h4 id="seller-funnel-title">Listing Enforcement Funnel</h4>
            <p className="seller-chart-subtitle">Share of Reported Listings</p>
            {listings && listings.reported > 0 ? <>
              <ol className="seller-funnel-stages" role="list">
                {stages.map(stage => <li key={stage.key} className="seller-funnel-stage"
                  data-stage={stage.key} data-empty={stage.count === 0}>
                  <div className="seller-funnel-label">
                    <span>{stage.label}</span>
                    <div className="seller-funnel-value">
                      <strong>{number.format(stage.count)}</strong>
                      <small>{share.format(stage.count / listings.reported)}</small>
                    </div>
                  </div>
                  <div className="seller-funnel-bar" aria-hidden="true">
                    <span style={{ width: percentWidth(stage.count, listings.reported) }}/>
                  </div>
                </li>)}
              </ol>
              <dl className="seller-listing-notes">
                <div><dt>Confirmed Rejections</dt><dd>{number.format(listings.rejected)}</dd></div>
                <div><dt>No Confirmed Decision</dt><dd>{number.format(listings.unconfirmed)}</dd></div>
              </dl>
            </> : <p className="seller-chart-empty">{listings ? "No reported listings in this view." : "Listing totals are unavailable."}</p>}
          </section>
          <section className="seller-outcomes" aria-labelledby="seller-outcome-title">
            <h4 id="seller-outcome-title">Case Outcomes</h4>
            <p className="seller-chart-subtitle">Share of Cases Submitted</p>
            <div className="seller-outcome-bar" aria-hidden="true">
              {visibleOutcomes.filter(outcome => outcome.count > 0).map(outcome => <span key={outcome.status}
                data-status={outcome.status} style={{ width: percentWidth(outcome.count, cases.length) }}/>)}
            </div>
            <dl className="seller-outcome-list">
              {visibleOutcomes.map(outcome => <div key={outcome.status} data-status={outcome.status}>
                <dt><span className="seller-outcome-dot" aria-hidden="true"/>{outcome.label}</dt>
                <dd><strong>{number.format(outcome.count)}</strong><small>{share.format(outcome.count / cases.length)}</small></dd>
              </div>)}
            </dl>
            {listings && listings.partialRejected > 0 && <p className="seller-outcome-note">
              <strong>{number.format(listings.partialRejected)}</strong> {listings.partialRejected === 1 ? "listing" : "listings"} rejected in partially approved cases
            </p>}
          </section>
        </div>}
    </div>
  </section>;
}
