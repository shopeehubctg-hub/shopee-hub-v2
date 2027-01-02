import {priceMarket} from './markets';
import {defaultRecurringEvent, recurringEventWindow} from './recurring-campaign';

type DDayPrice = {
  market?: string | null;
  currency?: string | null;
  priceType: string;
  promotionType?: string | null;
  effectiveFrom: string;
  effectiveTo: string | null;
};

export function crossMonthDDay(month: string) {
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||month<'0100-01')return null;
  const window=recurringEventWindow(month,defaultRecurringEvent('dday'));
  return window.from.slice(0,7)!==month?window:null;
}

export function savedMonthlyDDayAnchor(price: DDayPrice) {
  if(price.priceType!=='campaign'||price.promotionType!=='custom'||!price.effectiveTo)return null;
  const month=price.effectiveTo.slice(0,7);
  const window=crossMonthDDay(month);
  return window&&window.to===price.effectiveTo&&price.effectiveFrom>=window.from&&
    price.effectiveFrom<month+'-01'?month:null;
}

export function crossMonthDDayAnchor(price: DDayPrice) {
  const month=savedMonthlyDDayAnchor(price);
  return month&&crossMonthDDay(month)?.from===price.effectiveFrom?month:null;
}

export function readMonthlyDDayLeadIns(value: unknown): string[] {
  return Array.isArray(value)?[...new Set(value.filter((month):month is string=>typeof month==='string'&&crossMonthDDay(month)!==null))].sort():[];
}

/** A confirmed D-Day can sell before its Normal month. A replacement can use the remaining days. */
export function monthlyDDayLeadInPrices<T extends DDayPrice>(prices:T[],enabled:unknown,allowOngoingNormal=false):T[] {
  const months=readMonthlyDDayLeadIns(enabled);
  if(!months.length)return [];
  return prices.filter(campaign=>{
    const month=savedMonthlyDDayAnchor(campaign);
    if(!month||!months.includes(month))return false;
    return prices.some(normal=>normal.priceType==='non_campaign'&&
      priceMarket(normal.market,normal.currency)===priceMarket(campaign.market,campaign.currency)&&
      normal.effectiveFrom===month+'-01'&&(
        normal.promotionType==='monthly'&&normal.effectiveTo!==null&&normal.effectiveTo>=campaign.effectiveTo!||
        allowOngoingNormal&&normal.promotionType==='custom'&&normal.effectiveTo===null
      ));
  });
}
