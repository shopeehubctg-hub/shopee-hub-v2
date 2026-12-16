import {monthlyDDayLeadInPrices} from "./package-dday";
import { marketToday, packageLifecycleStatus } from "./package-lifecycle";
import { MARKET_CODES, MARKET_CONFIG, priceMarket, type MarketCode } from "./markets";
import { normalPeriodAmounts, readNormalMonthlyRule } from "./pricing-periods";
import { readRecurringCampaign, recurringEventLabels, recurringEventWindow } from "./recurring-campaign";

type SavedPrice = {
  market: string;
  currency: string;
  priceType: string;
  promotionType?: string;
  originalPrice: number;
  sellingPrice: number;
  effectiveFrom: string;
  effectiveTo: string | null;
};

export type ActiveListingPackage = {
  store: string;
  name: string;
  version: number;
  settings: Record<string, unknown> | null;
  prices: SavedPrice[];
  listings: { platform: string; sku: string }[];
};

export type ActiveListingRow = {
  store: string;
  market: MarketCode;
  platform: string;
  sku: string;
  packageName: string;
  version: number;
  currency: string;
  originalPrice: PriceCell;
  earlyMonthDisc: PriceCell;
  campaignDisc: PriceCell;
  monthEndDisc: PriceCell;
  start: string;
  end: string | null;
  asOf: string;
};

type PriceCell = number | string | null;
type PriceWindow = { from: string; to: string | null };
type PeriodPrice = PriceWindow & { label: string; original: number; selling: number | null };

function overlap(a: PriceWindow, b: PriceWindow): PriceWindow | null {
  const from = a.from > b.from ? a.from : b.from;
  const to = a.to && b.to ? (a.to < b.to ? a.to : b.to) : a.to ?? b.to;
  return to && from > to ? null : { from, to };
}

function priceWindow(price: SavedPrice, ongoing: boolean): PriceWindow {
  return { from: price.effectiveFrom, to: price.effectiveTo ?? (ongoing ? null : price.effectiveFrom) };
}

function dateLabel({ from, to }: PriceWindow): string {
  return !to || from === to ? from : from + "–" + to.slice(-2);
}

function priceCell(prices: PeriodPrice[], field: "original" | "selling"): PriceCell {
  const labeled = prices.flatMap(price => {
    const amount = price[field];
    return amount === null ? [] : [{ label: price.label, amount }];
  });
  const values = new Set(labeled.map(price => price.amount));
  if (values.size <= 1) return values.values().next().value ?? null;
  return [...new Set(labeled.map(price => price.label + " " + price.amount.toFixed(2)))].join("\n");
}

