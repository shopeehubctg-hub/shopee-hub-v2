import { useState, type CSSProperties } from "react";
import { brandIpStatuses } from "./brand-ip-case-import";
import { reportCaseOutcomeCounts, reportListingProgress, reportListingTotals, reportSellerCoverage, reportWeekMilliseconds,
  type FakeSellerHistoryCase, type ReportListingTotals } from "./fake-seller-history";
import "./fake-seller-overview.css";

const number = new Intl.NumberFormat("en-MY");
const share = new Intl.NumberFormat("en-MY", { style: "percent", maximumFractionDigits: 1 });
const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const weeksPerPage = 12;
const outcomes = [
  { label: "Approved", tone: "approved", key: "approved" },
  { label: "Rejected", tone: "rejected", key: "rejected" },
  { label: "Under Review", tone: "review", key: "underReview" },
] as const;

function ListingOutcomes({ totals }: { totals: ReportListingTotals }) {
  const breakdown = outcomes.map(outcome => ({
    ...outcome, count: totals[outcome.key], share: totals.reported ? totals[outcome.key] / totals.reported : 0,
  }));
  return <section className="sa-overview" aria-labelledby="seller-outcomes-title">
    <h4 id="seller-outcomes-title">Listing Outcomes</h4>
    <div className="sa-total">
      <strong>{number.format(totals.reported)}</strong><span>Reported Listings</span>
    </div>
    <div className="sa-share-ruler" aria-hidden="true"><span>0%</span><span>100%</span></div>
    <div className="sa-share" role="img" aria-label={breakdown.map(result => result.label + " " + share.format(result.share)).join(", ")}>
      {breakdown.map(result => <span key={result.key} data-tone={result.tone}
        style={{ width: (result.share * 100) + "%" }} />)}
    </div>
    <dl className="sa-outcomes">
      {breakdown.map(result => <div key={result.key} data-tone={result.tone}>
        <dt><i aria-hidden="true" />{result.label}</dt>
        <dd><strong>{number.format(result.count)}</strong><small>{share.format(result.share)}</small></dd>
      </div>)}
    </dl>
  </section>;
}

type ListingWeek = ReportListingTotals & { week: number };

function WeeklyListingProgress({ weeks, undated }: { weeks: readonly ListingWeek[]; undated: number }) {
  const [requestedPage, setRequestedPage] = useState(0);
  const [selectedWeek, setSelectedWeek] = useState<number | null>(null);
  const first = weeks[0].week;
  const last = weeks[weeks.length - 1].week;
  const pageCount = Math.ceil(((last - first) / reportWeekMilliseconds + 1) / weeksPerPage);
  const page = Math.min(requestedPage, pageCount - 1);
  const windowEnd = last - page * weeksPerPage * reportWeekMilliseconds;
  const windowStart = Math.max(first, windowEnd - (weeksPerPage - 1) * reportWeekMilliseconds);
  const weekByDate = new Map(weeks.map(week => [week.week, week]));
  const visible = Array.from({ length: (windowEnd - windowStart) / reportWeekMilliseconds + 1 }, (_, index) => {
    const week = windowStart + index * reportWeekMilliseconds;
    return weekByDate.get(week) ?? { week, reported: 0, approved: 0, rejected: 0, underReview: 0 };
  });

  const rejectionWeeks = visible.filter(week => week.rejected > 0);
  const candidates = rejectionWeeks.length ? rejectionWeeks : visible;
  const active = visible.find(week => week.week === selectedWeek)
    ?? candidates.reduce((highest, week) => week.reported > highest.reported ? week : highest);
  const maximum = Math.max(...visible.map(week => week.reported));
  const targetStep = Math.max(1, maximum / 3);
  const magnitude = 10 ** Math.floor(Math.log10(targetStep));
  const step = ([1, 2, 2.5, 5, 10].find(value => value * magnitude >= targetStep) ?? 10) * magnitude;
  const interval = Math.ceil(step);
  const scale = 3.25 * interval;
  const levels = [3, 2, 1, 0].map(multiplier => multiplier * interval);
  const activeRange = day.formatRange(active.week, active.week + reportWeekMilliseconds - 86_400_000);

  return <section className="sa-weekly" aria-labelledby="seller-weekly-title">
    <header className="sa-weekly-head">
      <div>
        <h4 id="seller-weekly-title">Weekly Listing Progress</h4>
        <p>Current Outcomes by Submission Week</p>
      </div>
      <label className="sa-picker">
        <span>Inspect Week</span>
        <select aria-label="Inspect week" value={active.week} onChange={event => setSelectedWeek(Number(event.target.value))}>
          {visible.map(week => <option key={week.week} value={week.week}>{day.format(week.week)}</option>)}
        </select>
      </label>
    </header>
    {pageCount > 1 && <div className="sa-page-controls" role="group" aria-label="Weekly chart date range">
      <button type="button" disabled={page === pageCount - 1} onClick={() => setRequestedPage(page + 1)}>Older Weeks</button>
      <span>{day.formatRange(windowStart, windowEnd + reportWeekMilliseconds - 86_400_000)}</span>
      <button type="button" disabled={page === 0} onClick={() => setRequestedPage(page - 1)}>Newer Weeks</button>
    </div>}
    <div className="sa-plot" role="group" aria-label="Reported listings by submission week"
      style={{ "--sa-week-count": visible.length } as CSSProperties}>
      <div className="sa-axis-title" aria-hidden="true">Listings</div>
      <div className="sa-y-labels" aria-hidden="true">
        {levels.map(value => <span key={value} style={{ bottom: (value / scale * 100) + "%" }}>{number.format(value)}</span>)}
      </div>
      <div className="sa-plot-area">
        <div className="sa-grid" aria-hidden="true">
          {levels.map(value => <i key={value} style={{ bottom: (value / scale * 100) + "%" }} />)}
        </div>
        <div className="sa-columns">
          {visible.map(week => <div key={week.week} className="sa-column" data-active={week.week === active.week}
            style={{ "--sa-bar-height": (week.reported / scale * 100) + "%" } as CSSProperties}>
            <div className="sa-stack" aria-hidden="true">
              {outcomes.map(outcome => week[outcome.key] > 0 && <span key={outcome.key} className="sa-segment" data-tone={outcome.tone}
                style={{ height: (week[outcome.key] / week.reported * 100) + "%" }} />)}
            </div>
            <span className="sa-marker" aria-hidden="true">{number.format(week.reported)}</span>
            <button type="button" aria-pressed={week.week === active.week}
              aria-label={"Week of " + day.format(week.week) + ", " + number.format(week.reported) + " reported listings"}
              onClick={() => setSelectedWeek(week.week)} />
          </div>)}
        </div>
      </div>
      <div className="sa-x-labels" aria-hidden="true">
        {visible.map(week => <span key={week.week} data-active={week.week === active.week}>{day.format(week.week)}</span>)}
      </div>
    </div>
    <div className="sa-inspection" aria-live="polite">
      <div className="sa-inspection-period"><strong>{activeRange}</strong><span>{number.format(active.reported)} reported</span></div>
      <dl>
        {outcomes.map(outcome => <div key={outcome.key} data-tone={outcome.tone}>
          <dt>{outcome.label}</dt><dd>{number.format(active[outcome.key])}</dd>
        </div>)}
      </dl>
    </div>
    {undated > 0 && <p className="sa-note">
      {number.format(undated)} {undated === 1 ? "listing is" : "listings are"} included in the overall totals only because the submission date is unavailable.
    </p>}
  </section>;
}

