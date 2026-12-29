import { brandIpStatuses } from "./brand-ip-case-import";
import { caseReportCounts, reportCaseOutcomeCounts, reportedShop,
  type FakeSellerHistoryCase, type ReportListingTotals } from "./fake-seller-history";

export type AnnualCaseObservation = {
  createdOn: string;
  status: string;
  reported: number | null;
  approved: number | null;
  rejected: number | null;
  shopIds: string[];
  shopIdsComplete: boolean;
};

export type CapturedCaseObservation = AnnualCaseObservation & {
  caseId: string;
  allocated: boolean;
  storeComponent: boolean;
};

export function combineCapturedCaseObservations(rows: readonly CapturedCaseObservation[]) {
  const cases = new Map<string, CapturedCaseObservation>();
  for (const row of rows) {
    if (!row.storeComponent) {
      cases.set(row.caseId, row);
      continue;
    }
    const previous = cases.get(row.caseId);
    // Scoped queries return disjoint store components for a case, or its complete parent.
    const reported = (previous?.reported ?? 0) + (row.reported ?? 0);
    const approved = (previous?.approved ?? 0) + (row.approved ?? 0);
    const rejected = (previous?.rejected ?? 0) + (row.rejected ?? 0);
    const status = approved === reported ? "Approved" : approved > 0 ? "Partially Approved"
      : rejected === reported ? "Rejected" : "Under Review";
    cases.set(row.caseId, {
      ...row, status, reported, approved, rejected,
      shopIds: [...new Set([...(previous?.shopIds ?? []), ...row.shopIds])],
      shopIdsComplete: (previous?.shopIdsComplete ?? true) && row.shopIdsComplete,
    });
  }
  return [...cases.values()];
}

export type AnnualSellerOverview = {
  year: string;
  first: string | null;
  last: string | null;
  observedOn: string;
  submitted: number;
  approvedOrPartial: number;
  unknownCases: number;
  missingListingsCases: number;
  sellers: { count: number; incompleteCases: number; source: "shops" | "verified" };
  totals: ReportListingTotals | null;
  weeks?: Array<ReportListingTotals & { week: number }>;
  sharedCases?: Array<{ caseId: string; reported: number }>;
};

export function existingAnnualObservations(
  cases: readonly FakeSellerHistoryCase[], year: string, capturedCaseIds: ReadonlySet<string>,
): AnnualCaseObservation[] {
  const alreadyCounted = new Set(capturedCaseIds);
  return cases.flatMap(item => {
    if (item.createdOn?.slice(0, 4) !== year || alreadyCounted.has(item.caseId)) return [];
    alreadyCounted.add(item.caseId);
    const counts = caseReportCounts(item);
    const shopIds = [...new Set(item.links.flatMap(link => {
      const shopId = reportedShop(link.url)?.id;
      return shopId ? [shopId] : [];
    }))];
    return [{
      createdOn: item.createdOn, status: item.status ?? "", reported: counts.listings,
      approved: counts.approved, rejected: counts.rejected, shopIds,
      shopIdsComplete: counts.listings === item.links.length && counts.sellers === shopIds.length,
    }];
  });
}

export function annualSellerOverview(
  rows: readonly AnnualCaseObservation[], year: string, observedOn: string, canViewWeeks: boolean,
): AnnualSellerOverview {
  const dates = rows.map(item => item.createdOn).sort();
  const { byStatus, submitted, approvedOrPartial } = reportCaseOutcomeCounts(rows);
  const totals = { reported: 0, approved: 0, rejected: 0, underReview: 0 };
  const byWeek = new Map<number, ReportListingTotals & { week: number }>();
  let missingListingsCases = 0;
  for (const { reported, approved, rejected, createdOn } of rows) {
    if (reported === null || approved === null || rejected === null) {
      missingListingsCases++;
      continue;
    }
    const underReview = reported - approved - rejected;
    totals.reported += reported;
    totals.approved += approved;
    totals.rejected += rejected;
    totals.underReview += underReview;
    if (canViewWeeks) {
      const date = new Date(createdOn + "T00:00:00Z");
      const week = date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7);
      const previous = byWeek.get(week);
      byWeek.set(week, {
        week, reported: (previous?.reported ?? 0) + reported, approved: (previous?.approved ?? 0) + approved,
        rejected: (previous?.rejected ?? 0) + rejected, underReview: (previous?.underReview ?? 0) + underReview,
      });
    }
  }
  const incompleteCases = rows.filter(row => !row.shopIdsComplete).length;
  return {
    year, first: dates[0] ?? null, last: dates.at(-1) ?? null, observedOn, submitted,
    approvedOrPartial,
    unknownCases: submitted - brandIpStatuses.reduce((sum, status) => sum + (byStatus.get(status) ?? 0), 0),
    missingListingsCases,
    sellers: {
      count: new Set(rows.flatMap(row => row.shopIds)).size,
      incompleteCases,
      source: incompleteCases ? "verified" : "shops",
    },
    totals: submitted && submitted === missingListingsCases ? null : totals,
    ...(canViewWeeks ? { weeks: [...byWeek.values()].sort((a, b) => a.week - b.week) } : {}),
  };
}
