import { monthlyDDayLeadInPrices, savedMonthlyDDayAnchor } from "./package-dday";
import { priceMarket } from "./markets";
import { packageLifecycleStatus } from "./package-lifecycle";
import { offsetCampaignDate, uncoveredCampaignDates } from "./package-period-bounds";
import { monthRange } from "./package-batch-model";
import { applyRestoreCampaignChoices } from "./package-restore-campaign";

type DateRange = { effectiveFrom: string; effectiveTo: string | null };
type MonthlyExtension = { market: string; from: string; to: string };
export type RestoreDraft = {
  expiredVersion: number; sourceVersion: number; datesSet: boolean; publishingAt?: string;
  monthlyExtensions?: MonthlyExtension[];
};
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

export function canExpirePackageDraft(role: unknown) {
  return role === "customer" || canRestorePackage(role);
}

export const packageRestoreBatchLimit = 30;

export function draftExpiredVersion(settings: Record<string, unknown> | null | undefined) {
  const version = settings?._packageDraftExpired;
  return typeof version === "number" && Number.isSafeInteger(version) && version > 0 ? version : null;
}

export function draftImageSourceIds(settings: Record<string, unknown> | null | undefined): string[] {
  const ids = settings?._packageDraftImageVersions;
  return Array.isArray(ids) ? ids.filter((id):id is string=>typeof id==="string"&&id.length>0) : [];
}

