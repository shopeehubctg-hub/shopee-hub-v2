import { type MarketCode } from "./markets";
import type { PackageItem } from "./package-control";
import { normalPeriodAmounts, readNormalMonthlyRule } from "./pricing-periods";
import { recurringEventLabels } from "./recurring-campaign";

export const packagePriceColumns = [
  { label: "Original Price", key: "original" },
  { label: "Early Month", key: "early" },
  { label: "Campaign", key: "campaign" },
  { label: "Month End", key: "late" },
] as const;

function distinctPrices(values: number[]): number[] {
  return [...new Set(values.filter(value => Number.isFinite(value) && value > 0))].sort((a,b)=>a-b);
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
  const normalSelling = distinctPrices(legacy ? [item.sellingPrice / 100] : normal.map(line => line.sellingPrice));
  const uniform = item.calculatorSettings?._pricingMode === "uniform";
  return {
    original: distinctPrices(legacy ? [item.originalPrice / 100] : [...normal, ...campaign, ...halves].map(line => line.originalPrice)),
    early: halves[0] ? distinctPrices([halves[0].sellingPrice]) : normalSelling,
    late: halves[1] ? distinctPrices([halves[1].sellingPrice]) : normalSelling,
    campaign: campaign.length ? distinctPrices(campaign.map(line => line.sellingPrice)) : uniform ? normalSelling : [],
  };
}

type CatalogPeriod = typeof packagePriceColumns[number]["key"];
type CatalogTerm = { label: string; window: string; periods: CatalogPeriod[] };
type CatalogBand = { original: number; selling: number; terms: CatalogTerm[] };

const shortDate = new Intl.DateTimeFormat("en-GB", {day:"numeric", month:"short", year:"numeric", timeZone:"UTC"});
const dayAndMonth = new Intl.DateTimeFormat("en-GB", {day:"numeric", month:"short", timeZone:"UTC"});

export function catalogDateRange(from: string, to: string | null | undefined) {
  if (!from) return "Dates not recorded";
  const first = new Date(from + "T00:00:00Z");
  const last = to ? new Date(to + "T00:00:00Z") : null;
  if (!Number.isFinite(first.getTime()) || last && !Number.isFinite(last.getTime())) {
    return to && from !== to ? `${from} – ${to}` : from;
  }
  if (from === to) return shortDate.format(first);
  if (to === null) return `From ${shortDate.format(first)}`;
  if (!to || !last) return `${shortDate.format(first)} · End date not recorded`;
  const start = from.slice(0,7) === to.slice(0,7) ? String(first.getUTCDate())
    : from.slice(0,4) === to.slice(0,4) ? dayAndMonth.format(first) : shortDate.format(first);
  return `${start}–${shortDate.format(last)}`;
}

function splitNormalWindow(from: string, to: string | null, late: boolean) {
  if (to === null) return "";
  const month = from.slice(0,7);
  if (!to || month !== to.slice(0,7)) return catalogDateRange(from,to);
  const cutoff = month + "-16";
  if (late) return to < cutoff ? "" : catalogDateRange(from < cutoff ? cutoff : from,to);
  return from >= cutoff ? "" : catalogDateRange(from,to < cutoff ? to : month+"-15");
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
        add(early.originalPrice,early.sellingPrice,"Normal 1–15",splitNormalWindow(line.effectiveFrom,line.effectiveTo,false),["early"]);
        add(late.originalPrice,late.sellingPrice,"Normal 16–end",splitNormalWindow(line.effectiveFrom,line.effectiveTo,true),["late"]);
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
    const startOffset=event.startOffset??-2;
    const endOffset=event.endOffset??0;
    const window = event.id==="dday"
      ? startOffset===-3&&endOffset===0&&event.crossMonth ? "4 days through D-Day"
        : `${startOffset} to +${endOffset} days from D-Day`
      : `Day ${event.startDay??1}–${event.endDay??31} monthly`;
    add(price.originalPrice,price.sellingPrice,label,window,["campaign"]);
  }
  if (!bands.size && !item.priceSchedules?.length && item.market === market) {
    add(item.originalPrice/100,item.sellingPrice/100,"Normal",catalogDateRange(item.effectiveFrom,item.effectiveTo),["early","late"]);
  }
  return [...bands.values()];
}
