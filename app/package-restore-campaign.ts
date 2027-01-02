import { priceMarket } from "./markets";
import { offsetCampaignDate } from "./package-period-bounds";
import { campaignEventForDates, defaultRecurringEvent, recurringEventIds, recurringEventWindow, type RecurringEventId } from "./recurring-campaign";

type CampaignDates = { effectiveFrom:string; effectiveTo:string|null };
type SellingPeriod = CampaignDates & { market:string; currency?:string; priceType:string };
export type RestoreCampaignChoice = { month:string; event:RecurringEventId; selected:boolean };

export function restoreCampaignEvent({effectiveFrom:from,effectiveTo:to}:CampaignDates) {
  if (!to) return null;
  const month = to.slice(0,7);
  const event = campaignEventForDates(from,to) ?? recurringEventIds.find(candidate => {
    const window = recurringEventWindow(month,defaultRecurringEvent(candidate));
    return from >= window.from && to <= window.to;
  });
  if (event) return {month,event};
  if (month === "9999-12") return null;
  const next = new Date(month+"-01T00:00:00Z");
  next.setUTCMonth(next.getUTCMonth()+1);
  const nextMonth = next.toISOString().slice(0,7);
  const leadIn = recurringEventWindow(nextMonth,defaultRecurringEvent("dday"));
  return from >= leadIn.from && to <= leadIn.to ? {month:nextMonth,event:"dday" as const} : null;
}

export function restoreCampaignWindow(periods:SellingPeriod[],today:string,month:string,event:RecurringEventId) {
  const window = recurringEventWindow(month,defaultRecurringEvent(event));
  const markets = [...new Set(periods.map(row=>priceMarket(row.market,row.currency)))];
  let first = "";
  let last = "";
  for (let date = window.from < today ? today : window.from; date <= window.to; date = offsetCampaignDate(date,1)) {
    const sells = markets.length > 0 && markets.every(market=>periods.some(row=>row.priceType==="non_campaign"
      && priceMarket(row.market,row.currency)===market && row.effectiveFrom<=date && (row.effectiveTo===null || row.effectiveTo>=date)));
    if (!sells) {
      if (first) break;
      continue;
    }
    first ||= date;
    last = date;
  }
  return first ? {effectiveFrom:first,effectiveTo:last} : null;
}

export function applyRestoreCampaignChoices<T extends SellingPeriod & {
  id:string; originalPrice:number; sellingPrice:number; promotionType:"monthly"|"custom";
}>(rows:T[],originals:T[],input:unknown,today:string) {
  if (input === undefined) return rows;
  if (!Array.isArray(input) || input.length > 360) throw Error("Choose valid monthly Campaign days.");
  const result = [...rows];
  const seen = new Set<string>();
  const saved = originals.filter(row=>row.priceType==="campaign");
  const markets = [...new Set(rows.map(row=>priceMarket(row.market,row.currency)))];
  for (const choice of input) {
    if (!choice || typeof choice.month !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(choice.month)
      || choice.month < today.slice(0,7) || !recurringEventIds.includes(choice.event) || typeof choice.selected!=="boolean")
      throw Error("Choose valid upcoming Campaign days.");
    const key = choice.month+":"+choice.event;
    if (seen.has(key)) throw Error("Choose each Campaign day only once per month.");
    seen.add(key);
    const matching = saved.filter(row=>{
      const match = restoreCampaignEvent(row);
      return match?.month===choice.month && match?.event===choice.event;
    });
    if (!choice.selected) {
      const window = restoreCampaignWindow(originals,today,choice.month,choice.event);
      const shared = new Set(matching.map(row=>row.effectiveFrom+":"+row.effectiveTo)).size===1;
      const marketCount = new Set(matching.map(row=>priceMarket(row.market,row.currency))).size;
      if (!shared || matching.length!==markets.length || marketCount!==markets.length || matching.some(row=>
        row.effectiveFrom<=today || !row.effectiveTo || (campaignEventForDates(row.effectiveFrom,row.effectiveTo)!==choice.event &&
          (window?.effectiveFrom!==row.effectiveFrom || window.effectiveTo!==row.effectiveTo))))
        throw Error("Only upcoming Campaign days with matching dates in all markets can be deselected.");
      for (const row of matching) {
        const index = result.findIndex(line=>line.id===row.id &&
          line.effectiveFrom===row.effectiveFrom && line.effectiveTo===row.effectiveTo);
        if (index < 0) throw Error("Save custom date changes separately from Campaign selections.");
        result.splice(index,1);
      }
      continue;
    }
    if (matching.length) throw Error("This Campaign day already has saved dates.");
    const window = restoreCampaignWindow(rows,today,choice.month,choice.event);
    if (!window) throw Error("Choose Campaign days within the selling dates.");
    for (const market of markets) {
      const prices = saved.filter(row=>priceMarket(row.market,row.currency)===market);
      const sameEvent = prices.filter(row=>row.effectiveTo!==null &&
        campaignEventForDates(row.effectiveFrom,row.effectiveTo)===choice.event && row.effectiveFrom<=window.effectiveFrom)
        .sort((a,b)=>b.effectiveFrom.localeCompare(a.effectiveFrom));
      const template = sameEvent[0] ?? (new Set(prices.map(row=>row.originalPrice+":"+row.sellingPrice)).size===1 ? prices[0] : undefined);
      if (!template) throw Error(`${market}: this Campaign day has no matching saved price.`);
      result.push({...template,...window,promotionType:"custom"});
    }
  }
  if (saved.length && !result.some(row=>row.priceType==="campaign")) throw Error("Keep at least one saved Campaign period.");
  return result;
}
