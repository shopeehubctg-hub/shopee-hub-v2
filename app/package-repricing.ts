import {readNormalMonthlyRule,pricingMode,snapshotPeriod,PRICE_SOURCE_PERIODS,type PriceSourcePeriod,type NormalMonthlyRule,type PricingPeriod} from './pricing-periods';
import {MARKET_CODES, marketMoney, priceMarket} from "./markets";
import {calculatorSnapshots} from './package-history';
import {snapshotAmounts,type PricingEvidence} from './pricing-evidence';
import type {RecurringCampaignRule} from './recurring-campaign';
import type {CalculatorSnapshot} from './calculator-types';

export type RepriceType='non_campaign'|'campaign'|'normal_early'|'normal_late';
export type RepriceTarget={id:string;storeId:string;name:string;packageSku:string;version:number;status:string;platforms?:{platform:string;packageSku:string}[];pendingVersion?:number|null;sheetSyncStatus?:string;ended?:boolean;calculatorSettings?:Record<string,unknown>|null;recurringCampaign?:RecurringCampaignRule|null;priceSchedules?:{market:string;priceType:string;originalPrice:number;sellingPrice:number;effectiveFrom:string;effectiveTo:string|null}[]};
export type RepriceRow={id:string;name:string;targetId?:string;scenarios:CalculatorSnapshot[]};
export const threeRepriceTypes = ['normal_early', 'campaign', 'normal_late'] as const;
type SavedPrice = {currency?:string;market:string;priceType:string;originalPrice:number;sellingPrice:number};

export function threeRepriceAmounts(scenarios: CalculatorSnapshot[]) {
  const periods = scenarios.map(snapshotPeriod);
  if (periods.length !== 3 || !['normal_1_15','campaign','normal_16_end'].every(period=>periods.includes(period as PricingPeriod))
    || scenarios.some(scenario=>scenario.pricingMode!=='split_normal')) {
    throw Error('Recalculate this package to get all three recommended prices.');
  }
  const amounts=snapshotAmounts(scenarios);
  if (![amounts.normal,amounts.campaign,amounts.normalLate].every(value=>Number.isFinite(value)&&Number(value)>0)) {
    throw Error('Enter valid Calculator prices for all three periods.');
  }
  return amounts;
}

export function repriceAllThree<T extends SavedPrice>(prices:T[], settings:Record<string,unknown>|null, scenarios:CalculatorSnapshot[]) {
  const amounts = threeRepriceAmounts(scenarios);
  const monthly: NormalMonthlyRule = structuredClone(readNormalMonthlyRule(settings) ?? {schema:1,prices:{}});
  const normal = prices.filter(price=>price.priceType==='non_campaign'&&priceMarket(price.market,price.currency)==='MY');
  if (!normal.length) throw Error('This package has no saved MY Normal Day period.');
  if (!monthly.prices.MY) {
    const first=normal[0];
    if (normal.some(price=>price.originalPrice!==first.originalPrice)) {
      throw Error('This package has different saved Normal Day Original Prices. Create a new package with a new Listing SKU to use one Original Price across the month.');
    }
    const saved={originalPrice:first.originalPrice/100,sellingPrice:first.sellingPrice/100};
    monthly.prices.MY={early:{...saved},late:{...saved}};
  }
  for (const market of MARKET_CODES) {
    if (market==='MY'||monthly.prices[market]) continue;
    const periods=prices.filter(price=>price.priceType==='non_campaign'&&priceMarket(price.market,price.currency)===market);
    const first=periods[0];
    if (!first) continue;
    if (periods.some(price=>price.originalPrice!==first.originalPrice||price.sellingPrice!==first.sellingPrice)) {
      throw Error(`${market} has different saved Normal Day prices by date. Review this package before syncing three MY prices.`);
    }
    const saved={originalPrice:first.originalPrice/100,sellingPrice:first.sellingPrice/100};
    monthly.prices[market]={early:{...saved},late:{...saved}};
  }
  const splitSettings={...settings,_pricingMode:'split_normal',_normalMonthlyRule:monthly,_samePricing:false};
  const hasCampaign=prices.some(price=>price.priceType==='campaign'&&priceMarket(price.market,price.currency)==='MY');
  const types=threeRepriceTypes.filter(type=>type!=='campaign'||hasCampaign);
  const state=repricedState(prices,splitSettings,types,amounts);
  return {...state,amounts,splitSettings};
}
export function replacementListings<T extends {platform:string;packageSku:string}>(listings:T[]) {
  const compare = (a:string,b:string) => a < b ? -1 : a > b ? 1 : 0;
  return [...listings].sort((a,b)=>compare(a.platform,b.platform)||compare(a.packageSku,b.packageSku));
}

