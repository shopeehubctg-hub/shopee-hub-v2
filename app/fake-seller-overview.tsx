import type { ReactNode } from "react";
import { brandIpStatuses } from "./brand-ip-case-import";
import { reportCaseOutcomeCounts, reportListingTotals, reportSellerCoverage, type FakeSellerHistoryCase } from "./fake-seller-history";
import "./fake-seller-overview.css";

const number = new Intl.NumberFormat("en-MY");
const share = new Intl.NumberFormat("en-MY", { style: "percent", maximumFractionDigits: 1 });
const outcomeLabels = [
  { label: "Approved", status: "approved", key: "approved", color: "#06845e", exit: 640 / 6 },
  { label: "Rejected", status: "rejected", key: "rejected", color: "#c84745", exit: 320 },
  { label: "Under Review", status: "review", key: "underReview", color: "#a86912", exit: 640 * 5 / 6 },
] as const;
type ListingOutcome = typeof outcomeLabels[number] & { count: number };

function ListingFunnel({ total, outcomes }: { total: number; outcomes: readonly ListingOutcome[] }) {
  // Reserve outlet space for every reported listing, including those with missing review evidence.
  let outletLeft = 225;
  const streams = [];
  for (const outcome of outcomes) {
    const width = 190 * outcome.count / total;
    const left = outletLeft;
    outletLeft += width;
    if (width > 0) streams.push({ ...outcome, width, left, right: outletLeft });
  }

  return <div className="seller-broken-funnel">
    <div className="seller-funnel-entry">
      <strong>{number.format(total)}</strong><span>Reported Listings</span>
    </div>
    <svg className="seller-funnel-art" viewBox="0 0 640 280" aria-hidden="true" focusable="false">
      <path d="M225 151H415V183Q415 199 320 199T225 183Z" fill="#edf4f7" stroke="#c6dce5" />
      <path d="M151 39Q158 75 184 105C218 131 421 143 455 105Q481 75 489 39Z" fill="#e4f1f5" stroke="#aacbd8" strokeWidth="1.5" />
      <path d="M191 116C246 149 392 147 448 117Q435 139 415 151C387 172 253 168 225 149Q205 134 191 116Z"
        fill="#d5ebf1" stroke="#aacbd8" strokeWidth="1.5" />
      <ellipse cx="320" cy="39" rx="169" ry="28" fill="#f7fbfc" stroke="#aacbd8" strokeWidth="1.5" />
      <ellipse cx="320" cy="39" rx="142" ry="17" fill="none" stroke="#cbdee6" strokeDasharray="3 5" />
      <path d="M210 76C236 106 385 116 438 86" fill="none" stroke="#b6d3de" strokeWidth="1.5" />
      <path d="M255 69C268 91 285 98 312 107M224 62C228 68 234 76 243 84"
        fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" opacity=".9" />
      {streams.map(stream => {
        const endLeft = stream.exit - stream.width * 0.23;
        const endRight = stream.exit + stream.width * 0.23;
        return <g key={stream.status}>
          <path d={`M${stream.left} 181 C${stream.left} 221 ${endLeft} 207 ${endLeft} 247
            H${endRight} C${endRight} 207 ${stream.right} 221 ${stream.right} 181Z`}
            fill={stream.color} fillOpacity=".20" />
          <path d={`M${stream.left} 177H${stream.right}V184H${stream.left}Z
            M${endLeft} 247H${endRight}V251H${endLeft}Z`} fill={stream.color} />
        </g>;
      })}
      {outcomes.map(outcome => <g key={outcome.status} className="seller-funnel-leader">
        {outcome.count === 0 && <circle cx={outcome.exit} cy="249" r="3" fill="white" stroke={outcome.color} strokeWidth="1.5" />}
        <path d={`M${outcome.exit} 255v22`} stroke={outcome.color} strokeWidth="1.5" strokeDasharray="3 4" />
      </g>)}
    </svg>
    <dl className="seller-funnel-callouts">
      {outcomes.map(outcome => <div key={outcome.status} className="seller-funnel-callout"
        data-status={outcome.status} data-empty={outcome.count === 0}>
        <dt><span className="seller-funnel-callout-marker" aria-hidden="true"/><span>{outcome.label}</span></dt>
        <dd className="seller-funnel-callout-values">
          <strong>{number.format(outcome.count)}</strong><small>{share.format(outcome.count / total)}</small>
        </dd>
      </div>)}
    </dl>
  </div>;
}

export function FakeSellerOverview({ cases, filters }: { cases: readonly FakeSellerHistoryCase[]; filters: ReactNode }) {
  const listings = reportListingTotals(cases);
  const { byStatus, submitted, approvedOrPartial } = reportCaseOutcomeCounts(cases);
  const sellers = reportSellerCoverage(cases);
  const sellerNote = sellers.source === "case" ? "Seller Count Reported by Shopee"
    : sellers.source === "verified" ? "Verified Unique Shops" : "Unique Shopee Shops";
  const unknownCases = submitted - brandIpStatuses.reduce((total, label) => total + (byStatus.get(label) ?? 0), 0);
  const caseRate = submitted && !unknownCases ? share.format(approvedOrPartial / submitted) : "—";
  const listingOutcomes = listings ? outcomeLabels.map(outcome => ({ ...outcome, count: listings[outcome.key] })) : [];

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
          <section className="seller-funnel" aria-labelledby="seller-funnel-title">
            <h4 id="seller-funnel-title">Reported Listings Funnel</h4>
            <p className="seller-chart-subtitle">By Listing Review Status</p>
            {listings && listings.reported > 0
              ? <>
                <ListingFunnel total={listings.reported} outcomes={listingOutcomes} />
                {listings.unconfirmed > 0 && <p className="seller-listing-coverage">
                  Review status unavailable for {number.format(listings.unconfirmed)} of the reported listings.
                </p>}
              </>
              : <p className="seller-chart-empty">{listings ? "No reported listings in this view." : "Listing totals are unavailable."}</p>}
          </section>
          <section className="seller-listing-summary" aria-labelledby="seller-listing-summary-title">
            <h4 id="seller-listing-summary-title">Listing Summary</h4>
            {listings ? <>
              <dl className="seller-listing-notes">
                <div><dt>Reported Listings</dt><dd>{number.format(listings.reported)}</dd></div>
                {listingOutcomes.map(outcome => <div key={outcome.status}>
                  <dt>{outcome.label}</dt><dd>{number.format(outcome.count)}</dd>
                </div>)}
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
