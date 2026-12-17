import {crossMonthDDayAnchor, monthlyDDayLeadInPrices} from './package-dday';
import type {PackageImageSlot} from './package-image-markets';
import {platformListings} from './listing-skus';
import {batchCampaignWindow,batchIssues,batchMonthRange,earlyBirdCampaignWindows,hasBatchCampaign,sameBatchPrice,type BatchPackage,type BatchMarket} from './package-batch-model';
import {defaultRecurringEvent,type RecurringCampaignRule} from './recurring-campaign';

export function batchCreatePayload(row:BatchPackage,storeId:string,storeName:string,clientRequestId:string,fromCalculator=false){
 if(!storeId||!clientRequestId||! /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(clientRequestId))throw Error('Missing store or stable save request ID.');
 const errors=batchIssues(row,[row],true,fromCalculator);if(errors.length)throw Error(errors.join(' '));
 const d=row.dates!,same=sameBatchPrice(row),markets=Object.keys(row.prices) as BatchMarket[];
 const normal=d.normal.mode==='months'
  ? [...new Set(d.normal.months)].sort().map(month=>({...batchMonthRange(d,month),promotionType:'monthly' as const}))
  : [{from:d.normal.start,to:d.normal.mode==='long'?null:d.normal.end,promotionType:'custom' as const}];
 const noCampaign=Boolean(d.compact&&!same&&!hasBatchCampaign(d));
 const finiteCampaign=d.compact&&d.normal.mode==='custom'
  ? earlyBirdCampaignWindows(d).filter(window=>d.campaign.events.includes(window.event))
  : Object.entries(d.campaign.months).sort(([a],[b])=>a.localeCompare(b)).flatMap(([month,events])=>events.flatMap(event=>{
   const {from,to,available}=batchCampaignWindow(month,event,d.compact?batchMonthRange(d,month).from:'',d);
   return available?[{from,to}]:[];
  }));
 const campaign=same?normal:noCampaign?[]:d.campaign.mode==='long'
  ? [{from:d.campaign.start,to:null,promotionType:'custom' as const}]
  : finiteCampaign.map(({from,to})=>({from,to,promotionType:'custom' as const}));
 const priceSchedules=markets.flatMap(m=>{
  const p=row.prices[m]!;
  return [...normal.map(w=>({market:m,priceType:'non_campaign' as const,originalPrice:Number(p.original),sellingPrice:Number(p.normal),promotionType:w.promotionType,effectiveFrom:w.from,effectiveTo:w.to})),...campaign.map(w=>({market:m,priceType:'campaign' as const,originalPrice:Number(p.original),sellingPrice:Number(p.campaign||p.normal),promotionType:w.promotionType,effectiveFrom:w.from,effectiveTo:w.to}))];
 });
 const monthlyDDayLeadIns=[...new Set(monthlyDDayLeadInPrices(priceSchedules,d.fullDDayMonths)
  .map(crossMonthDDayAnchor).filter((month):month is string=>month!==null))];
 const recurringCampaign:RecurringCampaignRule|null=!same&&!noCampaign&&d.campaign.mode==='long'?{schema:1,startDate:d.campaign.start,endDate:null,events:d.campaign.events.map(e=>({...(d.compact||e!=='dday'?defaultRecurringEvent(e):{id:e,startOffset:-2,endOffset:0}),prices:Object.fromEntries(markets.map(m=>[m,{originalPrice:Number(row.prices[m]!.original),sellingPrice:Number(row.prices[m]!.campaign||row.prices[m]!.normal)}]))}))}:null;
 return {...(monthlyDDayLeadIns.length?{monthlyDDayLeadIns}:{}),calculatorEntryId:fromCalculator ? row.id : undefined,priceApplication:row.priceApplication,pricingMode:row.pricingMode??(same?'uniform':'normal_campaign'),normalMonthlyRule:row.pricingMode==='split_normal'?{schema:1,prices:Object.fromEntries(markets.map(m=>[m,{early:{originalPrice:Number(row.prices[m]!.original),sellingPrice:Number(row.prices[m]!.normal)},late:{originalPrice:Number(row.prices[m]!.original),sellingPrice:Number(row.prices[m]!.normalLate)}}]))}:null,exportId:row.exportId,priceAdjustmentReason:row.priceAdjustmentReason,batchUpload:true,mode:'publish' as const,clientRequestId,storeId,storeName,name:row.name.trim(),markets,priceSchedules,samePricing:same,longTerm:d.normal.mode==='long',campaignLongTerm:campaign.length>0&&campaign.every(w=>w.to===null),...(noCampaign?{campaignDisabled:true}:{}),recurringCampaign,
  platforms:platformListings(row.skus).map(({platform,packageSku})=>({platform:platform==='TikTok'?'TikTok Shop':platform,packageSku})),
  components:row.items.filter(i=>i.sku||i.quantity).map(i=>({inventorySku:i.sku.trim(),name:i.name?.trim()||i.sku.trim(),quantity:Number(i.quantity),kind:'product'})),changeNote:row.exportId?'Created from Calculator prices':'Created with Batch Create'};
}
export type BatchSaveResult={kind:'created'|'draft'|'failed'|'rejected'|'ready';message:string;packageId?:string;version?:number};
export type BatchSaveJournal={storeId:string;storeName:string;rows:BatchPackage[];requests:Record<string,string>;results:Record<string,BatchSaveResult>;active:boolean;imageUploads?:Record<string,{project:string;kinds:PackageImageSlot[]}>};
export async function submitBatch(journal:BatchSaveJournal,persist:(journal:BatchSaveJournal)=>void|Promise<void>,send:typeof fetch=fetch,fromCalculator=false){
 let next=structuredClone(journal);
 for(const row of next.rows){
  if(next.results[row.id]&&!['failed','ready'].includes(next.results[row.id].kind))continue;
  try{
   const response=await send('/api/packages',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(batchCreatePayload(row,next.storeId,next.storeName,next.requests[row.id],fromCalculator)),signal:AbortSignal.timeout(65000)});
   const data=await response.json();
   next.results[row.id]=data.packageId&&(data.ok||data.savedAsDraft)?{kind:data.savedAsDraft?'draft':'created',packageId:data.packageId,version:Number.isSafeInteger(data.version)?data.version:undefined,message:data.savedAsDraft?(data.error||'Saved as draft. Retry publishing from the package card.'):'Created successfully'}:response.status===409&&data.code==='BATCH_SKU_CONFLICT'&&!data.packageId?{kind:'rejected',message:data.error||'SKU already exists. Edit this package before submitting again.'}:{kind:'failed',message:data.error||`Could not confirm creation (${response.status}). Retry with the same request.`};
  }catch(error){next.results[row.id]={kind:'failed',message:error instanceof Error?error.message:'Could not confirm creation. Retry safely.'};}
  await persist(structuredClone(next));
 }
 return next;
}