export function minimumReplacementOriginal(scenarios: CalculatorSnapshot[]) {
  const amounts = threeRepriceAmounts(scenarios);
  return Math.max(amounts.normal, amounts.campaign, amounts.normalLate!);
}

export function repriceReplacement<T extends SavedPrice>(
  prices: T[], settings: Record<string, unknown> | null,
  scenarios: CalculatorSnapshot[], originalPrice: number,
) {
  const cents = Math.round(originalPrice * 100);
  if (!Number.isSafeInteger(cents) || Math.abs(cents / 100 - originalPrice) > 0.000001
      || cents < Math.round(minimumReplacementOriginal(scenarios) * 100)) {
    throw Error('Original Price must cover all three Calculator prices.');
  }

  // Only the replacement package receives a new MY original. Other markets retain their prices.
  const monthly = readNormalMonthlyRule(settings);
  const pricesMY = monthly?.prices.MY;
  const recurring = settings?._recurringCampaign as RecurringCampaignRule | null;
  const updatedSettings = {
    ...settings,
    _normalMonthlyRule: monthly && pricesMY ? {...monthly, prices: {...monthly.prices, MY: {
      early: {...pricesMY.early, originalPrice}, late: {...pricesMY.late, originalPrice},
    }}} : monthly,
    _recurringCampaign: recurring ? {...recurring, events: recurring.events.map(event => ({
      ...event, prices: {...event.prices, ...(event.prices.MY ? {MY: {...event.prices.MY, originalPrice}} : {})},
    }))} : null,
  };
  return repriceAllThree(prices.map(price => priceMarket(price.market,price.currency) === 'MY'
    ? {...price, originalPrice:cents} : price), updatedSettings, scenarios);
}

export const scenarioName=(type:RepriceType)=>type==='campaign'?'Campaign Day':'Non-Campaign Day';
export function eligibleRepriceTarget(target:RepriceTarget){return ['active','scheduled'].includes(target.status)&&!target.pendingVersion&&target.sheetSyncStatus==='synced'&&target.priceSchedules?.some(p=>priceMarket(p.market,'currency' in p?p.currency:undefined)==='MY');}
export type RepriceSelection={normalSourcePeriod?:'normal_1_15'|'normal_16_end';uniformSourcePeriod?:PriceSourcePeriod};
export function repriceSelection(value:unknown):RepriceSelection {
 if(value==null)return {};
 if(typeof value!=='object'||Array.isArray(value))throw Error('Invalid price selection.');
 const v=value as Record<string,unknown>;
 if(Object.keys(v).some(k=>!['normalSourcePeriod','uniformSourcePeriod'].includes(k))||v.normalSourcePeriod!==undefined&&!['normal_1_15','normal_16_end'].includes(String(v.normalSourcePeriod))||v.uniformSourcePeriod!==undefined&&!PRICE_SOURCE_PERIODS.includes(v.uniformSourcePeriod as PriceSourcePeriod))throw Error('Choose a valid price source.');
 return v as RepriceSelection;
}

const repricePeriodLabel:Record<RepriceType,string> = {
  non_campaign:'Normal Day',
  normal_early:'Normal Day · 1st–15th',
  normal_late:'Normal Day · 16th–End',
  campaign:'Campaign Day',
};

export class CalculatorPriceAboveOriginal extends Error {
  readonly code = 'CALCULATOR_PRICE_ABOVE_ORIGINAL';
}

function assertWithinOriginalPrice(period:string, proposed:number, original:number) {
  if (proposed <= original) return;
  const newPrice=marketMoney(proposed,'MY',true);
  const originalPrice=marketMoney(original,'MY',true);
  throw new CalculatorPriceAboveOriginal(`${period} price ${newPrice} exceeds the saved Original Price of ${originalPrice}. End the existing package in Packages & Pricing, then create a new package with a new Listing SKU.`);
}

