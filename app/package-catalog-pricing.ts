import { type MarketCode } from "./markets";
import { earlyBirdCampaignWindows } from "./package-batch-model";
import { monthlyDDayLeadInPrices, savedMonthlyDDayAnchor } from "./package-dday";
import type { PackageItem } from "./package-control";
import { normalPeriodAmounts, readNormalMonthlyRule } from "./pricing-periods";
import { campaignEventForDates, recurringEventIds, recurringEventLabels } from "./recurring-campaign";

export function catalogPackagePeriod(item: PackageItem) {
  const normal = item.priceSchedules?.filter(line => line.priceType === "non_campaign") ?? [];
  if (item.durationType === "long_term" || normal.some(line => line.effectiveTo === null)
    || (!item.priceSchedules?.length && item.effectiveTo === null)) return {key:"long-term", label:"Long Term"};
  if (normal.length) return normal.every(line => line.promotionType === "custom" && line.effectiveTo)
    ? {key:"early-bird", label:"Early Bird"} : {key:"monthly", label:"Monthly"};
  if (item.promotionType === "custom" && item.effectiveTo) return {key:"early-bird", label:"Early Bird"};
  return item.durationType === "monthly" || item.effectiveTo ? {key:"monthly", label:"Monthly"} : null;
}

export function catalogRecurringCampaigns(item: PackageItem, markets: MarketCode[], amounts: CatalogPriceRow["amounts"]) {
  return recurringEventIds.filter(id => item.recurringCampaign?.events.some(event => event.id === id && markets.some(market => {
    const price = event.prices[market];
    return price && amounts[market]?.some(amount => amount.periods.includes("campaign")
      && amount.original === price.originalPrice && amount.selling === price.sellingPrice);
  })));
}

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

export function catalogHasSameDailyPrice(item: PackageItem, markets: MarketCode[]) {
  const savedUniform = item.samePricing === true || item.calculatorSettings?._pricingMode === "uniform";
  return markets.length > 0 && markets.every(market => {
    const { early, late, campaign } = catalogPrices(item, market);
    return early.length === 1 && late.length === 1 && early[0] === late[0]
      && (campaign.length === 1 && campaign[0] === early[0] || savedUniform && campaign.length === 0);
  });
}

type CatalogPeriod = typeof packagePriceColumns[number]["key"];
type CatalogTerm = { label: string; window: string; periods: CatalogPeriod[] };
type CatalogBand = { original: number; selling: number; terms: CatalogTerm[] };
export const allDayPriceLabel="Normal & Campaign Day";
export const sameDailyPriceLabel = "Same Price Every Day";

const shortDate = new Intl.DateTimeFormat("en-GB", {day:"numeric", month:"short", year:"numeric", timeZone:"UTC"});
const campaignMonth = new Intl.DateTimeFormat("en-GB", {month:"long", year:"numeric", timeZone:"UTC"});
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

