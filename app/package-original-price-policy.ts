import {priceMarket} from './markets';
import {readNormalMonthlyRule, type NormalMonthlyRule} from './pricing-periods';
import {readRecurringCampaign, type RecurringCampaignRule} from './recurring-campaign';

type PricePeriod = {
  market: string;
  currency?: string;
  priceType: string;
  effectiveFrom: string;
  effectiveTo: string | null;
};
type OriginalPricePeriod = PricePeriod & {originalPrice: number};

export const originalPriceLockedMessage = 'Original Price is locked for existing markets. To change a saved Original Price, end this package and create a new package with a new Listing SKU.';
export const originalPriceLocked = (status:string) => status !== 'draft' && status !== 'review';
const marketOf = (price: PricePeriod) => priceMarket(price.market,price.currency);
const periodKey = (price: PricePeriod) => `${marketOf(price)}:${price.priceType}`;
const cents = (amount: number) => Math.round(amount*100);

export function savedOriginalPrice<T extends OriginalPricePeriod>(saved:T[], period:PricePeriod) {
  const belonging = saved.filter(line=>periodKey(line)===periodKey(period))
    .sort((a,b)=>a.effectiveFrom.localeCompare(b.effectiveFrom));
  const sameStart = belonging.filter(line=>line.effectiveFrom===period.effectiveFrom);
  const source = sameStart.find(line=>line.effectiveTo===period.effectiveTo)
    ?? sameStart[0]
    ?? belonging.findLast(line=>line.effectiveFrom<period.effectiveFrom)
    ?? belonging[0];
  return source?.originalPrice;
}

// Scheduled rows use cents in the write transaction. Versioned price rules use currency units.
export function changedOriginalPrices(
  saved:OriginalPricePeriod[], proposed:OriginalPricePeriod[],
  settings:Record<string,unknown>|null,
  monthly:NormalMonthlyRule|null,
  recurring:RecurringCampaignRule|null,
):boolean {
  const savedMarkets = new Set(saved.map(marketOf));
  const groups = new Set(proposed.map(periodKey));
  if (saved.some(line=>!groups.has(periodKey(line)))
    || proposed.some(line=>savedMarkets.has(marketOf(line))&&savedOriginalPrice(saved,line)!==line.originalPrice)) return true;

  const savedMonthly = readNormalMonthlyRule(settings);
  if (Boolean(savedMonthly)!==Boolean(monthly)) return true;
  if (savedMonthly && Object.entries(savedMonthly.prices).some(([market,pair])=>{
    const update=monthly?.prices[priceMarket(market,undefined)];
    return update?.early.originalPrice!==pair?.early.originalPrice||update?.late.originalPrice!==pair?.late.originalPrice;
  })) return true;

  const markets=[...savedMarkets];
  const savedRecurring=readRecurringCampaign(settings?._recurringCampaign,markets);
  if (savedRecurring&&!recurring) return true;
  return recurring?.events.some(event=>markets.some(market=>{
    const previous=savedRecurring?.events.find(line=>line.id===event.id)?.prices[market]?.originalPrice;
    const fallback=savedOriginalPrice(saved,{market,priceType:'campaign',effectiveFrom:recurring.startDate,effectiveTo:recurring.endDate});
    const proposedOriginal=event.prices[market]?.originalPrice;
    return proposedOriginal===undefined || cents(proposedOriginal)!==(previous===undefined?fallback:cents(previous));
  })) ?? false;
}
