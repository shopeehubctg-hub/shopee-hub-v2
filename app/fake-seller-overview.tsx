import type { ReactNode } from "react";
import { brandIpStatuses } from "./brand-ip-case-import";
import { reportCaseOutcomeCounts, reportListingTotals, reportSellerCoverage, type FakeSellerHistoryCase } from "./fake-seller-history";
import "./fake-seller-overview.css";

const number = new Intl.NumberFormat("en-MY");
const share = new Intl.NumberFormat("en-MY", { style: "percent", maximumFractionDigits: 1 });
const outcomeLabels = [
  { label: "Approved", status: "approved", key: "approved" },
  { label: "Rejected", status: "rejected", key: "rejected" },
  { label: "Under Review", status: "review", key: "underReview" },
] as const;
type ListingOutcome = typeof outcomeLabels[number] & { count: number };

function ListingFunnel({ total, outcomes }: { total: number; outcomes: readonly ListingOutcome[] }) {
  return <div className="seller-broken-funnel">
    <svg className="seller-funnel-art" viewBox="0 0 300 240" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <path d="M132 26V208" stroke="#c6dce5" strokeDasharray="2 5" vectorEffect="non-scaling-stroke" />
      {outcomes.map((outcome, index) => {
        const y = 40 + 80 * index;
        // All tiers use the same scale. The rim is the full width for that outcome.
        const radius = 120 * outcome.count / total;
        const rimHeight = Math.min(12, radius / 2);
        const baseRadius = radius * .7;
        const left = 132 - radius;
        const right = 132 + radius;
        const color = `var(--seller-${outcome.status})`;
        return <g key={outcome.status} data-status={outcome.status}>
          <path d={`M${right + 7} ${y}H300`} stroke={color} strokeOpacity=".7" strokeDasharray="3 4"
            vectorEffect="non-scaling-stroke" />
          {radius > 0 ? <>
            <path d={`M${left} ${y - 9}Q${left + radius * .08} ${y + 7} ${132 - baseRadius} ${y + 15}
              Q132 ${y + 26} ${132 + baseRadius} ${y + 15}Q${right - radius * .08} ${y + 7} ${right} ${y - 9}Z`}
              fill={color} fillOpacity=".19" stroke={color} strokeOpacity=".65" vectorEffect="non-scaling-stroke" />
            <ellipse cx="132" cy={y - 9} rx={radius} ry={rimHeight} fill={color} fillOpacity=".12"
              stroke={color} strokeOpacity=".82" vectorEffect="non-scaling-stroke" />
          </> : <circle cx="132" cy={y} r="3.5" fill="white" stroke={color} vectorEffect="non-scaling-stroke" />}
        </g>;
      })}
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
    <section className="seller-overview-panel seller-funnel" aria-labelledby="seller-funnel-title">
      <div className="seller-funnel-context">
        <div className="seller-funnel-heading">
          <h4 id="seller-funnel-title">Reported Listings Funnel</h4>
          <p className="seller-chart-subtitle">By Listing Review Status</p>
        </div>
        <dl className="seller-overview-metrics">
          <div className="seller-overview-metric seller-overview-intake">
            <dt>Reported Listings</dt>
            <dd><strong>{listings ? number.format(listings.reported) : "—"}</strong></dd>
          </div>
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
      </div>
      {listings && listings.reported > 0
        ? <ListingFunnel total={listings.reported} outcomes={listingOutcomes} />
        : <p className="seller-chart-empty" role="status">{submitted === 0 ? "No cases in this view."
          : listings ? "No reported listings in this view." : "Listing totals are unavailable."}</p>}
    </section>
  </section>;
}
