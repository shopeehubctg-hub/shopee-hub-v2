import { isMarket, marketDate, marketMoney, type MarketCode } from "./markets";
import type { PackageItem } from "./package-control";
import { effectivePackagePrice, normalPeriodAmounts, readNormalMonthlyRule } from "./pricing-periods";
import { activeRecurringEvent, recurringEventLabels } from "./recurring-campaign";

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

type CatalogPeriod = typeof packagePriceColumns[number]["key"];
type CatalogTerm = { label: string; window: string; periods: CatalogPeriod[] };
type CatalogBand = { original: number; selling: number; terms: CatalogTerm[] };

export function catalogDateRange(from: string, to: string | null | undefined) {
  const date = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? `${value.slice(8,10)}/${value.slice(5,7)}/${value.slice(0,4)}` : value;
  if (!from) return "Dates not recorded";
  if (from === to) return date(from);
  return `${date(from)} – ${to ? date(to) : to === null ? "Ongoing" : "End date not recorded"}`;
}

export function catalogPriceBands(item: PackageItem, market: MarketCode) {
  const bands = new Map<string,CatalogBand>();
  const add = (original:number,selling:number,label:string,window:string,periods:CatalogPeriod[]) => {
    if (!Number.isFinite(original) || !Number.isFinite(selling) || original <= 0 || selling <= 0) return;
    const key = `${original}:${selling}`;
    const band = bands.get(key) ?? {original,selling,terms:[]};
    if (!band.terms.some(term=>term.label===label && term.window===window)) band.terms.push({label,window,periods});
    bands.set(key,band);
  };
  const schedules = (item.priceSchedules ?? [])
    .filter(line=>line.market===market)
    .sort((a,b)=>Number(a.priceType==="campaign")-Number(b.priceType==="campaign")
      || a.effectiveFrom.localeCompare(b.effectiveFrom));
  const [early,late] = normalPeriodAmounts(readNormalMonthlyRule(item.calculatorSettings),market);
  for (const line of schedules) {
    const window = catalogDateRange(line.effectiveFrom,line.effectiveTo);
    if (line.priceType === "non_campaign") {
      if (early && late && (early.sellingPrice!==late.sellingPrice || early.originalPrice!==late.originalPrice)) {
        add(early.originalPrice,early.sellingPrice,"Early Month",window,["early"]);
        add(late.originalPrice,late.sellingPrice,"Month End",window,["late"]);
      } else {
        add(early?.originalPrice??line.originalPrice,early?.sellingPrice??line.sellingPrice,"Normal",window,["early","late"]);
      }
    } else if (!item.recurringCampaign) {
      add(line.originalPrice,line.sellingPrice,"Campaign",window,["campaign"]);
    }
  }
  for (const event of item.recurringCampaign?.events ?? []) {
    const price = event.prices[market];
    if (!price) continue;
    const label = recurringEventLabels[event.id];
    const window = event.id==="dday"
      ? `${event.startOffset??0} to +${event.endOffset??0} days from Double Day`
      : `Day ${event.startDay??1}–${event.endDay??31} monthly`;
    add(price.originalPrice,price.sellingPrice,label,window,["campaign"]);
  }
  if (!bands.size && !item.priceSchedules?.length && item.market === market) {
    add(item.originalPrice/100,item.sellingPrice/100,"Normal",catalogDateRange(item.effectiveFrom,item.effectiveTo),["early","late"]);
  }
  return [...bands.values()];
}
