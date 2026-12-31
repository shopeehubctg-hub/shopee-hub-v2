import {crossMonthDDay} from './package-dday';
import {indexListings, listingConflict, platformListings} from './listing-skus';
import {pricingMode,type PricingMode,type PriceApplication,type PriceSourcePeriod} from './pricing-periods';
import {defaultRecurringEvent,recurringEventWindow,recurringEventIds,type RecurringEventId} from './recurring-campaign';
import {MARKET_CONFIG, type MarketCode} from './markets';
import {MAX_INVENTORY_ITEMS,duplicateInventory} from './inventory-items';
import {adjustedPrices,type ExportSnapshot} from './pricing-evidence';
export type BatchMarket=MarketCode;
export const marketChoices=['MY','MY+SG','MY+TH','MY+PH','MY+SG+TH','MY+SG+TH+PH'] as const;
export const gridMarketChoices=[...marketChoices,'SG','TH','PH','MY+SG+PH','MY+TH+PH','SG+TH','SG+PH','TH+PH','SG+TH+PH'] as const;
export type MarketChoice=typeof gridMarketChoices[number];
export const marketChoiceLabel=(choice:MarketChoice)=>choice.includes('+')?choice:choice+' Only';
export const batchMarkets=(choice:MarketChoice|'SG'):BatchMarket[]=>choice.split('+') as BatchMarket[];
export type BatchDates={compact?:true;fullDDayMonths?:string[];normal:{mode:'months'|'custom'|'long';months:string[];start:string;end:string};campaign:{mode:'months'|'long';months:Record<string,RecurringEventId[]>;start:string;events:RecurringEventId[]}};
export type BatchPackage={priceApplication?:PriceApplication;threePeriodPrices?:BatchPackage['prices'];id:string;name:string;pricingMode?:PricingMode;prices:Partial<Record<BatchMarket,{original:string;normal:string;campaign:string;normalLate?:string}>>;skus:{Shopee:string;Lazada:string;TikTok:string};items:{sku:string;quantity:string;name?:string;uiKey?:string}[];dates:BatchDates|null;exportId?:string;fileStoreId?:string;exportSnapshot?:ExportSnapshot;priceAdjustmentReason?:string;catalogRequired?:boolean};
export const blankDates=(compact=false):BatchDates=>({
 ...(compact?{compact:true as const}:{}),
 normal:{mode:'months',months:[],start:'',end:''},
 campaign:{mode:'months',months:{},start:'',events:compact?[...recurringEventIds]:[]},
});
export function hasBatchCampaign(dates:BatchDates) {
 if(dates.compact&&dates.normal.mode==='custom')return earlyBirdCampaignWindows(dates).some(window=>dates.campaign.events.includes(window.event));
 return dates.normal.mode!=='custom'&&(dates.campaign.mode==='long'||!dates.normal.months.length
  ? dates.campaign.events.length>0
  : Object.values(dates.campaign.months).some(events=>events.length>0));
}
export const validDate=(v:string)=>/^\d{4}-\d{2}-\d{2}$/.test(v)&&!Number.isNaN(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
export const validMonth=(v:string)=>/^\d{4}-(0[1-9]|1[0-2])$/.test(v);
export function monthRange(m:string){return {from:m+'-01',to:m+'-'+new Date(Date.UTC(Number(m.slice(0,4)),Number(m.slice(5)),0)).getUTCDate()};}
export function batchMonthRange(dates:BatchDates,month:string) {
 const range=monthRange(month);
 return dates.compact&&dates.normal.start.slice(0,7)===month
  ? {...range,from:dates.normal.start}
  : range;
}
export function batchCampaignWindow(month:string,event:RecurringEventId,start='',dates?:BatchDates) {
 const template=defaultRecurringEvent(event);
 const window=recurringEventWindow(month,dates&&!dates.compact&&event==='dday'
  ? {...template,startOffset:-2,crossMonth:undefined}
  : template);
 if(event==='dday'&&dates?.compact&&dates.normal.mode==='months'&&dates.fullDDayMonths?.includes(month)&&
   start===month+'-01'&&crossMonthDDay(month))return {...window,available:true,fullStart:window.from};
 const previousMonth=window.from.slice(0,7);
 const first=dates?.compact&&previousMonth!==month&&dates.normal.months.includes(previousMonth)
  ? batchMonthRange(dates,previousMonth).from
  : start;
 const from=window.from<first&&first<=window.to?first:window.from;
 return {...window,from,available:window.to>=first,fullStart:window.from};
}
export function earlyBirdCampaignWindows(dates:{normal:{start:string;end:string}}) {
 const {start,end}=dates.normal;
 if(!validDate(start)||!validDate(end)||end<start)return [];
 const monthIndex=(date:string)=>Number(date.slice(0,4))*12+Number(date.slice(5,7))-1;
 const windows:{event:RecurringEventId;month:string;from:string;to:string}[]=[];
 for(let index=monthIndex(start);index<=Math.min(monthIndex(end)+1,9999*12+11);index++){
  const month=`${String(Math.floor(index/12)).padStart(4,'0')}-${String(index%12+1).padStart(2,'0')}`;
  for(const event of recurringEventIds){
   const window=recurringEventWindow(month,defaultRecurringEvent(event));
   const from=window.from<start?start:window.from;
   const to=window.to>end?end:window.to;
   if(from<=to)windows.push({event,month,from,to});
  }
 }
 return windows;
}
export const sameBatchPrice=(p:BatchPackage)=>p.pricingMode!=='split_normal'&&
 !(p.pricingMode==='normal_campaign'&&p.dates?.compact&&p.dates.normal.mode==='custom')&&
 Object.values(p.prices).every(v=>!v.campaign||Number(v.normal)===Number(v.campaign));
export function dateIssues(d:BatchDates|null,same:boolean):string[]{
 if(!d)return ['Dates: set the Normal Day period.'];const errors:string[]=[];const n=d.normal,c=d.campaign;
 if(n.mode==='months'){if(!n.months.length||n.months.some(m=>!validMonth(m)))errors.push('Normal dates: select valid months.');}
 else {if(!validDate(n.start))errors.push('Normal dates: enter a valid start date.');if(n.mode==='custom'&&(!validDate(n.end)||n.end<n.start))errors.push('Normal dates: end must be on or after start.');}
 if(d.compact&&n.mode==='custom'){
  if(!same&&(c.mode!=='months'||new Set(c.events).size!==c.events.length||c.events.some(event=>!recurringEventIds.includes(event))))errors.push('Campaign dates: check the selected events.');
  return errors;
 }
 if(d.compact&&n.mode==='months'){
  if(!n.months.length||!validDate(n.start)||n.start.slice(0,7)!==[...n.months].sort()[0])return ['Dates: select at least one selling month.'];
  if(same||errors.length)return errors;
  for(const [month,events] of Object.entries(c.months)){
   if(!n.months.includes(month)||new Set(events).size!==events.length||events.some(event=>
     !recurringEventIds.includes(event)||!batchCampaignWindow(month,event,batchMonthRange(d,month).from,d).available)){
    errors.push(`Campaign dates: check the events for ${month}.`);
   }
  }
  return errors;
 }
 if(same||d.compact&&!hasBatchCampaign(d))return errors;
 const covered=(from:string,to:string)=>n.mode==='long'?from>=n.start:n.mode==='custom'?from>=n.start&&to<=n.end:n.months.includes(from.slice(0,7));
 if(c.mode==='long'){
  if(!validDate(c.start)||!c.events.length||c.events.some(e=>!recurringEventIds.includes(e)))errors.push('Campaign dates: select a start date and monthly events.');
  if(n.mode!=='long'||c.start<n.start)errors.push('Campaign dates: recurring campaigns require Long-term Normal dates starting no later.');
 }else {
  if(!Object.keys(c.months).length)errors.push('Campaign dates: add a month and its events.');
  for(const [month,events] of Object.entries(c.months)){
   if(!validMonth(month)||!events.length||events.some(e=>!recurringEventIds.includes(e))){errors.push(`Campaign dates: select valid events for ${month}.`);continue;}
   if(events.some(e=>{const w=recurringEventWindow(month,defaultRecurringEvent(e));return !covered(w.from,w.to);}))errors.push(`Campaign dates: ${month} events must fall within the Normal Day period.`);
  }
 }
 return errors;
}
export function originalPriceWarning(market:BatchMarket, prices:NonNullable<BatchPackage['prices'][BatchMarket]>, split:boolean) {
 const original = Number(prices.original);
 if (!prices.original.trim() || !Number.isFinite(original)) return '';
 const periods = [
  {label: split ? 'Normal · 1st–15th' : 'Normal Day', amount: Number(prices.normal)},
  {label: 'Campaign Day', amount: Number(prices.campaign)}
 ];
 if (split) periods.push({label:'Normal · 16th–End', amount:Number(prices.normalLate)});
 const above = periods.filter(period => Number.isFinite(period.amount) && period.amount > 0 && period.amount > original);
 if (!above.length) return '';
 const highest = above.reduce((a,b) => a.amount >= b.amount ? a : b);
 return `Original Price must be at least ${MARKET_CONFIG[market].symbol}${highest.amount} (${highest.label}).`;
}

export function batchIssues(p:BatchPackage,all:BatchPackage[],includeDates=true,fromCalculator=false,listingIndex=indexListings(all)){
 const issues:string[]=[];if(!p.name.trim())issues.push('Package Name: required.');
 const listings=platformListings(p.skus);
 if(!listings.length)issues.push('Platform SKU: fill at least one platform.');
 for(const {platform,packageSku} of listings){
  const conflict=listingConflict(listingIndex,p.id,platform,packageSku);
  if(conflict)issues.push(`${platform} SKU (${packageSku}): ${conflict}`);
 }
 if(!Object.keys(p.prices).length)issues.push('Prices: choose a selling market.');
 if(p.pricingMode==='uniform'&&p.threePeriodPrices&&!p.priceApplication)issues.push('Whole-month Price: choose a source period.');
 if(p.pricingMode==='uniform'&&Object.values(p.prices).some(v=>v.campaign&&Number(v.campaign)!==Number(v.normal)))issues.push('Same Price All Month: Normal and Campaign prices must match.');
 try{pricingMode(p.pricingMode);}catch(e){issues.push((e as Error).message);}
 if(p.pricingMode==='split_normal')for(const [market,v] of Object.entries(p.prices))if(!v.normalLate||!Number.isFinite(Number(v.normalLate))||Number(v.normalLate)<=0)issues.push(`${market} late-month price: enter a positive price within Original Price.`);
 if(p.dates?.compact&&!sameBatchPrice(p)&&hasBatchCampaign(p.dates)) {
  for(const [market,prices] of Object.entries(p.prices)) {
   if(!prices.campaign)issues.push(`${market} Campaign price: enter a positive number.`);
  }
 }
 for(const [market,v] of Object.entries(p.prices))for(const key of ['original','normal','campaign'] as const){if(key==='campaign'&&!v[key])continue;if(!v[key].trim()||!Number.isFinite(Number(v[key]))||Number(v[key])<=0)issues.push(`${market} ${key} price: enter a positive number.`);}
 for(const [market,v] of Object.entries(p.prices)){const warning=originalPriceWarning(market as BatchMarket,v,p.pricingMode==='split_normal');if(warning)issues.push(market+' '+warning);if(Object.values(v).some(x=>x&&Math.abs(Number(x)*100-Math.round(Number(x)*100))>0.000001))issues.push(`${market} prices: use at most two decimal places.`);}
 const entered=p.items.filter(i=>i.sku||i.quantity);if(!entered.length)issues.push('Inventory: add at least one item.');if(entered.length>MAX_INVENTORY_ITEMS)issues.push(`Inventory: maximum ${MAX_INVENTORY_ITEMS} items.`);
 entered.forEach((i,index)=>{if(!i.sku.trim()||!Number.isInteger(Number(i.quantity))||Number(i.quantity)<=0||Number(i.quantity)>100000)issues.push(`Inventory ${index+1}: SKU and whole quantity 1–100,000 required.`);if(p.catalogRequired&&!i.name?.trim())issues.push(`Inventory ${index+1}: enter a Product Name for this new SKU.`);});
 issues.push(...duplicateInventory(p.items).map(d=>d.message));
 if(!fromCalculator&&adjustedPrices(p.prices,p.exportSnapshot,p.priceApplication)&&!p.priceAdjustmentReason?.trim())issues.push('Price Adjustment: enter a reason for changing the Calculator price.');
 return includeDates?[...issues,...dateIssues(p.dates,sameBatchPrice(p))]:issues;
}
export function applyBatchDates(rows:BatchPackage[],ids:string[],dates:BatchDates){return rows.map(p=>ids.includes(p.id)?{...p,dates:structuredClone(dates)}:p);}

// Application is separate from the immutable Calculator recommendation.
export function applyBatchPricing(p:BatchPackage,mode:PricingMode,sourcePeriod?:PriceSourcePeriod):BatchPackage {
 const source=p.threePeriodPrices??p.prices;
 if(mode!=='uniform')return {...p,prices:structuredClone(source),threePeriodPrices:undefined,priceApplication:undefined,pricingMode:mode};
 if(!sourcePeriod)throw Error('Choose which price to use for the whole month.');
 const key=sourcePeriod==='campaign'?'campaign':sourcePeriod==='normal_16_end'?'normalLate':'normal';
 const entered=p.dates?.compact&&p.pricingMode!=='uniform'?p.prices:source;
 const prices=Object.fromEntries(Object.entries(entered).map(([market,v])=>{
  const value=(p.dates?.compact?v[key]:v[key]||(key==='campaign'?v.normal:''))??'';
  if(!p.dates?.compact&&(!value||!Number.isFinite(Number(value))||Number(value)<=0))throw Error(`${market}: fill the selected period price first.`);
  return [market,{...v,normal:value,campaign:value,normalLate:value}];
 }));
 return {...p,threePeriodPrices:structuredClone(source),prices,pricingMode:mode,priceApplication:{mode,sourcePeriod}};
}