export function FakeSellerOverview({ cases, year, recordedDates, canViewWeeklyListingProgress }: {
  cases: readonly FakeSellerHistoryCase[]; year: string; recordedDates?: string; canViewWeeklyListingProgress: boolean;
}) {
  const progress = canViewWeeklyListingProgress ? reportListingProgress(cases) : null;
  const totals = canViewWeeklyListingProgress ? progress?.totals : reportListingTotals(cases);
  const emptyMessage = !totals ? "Listing totals are unavailable."
    : cases.length === 0 ? "No cases in this view." : "No reported listings in this view.";
  const { byStatus, submitted, approvedOrPartial } = reportCaseOutcomeCounts(cases);
  const sellers = reportSellerCoverage(cases);
  const sellerNote = sellers.source === "case" ? "Seller Count Reported by Shopee"
    : sellers.source === "verified" ? "Minimum Verified Unique Shops" : "Unique Shopee Shops";
  const unknownCases = submitted - brandIpStatuses.reduce((total, label) => total + (byStatus.get(label) ?? 0), 0);
  const caseRate = submitted && !unknownCases ? share.format(approvedOrPartial / submitted) : "—";

  return <section className="seller-overview" aria-labelledby="seller-overview-title">
    <header className="seller-insights">
      <h3 id="seller-overview-title">Enforcement Overview · {year}</h3>
      {recordedDates && <p className="seller-overview-coverage">Available Records · {recordedDates}</p>}
    </header>
    <div className="seller-overview-panel">
      <dl className="seller-overview-metrics">
        <div className="seller-overview-metric seller-overview-fake-sellers">
          <dt>No of Fake Sellers</dt>
          <dd><strong>{number.format(sellers.count)}</strong><small>{sellerNote}</small>
            {sellers.source === "verified" && <small>
              {number.format(sellers.incompleteCases)} {sellers.incompleteCases === 1 ? "Case" : "Cases"} Missing Shop IDs
            </small>}
          </dd>
        </div>
        <div className="seller-overview-metric">
          <dt>Cases Submitted</dt>
          <dd><strong>{number.format(submitted)}</strong></dd>
        </div>
        <div className="seller-overview-metric">
          <dt>Case Success Rate</dt>
          <dd><strong>{caseRate}</strong>
            {submitted > 0 && <small>{unknownCases ? "Some Case Outcomes Are Unavailable"
              : number.format(approvedOrPartial) + " of " + number.format(submitted) + " Approved or Partially Approved"}</small>}
          </dd>
        </div>
      </dl>
      {canViewWeeklyListingProgress && !totals?.reported
        ? <p className="sa-empty" role="status">{emptyMessage}</p>
        : <div className="sa-layout">
          {totals?.reported ? <ListingOutcomes totals={totals} /> : <p className="sa-empty" role="status">{emptyMessage}</p>}
          {!canViewWeeklyListingProgress
            ? <section className="sa-weekly sa-weekly-maintenance" aria-labelledby="seller-weekly-title">
              <h4 id="seller-weekly-title">Weekly Listing Progress</h4>
              <p className="sa-maintenance-state">Under Maintenance</p>
            </section>
            : progress?.weeks.some(week => week.reported > 0)
              ? <WeeklyListingProgress weeks={progress.weeks} undated={progress.undated.reported} />
              : <section className="sa-weekly" aria-labelledby="seller-weekly-title">
                <h4 id="seller-weekly-title">Weekly Listing Progress</h4>
                <p className="sa-note">Submission dates are unavailable for these listings.</p>
              </section>}
        </div>}
    </div>
  </section>;
}