export function repricedState<T extends {currency?:string;market:string;priceType:string;originalPrice:number;sellingPrice:number}>(prices:T[],settings:Record<string,unknown>|null,types:RepriceType[],amounts:{normal:number;campaign:number;normalLate?:number;pricingMode?:unknown}){
 const rule=readNormalMonthlyRule(settings),mode=pricingMode(settings?._pricingMode);
 if(pricingMode(amounts.pricingMode)!==mode)throw Error('Pricing modes do not match. Recalculate with this package’s saved pricing mode.');
 if(mode==='uniform'&&amounts.pricingMode!=='uniform')throw Error('Choose Same Price All Month in Calculator for this package.');
 if(amounts.pricingMode==='split_normal'&&!rule||rule&&amounts.pricingMode!=='split_normal')throw Error('Pricing modes do not match. Select a package with the same pricing mode, or change it in Edit / Modify first.');
 if(!types.length||types.length>3||new Set(types).size!==types.length||types.some(t=>!(rule?['normal_early','normal_late','campaign']:['non_campaign','campaign']).includes(t)))throw Error('Choose Normal Day, Campaign Day, or both.');
 const value=(type:string)=>Math.round((type==='campaign'?amounts.campaign:type==='normal_late'?amounts.normalLate??NaN:amounts.normal)*100);
 const normalRule:NormalMonthlyRule|null=rule?structuredClone(rule):null;
 if(normalRule){
  for(const type of types.filter(t=>t!=='campaign')){
   const pair=normalRule.prices.MY;
   if(!pair)throw Error('MY monthly Normal prices are missing.');
   const part=type==='normal_late'?'late':'early', proposed=value(type);
   if(!Number.isSafeInteger(proposed)||proposed<=0)throw Error('Enter a valid Calculator price.');
   assertWithinOriginalPrice(repricePeriodLabel[type],proposed,Math.round(pair[part].originalPrice*100));
   pair[part].sellingPrice=proposed/100;
  }
 }
 const actualTypes:RepriceType[]=types.map(t=>t==='normal_early'?'non_campaign':t).filter(t=>t!=='normal_late');
 for(const type of actualTypes){
  const matches=prices.filter(p=>priceMarket(p.market,'currency' in p?p.currency:undefined)==='MY'&&p.priceType===type);
  if(!matches.length)throw Error(`${type==='campaign'?'Campaign':'Normal'} Day has no saved period. Set it in Edit / Modify first.`);
  if(!Number.isSafeInteger(value(type))||value(type)<=0)throw Error('Enter a valid Calculator price.');
  const label=repricePeriodLabel[rule&&type==='non_campaign'?'normal_early':type];
  const original=Math.min(...matches.map(price=>price.originalPrice));
  assertWithinOriginalPrice(label,value(type),original);
 }
 const next=prices.map(p=>priceMarket(p.market,'currency' in p?p.currency:undefined)==='MY'&&actualTypes.includes(p.priceType as RepriceType)?{...p,sellingPrice:value(p.priceType)}:{...p});
 const recurring=settings?._recurringCampaign ? structuredClone(settings._recurringCampaign) as {events:{prices:Record<string,{originalPrice:number;sellingPrice:number}>}[]} : null;
 if(recurring&&types.includes('campaign')){
  for(const event of recurring.events){
   const price=event.prices.MY;
   if(!price)continue;
   assertWithinOriginalPrice('Recurring Campaign Day',value('campaign'),Math.round(price.originalPrice*100));
   price.sellingPrice=value('campaign')/100;
  }
 }
 const same=Boolean(settings?._samePricing)&&[...new Set(next.map(p=>p.market))].every(m=>new Set(next.filter(p=>p.market===m).map(p=>p.sellingPrice)).size<=1);
 if(mode==='uniform'&&new Set(next.filter(p=>p.market==='MY').map(p=>p.sellingPrice)).size!==1)throw Error('Update both Normal and Campaign to retain Same Price All Month.');
 return {prices:next,recurring,normalRule,samePricing:same};
}
export function replacementEvidence(previous:Record<string,unknown>|null,scenarios:CalculatorSnapshot[],types:RepriceType[],reference:{id:string;createdAt:string;actor:string;normal:number;campaign:number;normalLate?:number;pricingMode?:unknown},prices:{market:string;priceType:string;sellingPrice:number;originalPrice:number}[],actor:string):PricingEvidence{
 const old=previous?._pricingEvidence as PricingEvidence|undefined;
 if(previous?._pricingMode==='uniform'){return {source:'Calculator',exportId:reference.id,scenarios,periodReferences:Object.fromEntries(scenarios.map(s=>[snapshotPeriod(s),{exportId:reference.id,recordedBy:reference.actor,recordedAt:reference.createdAt}])),originalPrices:{MY:{normal:reference.normal,campaign:reference.campaign}},finalPrices:prices.map(p=>({...p,sellingPrice:p.sellingPrice/100,originalPrice:p.originalPrice/100})),adjustmentReason:'',recordedBy:actor,recordedAt:new Date().toISOString()};}
 if(readNormalMonthlyRule(previous)){
  const periodFor=(t:RepriceType):PricingPeriod=>t==='campaign'?'campaign':t==='normal_late'?'normal_16_end':'normal_1_15';
  const rule=readNormalMonthlyRule(previous)!;
  const merged=calculatorSnapshots(previous),refs={...old?.periodReferences},originals={normal:rule.prices.MY!.early.sellingPrice,campaign:(prices.find(p=>p.market==='MY'&&p.priceType==='campaign')?.sellingPrice??0)/100,normalLate:rule.prices.MY!.late.sellingPrice,...old?.originalPrices?.MY} as {normal:number;campaign:number;normalLate?:number};
  for(const period of ['normal_1_15','campaign','normal_16_end'] as const)refs[period]??={recordedBy:old?.recordedBy??'Not recorded',recordedAt:old?.recordedAt??'',source:'Manual / Not Recorded'};
  for(const type of types){const period=periodFor(type),snapshot=scenarios.find(s=>snapshotPeriod(s)===period);if(!snapshot)throw Error('A pricing period is missing Calculator settings.');const index=merged.findIndex(s=>snapshotPeriod(s)===period);if(index>=0)merged[index]=snapshot;else merged.push(snapshot);refs[period]={exportId:reference.id,recordedBy:reference.actor,recordedAt:reference.createdAt};originals[type==='campaign'?'campaign':type==='normal_late'?'normalLate':'normal']=snapshot.suggestedShopeePrice;}
  return {source:'Calculator',scenarios:merged,periodReferences:refs,originalPrices:{MY:originals},finalPrices:[...prices.map(p=>({...p,sellingPrice:p.sellingPrice/100,originalPrice:p.originalPrice/100})),...Object.entries(rule.prices).map(([market,p])=>({market,priceType:'non_campaign',pricingPeriod:'normal_16_end',originalPrice:p!.late.originalPrice,sellingPrice:market==='MY'&&types.includes('normal_late')?reference.normalLate:p!.late.sellingPrice,effectiveFrom:'monthly',effectiveTo:null}))],adjustmentReason:old?.adjustmentReason??'',recordedBy:actor,recordedAt:new Date().toISOString()};
 }

 const originals={...old?.originalPrices?.MY} as {normal:number;campaign:number};
 const refs={...old?.scenarioReferences};
 const merged=calculatorSnapshots(previous);
 for(const type of types){const name=scenarioName(type),snapshot=scenarios.find(s=>s.serviceScenario===name);if(!snapshot)throw Error('Calculator settings are incomplete. Recalculate this package.');const index=merged.findIndex(s=>s.serviceScenario===name);if(index<0)merged.push(snapshot);else merged[index]=snapshot;originals[type==='campaign'?'campaign':'normal']=type==='campaign'?reference.campaign:reference.normal;refs[type as 'non_campaign'|'campaign']={exportId:reference.id,recordedBy:reference.actor,recordedAt:reference.createdAt};}
 for(const type of ['non_campaign','campaign'] as const){const key=type==='campaign'?'campaign':'normal';if(!types.includes(type)&&!refs[type])refs[type]={...(old?.exportId?{exportId:old.exportId}:{}),recordedBy:old?.recordedBy??'Not recorded',recordedAt:old?.recordedAt??'',source:merged.some(s=>s.serviceScenario===scenarioName(type))?'Calculator':'Manual / Not Recorded'};if(originals[key]===undefined)originals[key]=merged.find(s=>s.serviceScenario===scenarioName(type))?.suggestedShopeePrice??(prices.find(p=>priceMarket(p.market,'currency' in p?p.currency:undefined)==='MY'&&p.priceType===type)?.sellingPrice??0)/100;}
 return {source:'Calculator',exportId:reference.id,exportedAt:reference.createdAt,exportedBy:reference.actor,scenarios:merged,scenarioReferences:refs,originalPrices:{MY:originals},finalPrices:prices.map(p=>({...p,sellingPrice:p.sellingPrice/100,originalPrice:p.originalPrice/100})),adjustmentReason:types.length===1?(old?.adjustmentReason??''):'',recordedBy:actor,recordedAt:new Date().toISOString()};
}
