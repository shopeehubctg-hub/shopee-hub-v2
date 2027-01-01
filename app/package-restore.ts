import { monthlyDDayLeadInPrices, savedMonthlyDDayAnchor } from "./package-dday";
import { priceMarket } from "./markets";
import { packageLifecycleStatus } from "./package-lifecycle";
import { uncoveredCampaignDates } from "./package-period-bounds";

export type RestoreDraft = { expiredVersion: number; sourceVersion: number; datesSet: boolean; publishingAt?: string };
type DateRange = { effectiveFrom: string; effectiveTo: string | null };
type SavedPeriod = DateRange & {
  id: string;
  market: string;
  currency: string;
  priceType: "non_campaign" | "campaign";
  promotionType: "monthly" | "custom";
};

export function canRestorePackage(role: unknown) {
  return role === "superadmin" || role === "manager";
}

export function readRestoreDraft(settings: Record<string, unknown> | null | undefined): RestoreDraft | null {
  const value = settings?._packageRestore as RestoreDraft | undefined;
  return value && Number.isSafeInteger(value.expiredVersion) && Number.isSafeInteger(value.sourceVersion)
    && typeof value.datesSet === "boolean" ? value : null;
}

export function restoredDraftIsPublishing(draft: RestoreDraft, syncStatus: string) {
  const started = Date.parse(draft.publishingAt ?? "");
  return syncStatus === "pending" && Number.isFinite(started) && Date.now() - started < 90_000;
}

export function canEditRestoredDates(
  draft: RestoreDraft, syncStatus: string, rows: Pick<SavedPeriod,"priceType"|"effectiveFrom"|"effectiveTo"|"market"|"currency"|"promotionType">[],
  settings: Record<string, unknown> | null, today: string,
) {
  if (syncStatus === "not_sent") return true;
  return (syncStatus === "failed" || syncStatus === "pending" && !restoredDraftIsPublishing(draft,syncStatus))
    && packageLifecycleStatus(rows,settings,today) === "expired";
}

function validDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === value;
}

const openEnd = "9999-12-31";

/** The draft owns the amounts and schedule shape. A request supplies only replacement dates. */
export function replaceRestoreDates<T extends SavedPeriod>(
  saved: T[], input: unknown, today: string, settings: Record<string, unknown> | null,
): { rows: T[]; effectiveFrom: string; effectiveTo: string | null; settings: Record<string, unknown> } {
  if (!saved.length || !Array.isArray(input) || input.length !== saved.length)
    throw Error("Set dates for every saved price period.");
  const byId = new Map<string, DateRange>();
  for (const value of input) {
    if (!value || typeof value.id !== "string" || byId.has(value.id)
      || !validDate(value.effectiveFrom) || value.effectiveFrom < today
      || value.effectiveTo !== null && (!validDate(value.effectiveTo) || value.effectiveTo < value.effectiveFrom))
      throw Error("Every start date must be today or later. An end date can be on or after its start.");
    byId.set(value.id,{effectiveFrom:value.effectiveFrom,effectiveTo:value.effectiveTo});
  }
  const sharedDates = new Map<string,string>();
  const rows = saved.map(row => {
    const dates = byId.get(row.id);
    if (!dates || (row.effectiveTo === null) !== (dates.effectiveTo === null))
      throw Error("Keep the original selling schedule type and update its dates.");
    if (row.promotionType === "monthly" && dates.effectiveTo
      && dates.effectiveFrom.slice(0,7) !== dates.effectiveTo.slice(0,7))
      throw Error("Keep each Monthly price period within one calendar month.");
    const original = JSON.stringify([row.priceType,row.effectiveFrom,row.effectiveTo]);
    const replacement = JSON.stringify([dates.effectiveFrom,dates.effectiveTo]);
    if (sharedDates.has(original) && sharedDates.get(original) !== replacement)
      throw Error("Keep shared selling dates the same across markets.");
    sharedDates.set(original,replacement);
    return { ...row, ...dates };
  });
  const marketKey = (row: T) => priceMarket(row.market,row.currency);
  const normal = rows.filter(row => row.priceType === "non_campaign");
  const campaign = rows.filter(row => row.priceType === "campaign");
  const candidateMonths = [...new Set(campaign.map(savedMonthlyDDayAnchor).filter((month): month is string => !!month))];
  const leadIns = new Set(monthlyDDayLeadInPrices(rows,candidateMonths));
  for (const market of new Set(rows.map(marketKey))) {
    const marketNormal = normal.filter(row => marketKey(row) === market);
    if (!marketNormal.length) throw Error(`${market}: Normal selling dates are required.`);
    const marketCampaign = campaign.filter(row => marketKey(row) === market);
    for (const windows of [marketNormal,marketCampaign]) {
      windows.sort((a,b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
      if (windows.some((row,index) => index > 0 && (windows[index - 1].effectiveTo ?? openEnd) >= row.effectiveFrom))
        throw Error(`${market}: date ranges for the same price period cannot overlap.`);
    }
    const normalRanges = marketNormal.map(row => ({ ...row, effectiveTo:row.effectiveTo ?? openEnd }));
    if (marketCampaign.some(row => !leadIns.has(row)
      && uncoveredCampaignDates({effectiveFrom:row.effectiveFrom,effectiveTo:row.effectiveTo ?? openEnd},normalRanges).length > 0))
      throw Error(`${market}: Campaign dates must fall within the Normal selling dates.`);
  }
  const nextSettings = {
    ...settings,
    _monthlyDDayLeadIns: [...new Set([...leadIns].map(savedMonthlyDDayAnchor))],
  };
  const recurring = settings?._recurringCampaign as { startDate: string; endDate: string | null } | null | undefined;
  if (recurring) {
    const first = campaign[0];
    if (!first || campaign.some(row => row.effectiveFrom !== first.effectiveFrom || row.effectiveTo !== first.effectiveTo))
      throw Error("Use the same recurring Campaign dates for all selling markets.");
    Object.assign(nextSettings,{_recurringCampaign:{...recurring,startDate:first.effectiveFrom,endDate:first.effectiveTo}});
  }
  return {
    rows,
    effectiveFrom:[...rows].sort((a,b) => a.effectiveFrom.localeCompare(b.effectiveFrom))[0].effectiveFrom,
    effectiveTo:normal.some(row => row.effectiveTo === null) ? null : normal.map(row => row.effectiveTo!).sort().at(-1)!,
    settings:nextSettings,
  };
}
