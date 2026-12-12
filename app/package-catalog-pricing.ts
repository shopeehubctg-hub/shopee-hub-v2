import { isMarket, marketDate, marketMoney, type MarketCode } from "./markets";
import type { PackageItem } from "./package-control";
import { effectivePackagePrice, normalPeriodAmounts, readNormalMonthlyRule } from "./pricing-periods";
import { activeRecurringEvent } from "./recurring-campaign";

export const packagePriceColumns = [
  { label: "Original Price", key: "original" },
  { label: "Early Month", key: "early" },
  { label: "Campaign", key: "campaign" },
  { label: "Month End", key: "late" },
] as const;

type DisplayPrice = number | "Varies" | null;

function singlePrice(values: number[]): DisplayPrice {
  const valid = new Set(values.filter(value => Number.isFinite(value) && value > 0));
  if (valid.size > 1) return "Varies";
  return valid.values().next().value ?? null;
}

export function catalogPriceText(value: DisplayPrice, market: MarketCode) {
  return typeof value === "number" ? marketMoney(value, market) : value ?? "—";
}

export function catalogPrices(item: PackageItem, market: MarketCode) {
  const schedules = item.priceSchedules?.filter(line => line.market === market) ?? [];
  const normal = schedules.filter(line => line.priceType === "non_campaign");
  const datedCampaigns = schedules.filter(line => line.priceType === "campaign");
  const rule = readNormalMonthlyRule(item.calculatorSettings);
  const halves = normalPeriodAmounts(rule, market);
  const recurring = item.recurringCampaign?.events.flatMap(event => {
    const price = event.prices[market];
    return price ? [price] : [];
  }) ?? [];
  const campaign = item.recurringCampaign ? recurring : datedCampaigns;
  const legacy = !item.priceSchedules?.length && !item.recurringCampaign && item.market === market;
  const normalSelling = singlePrice(legacy ? [item.sellingPrice / 100] : normal.map(line => line.sellingPrice));
  const uniform = item.calculatorSettings?._pricingMode === "uniform";
  return {
    original: singlePrice(legacy ? [item.originalPrice / 100] : [...normal, ...campaign].map(line => line.originalPrice)),
    early: halves[0]?.sellingPrice ?? normalSelling,
    late: halves[1]?.sellingPrice ?? normalSelling,
    campaign: campaign.length ? singlePrice(campaign.map(line => line.sellingPrice)) : uniform ? normalSelling : null,
  };
}

export function catalogFeaturedPrice(item: PackageItem, market?: MarketCode) {
  if (!market || !isMarket(market)) return null;
  const prices = catalogPrices(item, market);
  const today = marketDate(market);
  const validDate = (line: {effectiveFrom: string; effectiveTo: string | null}) =>
    line.effectiveFrom <= today && (line.effectiveTo === null || today <= line.effectiveTo);
  const schedules = item.priceSchedules ?? [];
  if (item.status === "active") {
    const recurring = item.recurringCampaign && activeRecurringEvent(item.recurringCampaign, today)?.prices[market];
    const dated = !item.recurringCampaign && schedules.find(line => line.market === market && line.priceType === "campaign" && validDate(line));
    const effective = recurring || dated || effectivePackagePrice(schedules, item.calculatorSettings, today, market);
    if (effective && effective.sellingPrice > 0) return { market, value: effective.sellingPrice, label: recurring || dated ? "Campaign" : "Current price" };
    if (!schedules.length && item.market === market && item.sellingPrice > 0) {
      return { market, value: item.sellingPrice / 100, label: item.currentPriceLabel || "Current price" };
    }
  }
  const option = [prices.early, prices.late, prices.campaign].find(value => typeof value === "number");
  return option === undefined ? null : { market, value: option, label: "Configured price" };
}
