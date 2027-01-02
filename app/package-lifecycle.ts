import {marketDate,type MarketCode} from './markets';
import {monthlyDDayLeadInPrices} from './package-dday';
type PricePeriod = {
  priceType: string;
  market?: string | null;
  currency?: string | null;
  promotionType?: string | null;
  effectiveFrom: string;
  effectiveTo: string | null;
};

export function marketToday(market:MarketCode='MY',now=new Date()){return marketDate(market,now);}

export function packageLifecycleStatus(
  prices: PricePeriod[], settings: Record<string, unknown> | null | undefined, today: string,
) {
  // A manual stop takes effect immediately, even though its displayed end date
  // includes today. Normal date-based expiry still runs through the end date.
  if (settings?._packageEnded === true) return "expired" as const;
  // A confirmed D-Day can start the package early. The Normal end still owns expiry.
  const normalPeriods = prices.filter(price => price.priceType === "non_campaign");
  const periods = normalPeriods.length
    ? [...normalPeriods,...monthlyDDayLeadInPrices(prices,settings?._monthlyDDayLeadIns,true)]
    : prices;
  const isLongTerm = settings?._longTermLifecycle === true;
  const end = (period: PricePeriod) => period.effectiveTo ?? (isLongTerm ? null : period.effectiveFrom);
  if (periods.some(period => period.effectiveFrom <= today && (end(period) === null || end(period)! >= today))) return "active" as const;
  if (periods.some(period => period.effectiveFrom > today)) return "scheduled" as const;
  return "expired" as const;
}

export const expiredPackageMessage =
  "This package has expired or ended. Create a new package with a new Listing SKU.";

export function publishedPackageIsExpired(
  status: string, prices: PricePeriod[], settings: Record<string, unknown> | null | undefined, today: string,
) {
  if (status === "expired" || settings?._packageEnded === true) return true;
  return status !== "draft" && status !== "review" && packageLifecycleStatus(prices, settings, today) === "expired";
}