function pricesForMonth(
  schedules: SavedPrice[],
  normal: SavedPrice[],
  settings: ActiveListingPackage["settings"],
  market: MarketCode,
  date: string,
) {
  const month = date.slice(0, 7);
  const [year, monthNumber] = month.split("-").map(Number);
  const monthEnd = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const wholeMonth = { from: month + "-01", to: month + "-" + monthEnd };
  const ongoing = settings?._longTermLifecycle === true;
  const split = settings?._pricingMode === "split_normal";
  let normalAmounts: ReturnType<typeof normalPeriodAmounts> = [];
  if (split) {
    try { normalAmounts = normalPeriodAmounts(readNormalMonthlyRule(settings), market); }
    catch { /* An unreadable saved split rule does not supply a period rate. */ }
  }

  function normalRates(window: PriceWindow, half: number, label: string): PeriodPrice[] {
    const rate = normalAmounts[half];
    return normal.flatMap(price => {
      const interval = overlap(priceWindow(price, ongoing), window);
      if (!interval) return [];
      return [{ ...interval, label: label + " " + dateLabel(interval),
        original: rate?.originalPrice ?? price.originalPrice / 100,
        selling: split ? rate?.sellingPrice ?? null : price.sellingPrice / 100 }];
    });
  }

  const early = normalRates({ from: wholeMonth.from, to: month + "-15" }, 0, "Early Month");
  const late = normalRates({ from: month + "-16", to: wholeMonth.to }, 1, "Month End");
  const recurringSettings = settings?._recurringCampaign;
  const recurring = readRecurringCampaign(recurringSettings, [market]);
  const dated = schedules.filter(price => price.priceType === "campaign");
  const datedRates = dated.map(price => ({ ...priceWindow(price, ongoing), label: "Campaign",
    original: price.originalPrice / 100, selling: price.sellingPrice / 100 }));
  const recurringRates = recurring?.events.flatMap(event => {
    const value = event.prices[market];
    const interval = overlap(recurringEventWindow(month, event), { from: recurring.startDate, to: recurring.endDate });
    return value && interval ? [{ ...interval, label: recurringEventLabels[event.id],
      original: value.originalPrice, selling: value.sellingPrice }] : [];
  }) ?? [];

  const eligible = (normal.length ? normal : dated).map(price => priceWindow(price, ongoing));
  const leadIns=monthlyDDayLeadInPrices(schedules,settings?._monthlyDDayLeadIns);
  const candidates = recurringSettings == null ? datedRates : recurringRates;
  const campaign = candidates.flatMap(candidate => {
    const withinMonth = overlap(candidate, wholeMonth);
    if(!withinMonth)return [];
    const confirmed=leadIns.some(price=>price.effectiveFrom===candidate.from&&price.effectiveTo===candidate.to);
    const availability=confirmed?[withinMonth]:eligible;
    return availability.flatMap(available => {
      const interval = overlap(withinMonth, available);
      return interval ? [{ ...candidate, ...interval, label: candidate.label + " " + dateLabel(interval) }] : [];
    });
  }).sort((a, b) => a.from.localeCompare(b.from) || a.label.localeCompare(b.label));

  return {
    originalPrice: priceCell([...early, ...campaign, ...late], "original"),
    earlyMonthDisc: priceCell(early, "selling"),
    campaignDisc: priceCell(campaign, "selling"),
    monthEndDisc: priceCell(late, "selling"),
  };
}

export function activeListingRows(packages: ActiveListingPackage[], now: Date): ActiveListingRow[] {
  const marketDates = new Map(MARKET_CODES.map(market => [market, marketToday(market, now)]));
  const rows: ActiveListingRow[] = [];

  for (const item of packages) {
    if (item.settings?._packageEnded === true || !item.listings.length) continue;
    const prices = item.prices.map(price => ({ ...price, market: priceMarket(price.market, price.currency) }));
    const markets = [...new Set(prices.map(price => price.market))];

    for (const market of markets) {
      const date = marketDates.get(market)!;
      const schedules = prices.filter(price => price.market === market);
      const normalSchedules = schedules.filter(price => price.priceType === "non_campaign");
      const active = (price: SavedPrice) => packageLifecycleStatus([price], item.settings, date) === "active";
      const availability = (normalSchedules.length ? normalSchedules : schedules).find(active)??
        monthlyDDayLeadInPrices(schedules,item.settings?._monthlyDDayLeadIns).find(active);
      if (!availability) continue;

      const periodPrices = pricesForMonth(schedules, normalSchedules, item.settings, market, date);
      const { to: end } = priceWindow(availability, item.settings?._longTermLifecycle === true);

      for (const listing of item.listings) {
        if (!listing.sku.trim()) continue;
        rows.push({
          store: item.store, market, platform: listing.platform, sku: listing.sku, packageName: item.name,
          version: item.version, currency: MARKET_CONFIG[market].currency, ...periodPrices,
          start: availability.effectiveFrom, end, asOf: date,
        });
      }
    }
  }
  return rows.sort((a, b) => a.store.localeCompare(b.store, "en") || a.market.localeCompare(b.market) ||
    a.platform.localeCompare(b.platform) || a.sku.localeCompare(b.sku, "en", { numeric: true }));
}
