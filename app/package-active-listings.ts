import { marketToday, packageLifecycleStatus } from "./package-lifecycle";
import { MARKET_CODES, MARKET_CONFIG, priceMarket, type MarketCode } from "./markets";
import { resolvedNormalPrice } from "./pricing-periods";
import { activeRecurringEvent, readRecurringCampaign } from "./recurring-campaign";

type SavedPrice = {
  market: string;
  currency: string;
  priceType: string;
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
  originalPrice: number;
  sellingPrice: number;
  start: string;
  end: string | null;
  asOf: string;
};

export function activeListingRows(packages: ActiveListingPackage[], now: Date): ActiveListingRow[] {
  const marketDates = new Map(MARKET_CODES.map(market => [market, marketToday(market, now)]));
  const rows: ActiveListingRow[] = [];

  for (const item of packages) {
    if (item.settings?._packageEnded === true || !item.listings.length) continue;
    const prices = item.prices.map(price => ({ ...price, market: priceMarket(price.market, price.currency) }));
    const markets = [...new Set(prices.map(price => price.market))];
    const recurring = readRecurringCampaign(item.settings?._recurringCampaign, markets);

    for (const market of markets) {
      const date = marketDates.get(market)!;
      const schedules = prices.filter(price => price.market === market);
      const normalSchedules = schedules.filter(price => price.priceType === "non_campaign");
      const active = (price: SavedPrice) => packageLifecycleStatus([price], item.settings, date) === "active";
      const availability = (normalSchedules.length ? normalSchedules : schedules).find(active);
      if (!availability) continue;

      const eventPrice = recurring ? activeRecurringEvent(recurring, date)?.prices[market] : undefined;
      const campaignPrice = !recurring ? schedules.find(price => price.priceType === "campaign" && active(price)) : undefined;
      const savedPrice = campaignPrice ?? (normalSchedules.length
        ? resolvedNormalPrice(availability, date, item.settings, true)
        : availability);
      const originalPrice = eventPrice?.originalPrice ?? savedPrice.originalPrice / 100;
      const sellingPrice = eventPrice?.sellingPrice ?? savedPrice.sellingPrice / 100;
      const end = availability.effectiveTo ?? (item.settings?._longTermLifecycle === true ? null : availability.effectiveFrom);

      for (const listing of item.listings) {
        if (!listing.sku.trim()) continue;
        rows.push({
          store: item.store, market, platform: listing.platform, sku: listing.sku, packageName: item.name,
          version: item.version, currency: MARKET_CONFIG[market].currency, originalPrice, sellingPrice,
          start: availability.effectiveFrom, end, asOf: date,
        });
      }
    }
  }
  return rows.sort((a, b) => a.store.localeCompare(b.store, "en") || a.market.localeCompare(b.market) ||
    a.platform.localeCompare(b.platform) || a.sku.localeCompare(b.sku, "en", { numeric: true }));
}