export function draftPublicationClaim(settings: Record<string, unknown> | null | undefined) {
  const date = settings?._packageDraftPublishingAt;
  return typeof date==="string" ? date : undefined;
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

export function finalRestoreNormalPeriods<T extends {
  id?: string; market: string; currency?: string; priceType: string; effectiveFrom: string;
}>(periods: T[]) {
  const lastByMarket = new Map<string,T>();
  for (const row of periods) {
    if (row.priceType !== "non_campaign") continue;
    const market = priceMarket(row.market,row.currency);
    const previous = lastByMarket.get(market);
    if (!previous || row.effectiveFrom > previous.effectiveFrom) lastByMarket.set(market,row);
  }
  return new Set([...lastByMarket.values()].map(row => row.id));
}

export function normalPeriodsBeforeOngoing<T extends DateRange & { market: string; currency?: string; priceType: string }>(rows: T[]) {
  const ongoing = new Set(rows.filter(row => row.priceType === "non_campaign" && row.effectiveTo === null)
    .map(row => priceMarket(row.market,row.currency)));
  return rows.filter(row => row.priceType === "non_campaign" && row.effectiveTo !== null && ongoing.has(priceMarket(row.market,row.currency)));
}

// Present generated month rows as one editable window while the draft is open.
export function restoredEditorPeriods<T extends SavedPeriod>(rows: T[], draft: RestoreDraft): T[] {
  if (!draft.monthlyExtensions?.length) return rows;
  return rows.flatMap(row => {
    if (row.priceType !== "non_campaign" || row.promotionType !== "monthly") return [row];
    const extension = draft.monthlyExtensions?.find(({market,from,to}) =>
      market === priceMarket(row.market,row.currency) && row.effectiveFrom >= from && row.effectiveFrom <= to);
    if (!extension) return [row];
    return row.effectiveFrom === extension.from ? [{...row,effectiveTo:extension.to}] : [];
  });
}

/** The draft owns the amounts. Only dates and the optional move to Long Term are editable. */
export function replaceRestoreDates<T extends SavedPeriod & { originalPrice:number; sellingPrice:number }>(
  saved: T[], input: unknown, today: string, settings: Record<string, unknown> | null, setLongTerm: boolean, campaignChoices:unknown,
): { rows: T[]; effectiveTo: string | null; settings: Record<string, unknown>; monthlyExtensions: MonthlyExtension[] } {
  if (!saved.length || !Array.isArray(input) || input.length !== saved.length)
    throw Error("Set dates for every saved price period.");
  const byId = new Map<string, DateRange>();
  for (const value of input) {
    if (!value || typeof value.id !== "string" || byId.has(value.id)
      || !validDate(value.effectiveFrom)
      || value.effectiveTo !== null && (!validDate(value.effectiveTo) || value.effectiveTo < value.effectiveFrom))
      throw Error("Enter valid dates. An end date can be on or after its start.");
    byId.set(value.id,{effectiveFrom:value.effectiveFrom,effectiveTo:value.effectiveTo});
  }
  const finalNormalIds = finalRestoreNormalPeriods(saved);
  const sharedDates = new Map<string,string>();
  const dated = saved.map(row => {
    const dates = byId.get(row.id);
    const convert = setLongTerm && finalNormalIds.has(row.id);
    if (!dates || (row.effectiveTo === null || convert) !== (dates.effectiveTo === null))
      throw Error("Keep the original selling schedule type and update its dates.");
    if (row.priceType === "non_campaign" && dates.effectiveFrom !== row.effectiveFrom)
      throw Error("Keep the original Normal start date.");
    if (row.priceType === "campaign" && dates.effectiveFrom !== row.effectiveFrom && dates.effectiveFrom < today)
      throw Error("A new Campaign start date must be today or later.");
    if (row.priceType === "campaign" && row.promotionType === "monthly" && dates.effectiveTo
      && (dates.effectiveFrom !== row.effectiveFrom || dates.effectiveTo !== row.effectiveTo)
      && dates.effectiveFrom.slice(0,7) !== dates.effectiveTo.slice(0,7))
      throw Error("Keep each Monthly Campaign period within one calendar month.");
    const original = JSON.stringify([row.priceType,row.effectiveFrom,row.effectiveTo,convert]);
    const replacement = JSON.stringify([dates.effectiveFrom,dates.effectiveTo]);
    if (sharedDates.has(original) && sharedDates.get(original) !== replacement)
      throw Error("Keep shared selling dates the same across markets.");
    sharedDates.set(original,replacement);
    return { ...row, ...dates, promotionType:convert ? "custom" as const : row.promotionType };
  });
  if (Array.isArray(campaignChoices) && campaignChoices.length &&
    (settings?._recurringCampaign || settings?._samePricing===true || settings?._pricingMode==="uniform"))
    throw Error("Keep the saved Campaign schedule for this pricing mode.");
  const rows = applyRestoreCampaignChoices(dated,saved,campaignChoices,today);
  const marketKey = (row: T) => priceMarket(row.market,row.currency);
  const normal = rows.filter(row => row.priceType === "non_campaign");
  const campaign = rows.filter(row => row.priceType === "campaign");
  const monthlyExtensions: MonthlyExtension[] = [];
  const savedRows = rows.flatMap(row => {
    const {effectiveFrom:from,effectiveTo:to} = row;
    if (row.priceType !== "non_campaign" || row.promotionType !== "monthly" || !to || from.slice(0,7) === to.slice(0,7)) return [row];
    const pieces: T[] = [];
    let start = from;
    while (start <= to) {
      if (pieces.length === 120) throw Error("Use Long-term for selling dates spanning more than 120 months.");
      const monthEnd = monthRange(start.slice(0,7)).to;
      const end: string = monthEnd < to ? monthEnd : to;
      pieces.push({...row,effectiveFrom:start,effectiveTo:end});
      if (end === to) break;
      start = offsetCampaignDate(end,1);
    }
    monthlyExtensions.push({market:marketKey(row),from,to});
    return pieces;
  });
  const previouslyConfirmed = new Map(monthlyDDayLeadInPrices(saved,settings?._monthlyDDayLeadIns,true)
    .map(row => [row.id,row]));
  const leadIns = new Set(monthlyDDayLeadInPrices(savedRows,settings?._monthlyDDayLeadIns,true).filter(row => {
    const previous = previouslyConfirmed.get(row.id);
    return previous?.effectiveFrom === row.effectiveFrom && previous.effectiveTo === row.effectiveTo;
  }));
  for (const market of new Set(rows.map(marketKey))) {
    const marketNormal = normal.filter(row => marketKey(row) === market);
    if (!marketNormal.some(row => (row.effectiveTo ?? (setLongTerm || settings?._longTermLifecycle === true ? openEnd : row.effectiveFrom)) >= today))
      throw Error(`${market}: extend the Normal selling dates through today or later, or set the package as Long-term.`);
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
    ...(setLongTerm ? {_longTermLifecycle:true} : {}),
  };
  const recurring = settings?._recurringCampaign as { startDate: string; endDate: string | null } | null | undefined;
  if (recurring) {
    const first = campaign[0];
    if (!first || campaign.some(row => row.effectiveFrom !== first.effectiveFrom || row.effectiveTo !== first.effectiveTo))
      throw Error("Use the same recurring Campaign dates for all selling markets.");
    Object.assign(nextSettings,{_recurringCampaign:{...recurring,startDate:first.effectiveFrom,endDate:first.effectiveTo}});
  }
  return {
    rows:savedRows,
    effectiveTo:normal.some(row => row.effectiveTo === null) ? null : normal.map(row => row.effectiveTo!).sort().at(-1)!,
    settings:nextSettings,
    monthlyExtensions,
  };
}