function catalogPriceBands(item: PackageItem, market: MarketCode, openStart: string | undefined, separatePeriods: boolean) {
  const bands = new Map<string,CatalogBand>();
  const add = (original:number,selling:number,label:string,window:string,periods:CatalogPeriod[]) => {
    if (!Number.isFinite(original) || !Number.isFinite(selling) || original <= 0 || selling <= 0) return;
    const key = `${original}:${selling}${separatePeriods ? ":" + label : ""}`;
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
    const window = line.effectiveTo===null&&line.effectiveFrom===openStart ? "" : catalogDateRange(line.effectiveFrom,line.effectiveTo);
    if (line.priceType === "non_campaign") {
      if (early && late && (separatePeriods || early.sellingPrice!==late.sellingPrice || early.originalPrice!==late.originalPrice)) {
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
    const {startDate,endDate}=item.recurringCampaign!;
    const window=startDate===openStart&&endDate===null?"":catalogDateRange(startDate,endDate);
    add(price.originalPrice,price.sellingPrice,"Campaign",window,["campaign"]);
  }
  if (!bands.size && !item.priceSchedules?.length && item.market === market) {
    const window=openStart?"":catalogDateRange(item.effectiveFrom,item.effectiveTo);
    add(item.originalPrice/100,item.sellingPrice/100,"Normal",window,["early","late"]);
  }
  const uniform=item.samePricing===true||item.calculatorSettings?._pricingMode==="uniform";
  if(!separatePeriods&&bands.size===1) {
    const band=[...bands.values()][0];
    const normal=band.terms.filter(term=>term.periods.includes("early")||term.periods.includes("late"));
    const campaign=band.terms.filter(term=>term.periods.includes("campaign"));
    const normalDates=new Set(normal.map(term=>term.window));
    if(normal.length&&(uniform||campaign.length>0&&campaign.every(term=>normalDates.has(term.window)))) {
      const leadIns=monthlyDDayLeadInPrices(schedules,item.calculatorSettings?._monthlyDDayLeadIns,true)
        .map(line=>catalogDateRange(line.effectiveFrom,line.effectiveTo));
      band.terms=[...new Set([...normalDates,...leadIns])].map(window=>({
        label:allDayPriceLabel,window,periods:["early","late","campaign"],
      }));
    }
  } else if(uniform&&new Set([...bands.values()].map(band=>band.selling)).size===1) {
    for(const band of bands.values()) {
      const windows=new Map<string,CatalogPeriod[]>();
      for(const term of band.terms)windows.set(term.window,[...new Set([...(windows.get(term.window)??[]),...term.periods])]);
      band.terms=[...windows].map(([window,periods])=>({label:allDayPriceLabel,window,periods}));
    }
  }
  return [...bands.values()];
}

type MarketAmount = Pick<CatalogBand,"original"|"selling"> & {periods:CatalogPeriod[]};
type DatedPrice = {label:string; date:string; amounts:Partial<Record<MarketCode,MarketAmount[]>>};
type CatalogPriceRow = {key:string; terms:Map<string,string[]>; amounts:DatedPrice["amounts"]};

export function catalogPriceLayout(item:PackageItem,markets:MarketCode[],sameEveryDay:boolean) {
  const hasCampaign = item.recurringCampaign?.events.length || item.priceSchedules?.some(line => line.priceType === "campaign");
  const separatePeriods = !sameEveryDay && !!hasCampaign && item.calculatorSettings?._pricingMode === "split_normal";
  const starts=new Map<string,MarketCode[]>();
  const originals:Partial<Record<MarketCode,number>>={};
  const datedPrices=new Map<string,DatedPrice>();
  const dailyDates=new Map<string,Set<MarketCode>>();
  const dailyAmounts:CatalogPriceRow["amounts"]={};
  for(const market of markets) {
    const openNormal=item.priceSchedules?.find(line=>line.market===market&&line.priceType==="non_campaign"&&line.effectiveTo===null);
    const openStart=openNormal?.effectiveFrom??(!item.priceSchedules?.length&&item.market===market&&item.effectiveTo===null?item.effectiveFrom:undefined);
    if(openStart) {
      const date=catalogDateRange(openStart,null);
      starts.set(date,[...(starts.get(date)??[]),market]);
    }
    const bands=catalogPriceBands(item,market,openStart,separatePeriods);
    if(bands.length&&bands.every(band=>band.original===bands[0].original)&&bands.some(band=>band.selling!==band.original))
      originals[market]=bands[0].original;
    if(sameEveryDay) {
      dailyAmounts[market]=bands.map(({original,selling,terms})=>{
        for(const term of terms) {
          if(!term.window||!term.periods.some(period=>period==="early"||period==="late"))continue;
          const scope=dailyDates.get(term.window)??new Set<MarketCode>();
          scope.add(market);
          dailyDates.set(term.window,scope);
        }
        return {original,selling,periods:[...new Set(terms.flatMap(term=>term.periods))]};
      });
      continue;
    }
    for(const band of bands)for(const {label,window,periods} of band.terms) {
      const key=JSON.stringify([label,window]);
      const price=datedPrices.get(key)??{label,date:window,amounts:{}};
      const amounts=price.amounts[market]??[];
      amounts.push({original:band.original,selling:band.selling,periods});
      price.amounts[market]=amounts;
      datedPrices.set(key,price);
    }
  }
  if(sameEveryDay) {
    const dates=[...dailyDates].map(([date,scope])=>scope.size===markets.length?date:`${[...scope].join(" / ")} · ${date}`);
    const row={key:sameDailyPriceLabel,terms:new Map([[sameDailyPriceLabel,dates]]),amounts:dailyAmounts};
    return {starts,originals,sharedNormalDates:[],rows:[row]};
  }
  const normalDates=(label:string)=>[...datedPrices.values()].filter(price=>price.label===label&&price.date);
  const firstHalf=normalDates("Normal 1–15");
  const secondHalf=normalDates("Normal 16–end");
  const allMarkets=(price:DatedPrice)=>markets.every(market=>price.amounts[market]?.length);
  const hasSharedNormalDates=firstHalf.length===secondHalf.length&&firstHalf.every(price=>
    allMarkets(price)&&secondHalf.some(late=>late.date===price.date&&allMarkets(late)));
  const sharedNormalDates=hasSharedNormalDates?firstHalf.map(price=>price.date):[];
  const rows=new Map<string,CatalogPriceRow>();
  for(const price of datedPrices.values()) {
    const amountsByMarket=markets.map(market=>price.amounts[market]?.map(({original,selling})=>[original,selling]));
    const key=JSON.stringify([separatePeriods?price.label:null,amountsByMarket]);
    const row=rows.get(key)??{key,terms:new Map(),amounts:price.amounts};
    for(const market of markets)for(const [index,amount] of (price.amounts[market]??[]).entries()) {
      const existing=row.amounts[market]![index];
      existing.periods=[...new Set([...existing.periods,...amount.periods])];
    }
    const dates=row.terms.get(price.label)??[];
    const sharedNormalDate=(price.label==="Normal 1–15"||price.label==="Normal 16–end")&&sharedNormalDates.includes(price.date);
    if(price.date&&!sharedNormalDate)dates.push(price.date);
    row.terms.set(price.label,dates);
    rows.set(key,row);
  }
  const order=[allDayPriceLabel,"Normal","Normal 1–15","Campaign","Normal 16–end"];
  return {starts,originals,sharedNormalDates,rows:[...rows.values()].sort((a,b)=>order.indexOf(a.terms.keys().next().value!)-
    order.indexOf(b.terms.keys().next().value!))};
}

function campaignDateInMonth(from: string, to: string, month: string) {
  const first = new Date(from + "T00:00:00Z");
  const last = new Date(to + "T00:00:00Z");
  if (from === to) return dayAndMonth.format(first);
  if (from.slice(0, 4) !== to.slice(0, 4)) return `${shortDate.format(first)} – ${shortDate.format(last)}`;
  if (from.slice(0, 7) === month && to.slice(0, 7) === month) return `${first.getUTCDate()}–${dayAndMonth.format(last)}`;
  return `${dayAndMonth.format(first)} – ${dayAndMonth.format(last)}`;
}

type CatalogCampaignEvent = {key: string; label: string; date: string; markets: MarketCode[]};

export function catalogCampaignMonths(item: PackageItem, row: CatalogPriceRow, dates: string[], earlyBird: boolean) {
  const grouped = new Map<string, Map<string, CatalogCampaignEvent>>();
  const remainingDates = new Set(dates);
  const savedSchedules = item.priceSchedules ?? [];
  const leadIns = new Set(monthlyDDayLeadInPrices(savedSchedules, item.calculatorSettings?._monthlyDDayLeadIns,true));
  const earlyBirdEvents = earlyBird ? new Map(savedSchedules.flatMap(line => {
    if (line.priceType !== "non_campaign" || !line.effectiveTo) return [];
    return earlyBirdCampaignWindows({ normal: { start: line.effectiveFrom, end: line.effectiveTo } })
      .map(window => [`${line.market}:${window.from}:${window.to}`, window] as const);
  })) : null;
  const schedules = savedSchedules.filter(line => line.priceType === "campaign")
    .sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
  for (const line of schedules) {
    const { effectiveFrom: from, effectiveTo: to, market, sellingPrice, originalPrice } = line;
    if (!to || !row.amounts[market]?.some(price => price.periods.includes("campaign")
      && price.original === originalPrice && price.selling === sellingPrice)) continue;
    const date = catalogDateRange(from, to);
    if (!dates.includes(date)) continue;
    const fromTime = Date.parse(from + "T00:00:00Z");
    const toTime = Date.parse(to + "T00:00:00Z");
    if (!Number.isFinite(fromTime) || !Number.isFinite(toTime)) continue;
    const selected = earlyBirdEvents?.get(`${market}:${from}:${to}`);
    const id = selected?.event ?? (leadIns.has(line) && savedMonthlyDDayAnchor(line) ? "dday" : campaignEventForDates(from, to));
    const month = selected?.month ?? (id === "dday" ? to.slice(0, 7) : from.slice(0, 7));
    const events = grouped.get(month) ?? new Map<string, CatalogCampaignEvent>();
    const key = from + ":" + to;
    const event = events.get(key) ?? {
      key, label: id ? recurringEventLabels[id] : "Custom dates",
      date: campaignDateInMonth(from, to, month), markets: [],
    };
    if (!event.markets.includes(market)) event.markets.push(market);
    events.set(key, event);
    grouped.set(month, events);
    remainingDates.delete(date);
  }
  const months = [...grouped.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([month, events]) => ({
    month,
    label: campaignMonth.format(new Date(month + "-01T00:00:00Z")),
    events: [...events.values()],
  }));
  return { months, remainingDates: [...remainingDates] };
}
