import { isMarket, marketMoney, priceMarket, type MarketCode } from "../../markets";
import { normalPeriodAmounts, readNormalMonthlyRule, type NormalMonthlyRule } from "../../pricing-periods";
import { readRecurringCampaign, type RecurringCampaignRule } from "../../recurring-campaign";

export type OriginalPriceEdits = Partial<Record<MarketCode, number>>;

export function canAdjustOriginalPrice(role: unknown) {
  return role === "superadmin" || role === "manager";
}

export function readOriginalPriceEdits(input: unknown): OriginalPriceEdits {
  if (input === undefined) return {};
  if (!input || typeof input !== "object" || Array.isArray(input)) throw Error("Choose a saved selling market.");
  const result: OriginalPriceEdits = {};
  for (const [market, amount] of Object.entries(input)) {
    if (!isMarket(market)) throw Error("Choose a saved selling market.");
    const units = typeof amount === "string" && /^\d{1,8}(?:\.\d{1,2})?$/.test(amount) ? Number(amount) : NaN;
    if (!(units > 0 && units <= 10_000_000)) throw Error("Enter a positive Original Price with up to two decimal places.");
    result[market] = Math.round(units * 100);
  }
  return result;
}

type Price = { market: string; currency?: string; originalPrice: number; sellingPrice: number };
function editFor(edits: OriginalPriceEdits, market: string) {
  return isMarket(market) ? edits[market] : undefined;
}

export function applyOriginalPrices<T extends Price>(rows: T[], edits: OriginalPriceEdits): T[] {
  return rows.map(row => {
    const target = edits[priceMarket(row.market, row.currency)];
    return target === undefined ? row : { ...row, originalPrice: target };
  });
}

export function applyOriginalPriceRules(settings: Record<string, unknown> | null, edits: OriginalPriceEdits) {
  const normal = settings?._normalMonthlyRule as NormalMonthlyRule | null | undefined;
  const recurring = settings?._recurringCampaign as RecurringCampaignRule | null | undefined;
  const update = <T extends {originalPrice: number}>(market: string, price: T): T => {
    const amount = editFor(edits, market);
    return amount === undefined || !price ? price : { ...price, originalPrice: amount / 100 };
  };
  return {
    ...settings,
    ...(normal?.prices && typeof normal.prices === "object" ? { _normalMonthlyRule: {
      ...normal, prices: Object.fromEntries(Object.entries(normal.prices).map(([market, pair]) => [
        market, pair ? { ...pair, early: update(market, pair.early), late: update(market, pair.late) } : pair,
      ])),
    } } : {}),
    ...(Array.isArray(recurring?.events) ? { _recurringCampaign: {
      ...recurring, events: recurring.events.map(event => event?.prices && typeof event.prices === "object" ? {
        ...event, prices: Object.fromEntries(Object.entries(event.prices).map(([market, price]) => [market, update(market, price!)])),
      } : event),
    } } : {}),
  };
}

export function originalPriceEditSummary(rows: Price[], settings: Record<string, unknown> | null, edits: OriginalPriceEdits) {
  const markets = [...new Set(rows.map(row => priceMarket(row.market, row.currency)))];
  const normal = readNormalMonthlyRule(settings);
  const recurring = readRecurringCampaign(settings?._recurringCampaign, markets);
  if (settings?._recurringCampaign != null && !recurring) throw Error("The saved recurring Campaign prices could not be verified.");
  return Object.entries(edits).map(([market, amount]) => {
    if (!isMarket(market) || !markets.includes(market)) throw Error("Choose a saved selling market.");
    const saved = rows.filter(row => priceMarket(row.market, row.currency) === market);
    const mirrored = [...normalPeriodAmounts(normal, market), ...(recurring?.events ?? []).flatMap(event => {
      const price = event.prices[market];
      return price ? [price] : [];
    })];
    const floor = Math.max(...saved.map(row => row.sellingPrice), ...mirrored.map(price => Math.round(price.sellingPrice * 100)));
    if (amount < floor) throw Error(`Original Price must be at least ${marketMoney(floor, market, true)}, the highest saved selling price in this market.`);
    const previous = [...new Set([...saved.map(row => row.originalPrice), ...mirrored.map(price => Math.round(price.originalPrice * 100))])].sort((a, b) => a - b);
    if (previous.length === 1 && previous[0] === amount) return "";
    return `${market} Original Price · ${previous.map(value => marketMoney(value, market, true)).join(" / ")} → ${marketMoney(amount, market, true)}`;
  }).filter(Boolean).join(" | ");
}
