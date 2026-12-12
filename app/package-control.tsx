"use client";

import { catalogFeaturedPrice, catalogPrices, catalogPriceText, packagePriceColumns } from "./package-catalog-pricing";
import { PackageCatalogThumb } from "./package-catalog-thumb";
import { ActiveListingsExport } from "./package-active-listings-export";
import { PackageImageFields, type PackageImageSelection, type PackageImageValidation } from "./package-image-fields";
import { packageImageDestination } from "./package-image-destination";
import { PACKAGE_IMAGE_SLOTS, packageImageMarkets, packageImageSlotTarget, type PackageImageSlot } from "./package-image-markets";
import "./pricing-periods.css";
import {PACKAGE_PRICING_MODES,PRICE_SOURCE_PERIODS,type PriceApplication,type PriceSourcePeriod,pricingMode,pricingModeLabels,readNormalMonthlyRule,normalPeriodAmounts,pricingPeriodLabels,snapshotPeriod,type PricingMode} from "./pricing-periods";
import "./package-repricing.css";
import {changedPackageStart,startedPackageDates} from "./package-start-date-policy";
import {expiredPackageMessage} from "./package-lifecycle";
import {originalPriceLocked, originalPriceLockedMessage, savedOriginalPrice} from "./package-original-price-policy";
import {duplicateInventory,MAX_INVENTORY_ITEMS,inventoryLinesUnchanged} from "./inventory-items";
import {PricingEvidencePanel} from "./pricing-evidence-panel";
import type {PricingEvidence} from "./pricing-evidence";
import {InventorySkuPicker} from "./inventory-sku-picker";
import type {CalculatorBatch} from "./calculator-batch-entry";
import {PackageBatchPreview} from "./package-batch-preview";
import {createDraftKey,readCreateDraft,type CreateDraft} from "./package-create-draft";
import {PackageBulkImages, type BulkImageAssignment} from "./package-bulk-images";
import {checkPackageImageFolders} from "./package-image-readiness";
import type {DashboardUploadShortcut} from "./package-folder-shortcut";

import { MARKET_CODES, MARKET_CONFIG, isMarket, marketMoney, marketFromPlatform, marketDate, type MarketCode } from "./markets";
import { Fragment, useEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type MouseEvent } from "react";
import "./package-list-view.css";
import { PackageChangeBadge, usePackageChangeBadges } from "./package-update-badge";
import { packageSamples } from "./package-samples";
import type { CalculatorSnapshot, PackagePrefill } from "./calculator-types";
import { calculatorSnapshots, packageHistoryChanges, packageHistoryTime, type PackageHistorySnapshot } from "./package-history";
import { defaultRecurringEvent, recurringEventIds, recurringEventLabels, validateRecurringCampaign, type RecurringCampaignEvent, type RecurringCampaignRule } from "./recurring-campaign";

type ComponentLine = { inventorySku:string; name:string; quantity:number; kind:"product"|"gift"; uiKey?:string };
type PlatformName = "Shopee"|"Lazada"|"TikTok Shop";
type PlatformLine = { platform:PlatformName; packageSku:string };
type MarketName = MarketCode;
type PriceType = "non_campaign"|"campaign";
type CampaignEvent = "dday"|"mid_month"|"payday";
type FormSection = "Package Details"|"Pricing & Promotion"|"Inventory Items"|"Saving";
type FormError = { section:FormSection; message:string };
type PriceSchedule = {
  market:MarketName; priceType:PriceType; originalPrice:number; sellingPrice:number;
  promotionType:"monthly"|"custom"; effectiveFrom:string; effectiveTo:string|null;
};
// Display order is independent of database insertion order; never reorder saved data.
function orderedPriceSchedules(schedules:PriceSchedule[]):PriceSchedule[] {
  return [...schedules].sort((a,b)=>MARKET_CODES.indexOf(a.market)-MARKET_CODES.indexOf(b.market)
    || Number(a.priceType==="campaign")-Number(b.priceType==="campaign")
    || a.effectiveFrom.localeCompare(b.effectiveFrom)
    || (a.effectiveTo??"9999-12-31").localeCompare(b.effectiveTo??"9999-12-31"));
}
type PriceScheduleInput = Omit<PriceSchedule,"originalPrice"|"sellingPrice"> & { originalPrice:string; sellingPrice:string };
type CampaignPeriod = { effectiveFrom:string; effectiveTo:string; originalFrom?:string; originalTo?:string };
type RecurringEventDraft = Omit<RecurringCampaignEvent,"prices"> & {prices:Partial<Record<MarketName,{originalPrice:string;sellingPrice:string}>>};
type CalculatorHistorySettings = (CalculatorSnapshot | { scenarios?:CalculatorSnapshot[] }) & {_pricingEvidence?:PricingEvidence};
type HistoryLine = PackageHistorySnapshot & {
  version:number; changeNote:string; promotionType:"monthly"|"custom"; effectiveFrom:string; effectiveTo?:string|null;
  addedComponents?:ComponentLine[]; removedComponents?:ComponentLine[]; platforms?:PlatformLine[];
  sheetSyncStatus?:"not_sent"|"pending"|"synced"|"failed"; createdAt:string; createdBy:string;
  calculatorSettings?:CalculatorHistorySettings|null;
};
export type PackageItem = {
  id:string; storeId:string; storeName?:string; storePlatform?:string; storeProjectId?:string|null; storeProjectName?:string|null; packageSku:string; name:string; market:string; status:string; version:number;
  pendingVersion?:number|null; durationType?:"long_term"|"monthly";
  promotionType:"monthly"|"custom"; originalPrice:number; sellingPrice:number; effectiveFrom:string; effectiveTo?:string|null;
  components:ComponentLine[]; savedComponents?:ComponentLine[]; platforms:PlatformLine[]; sheetSyncStatus?:"not_sent"|"pending"|"synced"|"failed"; history?:HistoryLine[]; historyLoaded?:boolean; samePricing?:boolean;
  priceSchedules?:PriceSchedule[];
  recurringCampaign?:RecurringCampaignRule|null; currentPriceLabel?:string;
  calculatorSettings?:Record<string,unknown>|null;
};
function sellingMarkets(item:PackageItem):MarketCode[] {
  const codes=new Set<string>((item.market??"").split(",").map(code=>code.trim()));
  for(const line of item.priceSchedules??[])if(isMarket(line.market))codes.add(line.market);
  for(const event of item.recurringCampaign?.events??[])for(const code of MARKET_CODES)if(event.prices[code])codes.add(code);
  return MARKET_CODES.filter(code=>codes.has(code));
}
// Duration follows the normal-day period. Recurring campaigns have their own dates.
function packageDuration(item:PackageItem):"long-term"|"monthly"|"unknown" {
  if(item.durationType) return item.durationType==="long_term"?"long-term":"monthly";
  const normal=(item.priceSchedules??[]).filter(line=>line.priceType==="non_campaign");
  if(normal.length) return normal.some(line=>line.effectiveTo===null)?"long-term":"monthly";
  if(item.priceSchedules?.length) return "unknown";
  const end=item.effectiveTo;
  return end===null?"long-term":end?"monthly":"unknown";
}
const durationLabel=(item:PackageItem)=>({"long-term":"Long Term","monthly":"Monthly","unknown":"Not recorded"}[packageDuration(item)]);

type KitExportPreview = { packageCount:number; rowCount:number; signature:string };
type Props = { canTrackPackageUpdates?: boolean; canExportActiveListings?: boolean; initialHistoryId?: string; draftOwner?:string; calculatorBatch?:CalculatorBatch|null; onCalculatorExit?:()=>void; highlightedIds?:string[]; storeId:string; storeName:string; storePlatform?:string; canCreate?:boolean; allowSamplePreview?:boolean; staging?:boolean; prefills?:PackagePrefill[]; standaloneCreate?:boolean; draftStorageKey?:string; onPrefillsAccepted?:()=>void };
type StoredBatch = { prefills:PackagePrefill[]; storeId?:string; requestIds?:Record<string,string> };

const PLATFORM_NAMES:PlatformName[] = ["Shopee","Lazada","TikTok Shop"];
const compactListQuery = "(max-width: 900px)";
const compactListViewport = () => window.matchMedia?.(compactListQuery).matches ?? false;
const desktopListViewport = () => false;

function subscribeCompactList(onChange:()=>void){
  const viewport=window.matchMedia?.(compactListQuery);
  viewport?.addEventListener("change",onChange);
  return ()=>viewport?.removeEventListener("change",onChange);
}

const HISTORY_SHEET_URL = "https://docs.google.com/spreadsheets/d/1mpB7KVCGzP_9IXYVbhJZsLsndM4ladU3cJre5cfALAA/edit#gid=2129880014";
const blankLine = ():ComponentLine => ({ inventorySku:"", name:"", quantity:1, kind:"product", uiKey:crypto.randomUUID() });
const blankRecurringEvents = ():RecurringEventDraft[] => recurringEventIds.map(id=>({...defaultRecurringEvent(id),prices:Object.fromEntries(MARKET_CODES.map(market=>[market,{originalPrice:"",sellingPrice:""}]))}));
const blankPeriod = () => ({ promotionType:"monthly" as "monthly"|"custom", promotionMonth:"", effectiveFrom:"", effectiveTo:"" });
type MarketPrices = {nonCampaignOriginal:string;nonCampaignSelling:string;campaignOriginal:string;campaignSelling:string;normalLateSelling:string};
const blankMarketPrices = ():Record<MarketName,MarketPrices> => Object.fromEntries(MARKET_CODES.map(market=>[market,{nonCampaignOriginal:"",nonCampaignSelling:"",campaignOriginal:"",campaignSelling:"",normalLateSelling:""}])) as Record<MarketName,MarketPrices>;
const blankForm = (market:MarketName="MY") => ({
  name:"", markets:[market] as MarketName[],
  samePricing:false,pricingMode:"split_normal" as PricingMode,
  longTerm:false,
  campaignLongTerm:false,
  nonCampaign:blankPeriod(), campaign:{...blankPeriod(),promotionType:"custom" as const,campaignEvents:["dday"] as CampaignEvent[]},
  prices:blankMarketPrices(),
  changeNote:"Initial version",
});
const money = marketMoney;
const lineText = (line:ComponentLine) => `${line.inventorySku} ×${line.quantity}`;

function monthDates(month:string) {
  if (!/^\d{4}-\d{2}$/.test(month)) return { from:"", to:"" };
  const [year, monthNumber] = month.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  return { from:`${month}-01`, to:`${month}-${String(lastDay).padStart(2,"0")}` };
}

function campaignDates(month:string,event:CampaignEvent) {
  if (!/^\d{4}-\d{2}$/.test(month)) return { from:"", to:"" };
  const monthNumber=Number(month.slice(5));
  const [startDay,endDay]=event==="dday"?[Math.max(1,monthNumber-2),monthNumber]:event==="mid_month"?[14,15]:[24,25];
  const day=(value:number)=>String(value).padStart(2,"0");
  return {from:`${month}-${day(startDay)}`,to:`${month}-${day(endDay)}`};
}

function campaignEventForDates(from:string,to:string):CampaignEvent|null {
  const month=from.slice(0,7);
  return (["dday","mid_month","payday"] as CampaignEvent[]).find(event=>{
    const dates=campaignDates(month,event);
    return dates.from===from&&dates.to===to;
  })??null;
}

function packageMonthLabel(month:string) {
  const parsed=/^\d{4}-\d{2}$/.test(month)?new Date(month+"-01T00:00:00Z"):null;
  return parsed&&!Number.isNaN(parsed.getTime())?parsed.toLocaleString("en-US",{month:"long",year:"numeric",timeZone:"UTC"}):"Campaign";
}
function shortMonthLabel(month:string) {
  const parsed=/^\d{4}-\d{2}$/.test(month)?new Date(month+"-01T00:00:00Z"):null;
  return parsed&&!Number.isNaN(parsed.getTime())?parsed.toLocaleString("en-US",{month:"short",year:"numeric",timeZone:"UTC"}):month;
}
function displayDate(date:string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(date)?`${date.slice(8,10)}/${date.slice(5,7)}/${date.slice(0,4)}`:date;
}
function normalPeriodLabel(lines:PriceSchedule[]) {
  const months=lines.filter(line=>line.promotionType==="monthly"&&line.effectiveFrom===monthDates(line.effectiveFrom.slice(0,7)).from&&line.effectiveTo===monthDates(line.effectiveFrom.slice(0,7)).to).map(line=>line.effectiveFrom.slice(0,7));
  if(months.length===lines.length) return [...new Set(months)].sort().map(shortMonthLabel).join(" | ");
  return lines.map(line=>`${displayDate(line.effectiveFrom)}–${line.effectiveTo?displayDate(line.effectiveTo):"Ongoing"}`).join(" | ");
}

function packageCampaignMonths(from:string,to:string|null) {
  const event=campaignEventForDates(from,to??"");
  const label=event?recurringEventLabels[event]:"Campaign Day";
  if(!to)return [{month:"Every month",label}];
  const first=from.slice(0,7),last=to.slice(0,7);
  if(!/^\d{4}-\d{2}$/.test(first)||!/^\d{4}-\d{2}$/.test(last)||last<first)return [{month:first,label}];
  const months:{month:string;label:string}[]=[];
  let year=Number(first.slice(0,4)),month=Number(first.slice(5));
  for(let count=0;count<36;count++){
    const key=`${year}-${String(month).padStart(2,"0")}`;
    if(key>last)break;
    months.push({month:key,label});
    if(key===last)break;
    if(++month===13){year++;month=1;}
  }
  if(months.at(-1)?.month!==last)months.push({month:"Every month",label});
  return months;
}

function PackagePriceSummary({item,country="all"}:{item:PackageItem;country?:"all"|MarketCode}) {
  const schedules=item.priceSchedules??[];
  const markets=MARKET_CODES.filter(market=>(country==="all"||country===market)&&(schedules.some(line=>line.market===market)||item.recurringCampaign?.events.some(event=>event.prices[market])));
  return <div className="package-market-prices">{markets.map(market=>{
    const marketSchedules=schedules.filter(line=>line.market===market);
    const halves=normalPeriodAmounts(readNormalMonthlyRule(item.calculatorSettings),market);

    const campaign=item.recurringCampaign
      ? item.recurringCampaign.events.flatMap(event=>event.prices[market]?[{...event.prices[market]!,months:[{month:"Every month",label:recurringEventLabels[event.id]}]}]:[])
      : marketSchedules.filter(line=>line.priceType==="campaign").map(line=>({...line,months:packageCampaignMonths(line.effectiveFrom,line.effectiveTo)}));
    const groups=new Map<string,{originalPrice:number;sellingPrice:number;normal:boolean;normalLines:PriceSchedule[];campaignMonths:Map<string,Set<string>>}>();
    const add=(originalPrice:number,sellingPrice:number,isNormal:boolean,months:{month:string;label:string}[]=[],normalLine?:PriceSchedule)=>{
      if(!Number.isFinite(originalPrice)||!Number.isFinite(sellingPrice))return;
      const key=`${Math.round(originalPrice*100)}:${Math.round(sellingPrice*100)}`;
      const group=groups.get(key)??{originalPrice,sellingPrice,normal:false,normalLines:[],campaignMonths:new Map<string,Set<string>>()};
      if(isNormal)group.normal=true;
      if(normalLine)group.normalLines.push(normalLine);
      for(const {month,label} of months){
        const labels=group.campaignMonths.get(month)??new Set<string>();
        labels.add(label);
        group.campaignMonths.set(month,labels);
      }
      groups.set(key,group);
    };
    marketSchedules.filter(line=>line.priceType==="non_campaign").forEach(line=>add(line.originalPrice,line.sellingPrice,true,[],line));
    campaign.forEach(line=>add(line.originalPrice,line.sellingPrice,false,line.months));
    const sharedPrice=groups.size===1?[...groups.values()][0]:undefined;
    // Check every saved price, including both Normal halves, before collapsing the display.
    const oneSharedPrice=Boolean(sharedPrice)&&campaign.length>0&&marketSchedules.some(line=>line.priceType==="non_campaign")
      &&halves.every(line=>Math.round(line.originalPrice*100)===Math.round(sharedPrice!.originalPrice*100)
        &&Math.round(line.sellingPrice*100)===Math.round(sharedPrice!.sellingPrice*100));
    if(halves.length&&!oneSharedPrice)return <div className="package-market-column" key={market}><h4>{market} <small>{MARKET_CONFIG[market].symbol}</small></h4>{[halves[0],{period:'campaign' as const,...(item.recurringCampaign?.events[0]?.prices[market]??marketSchedules.find(s=>s.priceType==='campaign'))},halves[1]].map(p=><div className="package-market-price-row" key={p.period}><div className="package-market-price-head"><span>{pricingPeriodLabels[p.period]}</span><div className="package-market-price-values"><small>Original Price <del>{money(p.originalPrice??0,market)}</del></small><strong>{money(p.sellingPrice??0,market)}</strong></div></div><div className="package-normal-period">{p.period==='campaign'?(item.recurringCampaign?'Every month · '+item.recurringCampaign.events.map(e=>recurringEventLabels[e.id]).join(' | '):marketSchedules.filter(s=>s.priceType==='campaign').map(s=>shortMonthLabel(s.effectiveFrom.slice(0,7))+' · '+packageCampaignMonths(s.effectiveFrom,s.effectiveTo).map(v=>v.label).join(' | ')).join(' · ')):'Period: '+normalPeriodLabel(marketSchedules.filter(s=>s.priceType==='non_campaign'))}</div></div>)}</div>;
    return <div className="package-market-column" key={market}>
      <h4>{market} <small>{MARKET_CONFIG[market].symbol}</small></h4>
      {[...groups.entries()].map(([key,group])=><div className="package-market-price-row" key={key}>
        <div className="package-market-price-head">
          <span>{oneSharedPrice?"Campaign Day & Normal Day Same Price":group.normal?"Normal Day Price":"Campaign Day Price"}</span>
          <div className="package-market-price-values"><small>Original Price <del>{money(group.originalPrice,market)}</del></small><strong>{money(group.sellingPrice,market)}</strong></div>
        </div>
        {group.normalLines.length>0&&<div className="package-normal-period">Period: {normalPeriodLabel(group.normalLines)}</div>}
        {!oneSharedPrice&&group.campaignMonths.size>0&&<div className="package-campaign-months">{[...group.campaignMonths.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([month,labels])=><div className="package-campaign-month" key={month}><b>{month==="Every month"?month:shortMonthLabel(month)}</b><span>{[...labels].sort((a,b)=>["Double Day","Mid Month Madness","Payday","Campaign Day"].indexOf(a)-["Double Day","Mid Month Madness","Payday","Campaign Day"].indexOf(b)).join(" | ")}</span></div>)}</div>}
      </div>)}
    </div>;
  })}</div>;
}

export function PackageControl({ canTrackPackageUpdates = false, canExportActiveListings = false, initialHistoryId, draftOwner,calculatorBatch,onCalculatorExit,highlightedIds=[],storeId, storeName, storePlatform, canCreate=true, allowSamplePreview=false, staging=false, prefills=[], standaloneCreate:initialStandaloneCreate=false, draftStorageKey, onPrefillsAccepted }:Props) {
  const [batchStore,setBatchStore] = useState<string|null>(null);
  const [resumeDraft,setResumeDraft] = useState<CreateDraft|null>(null);
  const [localDrafts,setLocalDrafts] = useState<CreateDraft[]>([]);
  const [draftReadIssue,setDraftReadIssue] = useState(false);
  const [batchListView,setBatchListView] = useState(false);
  const standaloneCreate=initialStandaloneCreate&&!batchListView;
  const [items,setItems] = useState<PackageItem[]>([]);
  const [sampleMode,setSampleMode] = useState(false);
  const [canShowSamples,setCanShowSamples] = useState(false);
  const [loadedStoreId,setLoadedStoreId] = useState("");
  const [listState,setListState] = useState<{storeId:string;status:"loading"|"ready"|"error";error?:string}>({storeId,status:"loading"});
  const [source,setSource] = useState("");
  const [canDelete,setCanDelete] = useState(false);
  const [canExportKits,setCanExportKits] = useState(false);
  const [uploadFolderShortcuts,setUploadFolderShortcuts] = useState<DashboardUploadShortcut[]>([]);
  const [selectedKitIds,setSelectedKitIds] = useState<string[]>([]);
  const [bulkImageStore,setBulkImageStore] = useState<string|null>(null);
  const [bulkImageProject,setBulkImageProject] = useState("");
  const [bulkImagePending,setBulkImagePending] = useState(false);
  const [kitPreview,setKitPreview] = useState<KitExportPreview|null>(null);
  const [kitBusy,setKitBusy] = useState(false);
  const [kitError,setKitError] = useState("");
  const [filter,setFilter] = useState("all");
  const [search,setSearch] = useState("");
  const [durationFilter,setDurationFilter] = useState("all");
  const [countryFilter,setCountryFilter] = useState<"all"|MarketCode>("all");
  const [view,setView] = useState<"grid"|"list">("grid");
  const compactList=useSyncExternalStore(subscribeCompactList,compactListViewport,desktopListViewport);
  const catalogColumnCount=countryFilter==="all"||compactList?3:6;
  const [openDetails,setOpenDetails] = useState<string|null>(null);
  const [closedStoreGroups,setClosedStoreGroups] = useState<Set<string>>(()=>new Set());
  const [displayCount,setDisplayCount] = useState(30);
  const [showCreate,setShowCreate] = useState(false);
  const [saving,setSaving] = useState(false);
  const [packageImages,setPackageImages] = useState<PackageImageSelection>({});
  const [imageValidation,setImageValidation] = useState<Partial<Record<PackageImageSlot,PackageImageValidation>>>({});
  const [imageUploadError,setImageUploadError] = useState("");
  const [imageProject,setImageProject] = useState("");
  const [imageRetry,setImageRetry] = useState<{packageId:string;version:number}|null>(null);
  const queuedImageCount = PACKAGE_IMAGE_SLOTS.filter(slot => packageImages[slot]).length;
  const hasPackageImages = queuedImageCount > 0;
  const imageSelectionBlocked = Object.values(imageValidation).some(Boolean);
  const imageRejected = Object.values(imageValidation).includes("rejected");
  const [message,setMessage] = useState("");
  const [messageType,setMessageType] = useState<"success"|"warning"|"error">("success");
  const [formErrors,setFormErrors] = useState<FormError[]>([]);
  const [editingPackageId,setEditingPackageId] = useState<string|null>(null);
  const [editingDraft,setEditingDraft] = useState(false);
  const imageUploadsEnabled = staging || process.env.NEXT_PUBLIC_PACKAGE_DRIVE_PRODUCTION_UPLOADS_ENABLED === "1";
  const imageRetryLabel = editingPackageId && !editingDraft ? "Save Changes" : "Retry Save";
  const [editingVersion,setEditingVersion] = useState<number|null>(null);
  const [editingStore,setEditingStore] = useState<{id:string;name:string;platform?:string}|null>(null);
  const [savedDateOrigin,setSavedDateOrigin]=useState<{prices:PriceSchedule[];status:string}|null>(null);
  const lockedOriginal = Boolean(savedDateOrigin && originalPriceLocked(savedDateOrigin.status));
  const lockedMarkets = new Set(lockedOriginal ? savedDateOrigin?.prices.map(line=>line.market) : []);
  const startedDates=startedPackageDates(savedDateOrigin?.prices??[],savedDateOrigin?.status??"draft",marketDate(marketFromPlatform(editingStore?.platform??storePlatform)));
  const lockedStart=(type:PriceType)=>[...startedDates].filter(([key])=>key.endsWith(":"+type)).map(([,start])=>start).sort()[0];
  const normalStart=lockedStart("non_campaign"),campaignStart=lockedStart("campaign");
  const [openHistory,setOpenHistory] = useState<string|null>(null);
  const historyOpenId=useRef<string|null>(null);
  const pendingInitialHistory = useRef(initialHistoryId);
  const [packageEnvironment,setPackageEnvironment]=useState(staging?"staging":"production");
  const [historyResults,setHistoryResults]=useState<Record<string,{status:"loading"|"ready"|"error";history?:HistoryLine[]}>>({});
  const historyGeneration=useRef(0);
  const historyRequests=useRef(new Map<string,AbortController>());
  const listController=useRef<AbortController|null>(null);
  const [form,setForm] = useState(()=>blankForm(marketFromPlatform(storePlatform)));
  const imageMarkets = packageImageMarkets(form.markets);
  const imageStore = editingStore?.name ?? storeName;
  const imageProjectRequired = imageStore === "Mizino Premium";
  const packageImageRequired = imageUploadsEnabled && imageMarkets.length > 0 && (!editingPackageId || editingDraft);
  const canChoosePackageImages = imageUploadsEnabled && imageMarkets.length > 0 &&
    (imageProjectRequired || Boolean(packageImageDestination(imageStore, imageMarkets[0])));
  const [campaignPeriods,setCampaignPeriods] = useState<CampaignPeriod[]>([]);
  const [campaignMonths,setCampaignMonths] = useState<string[]>([]);
  const [nonCampaignMonths,setNonCampaignMonths] = useState<string[]>([]);
  const [showRecurringEndDate,setShowRecurringEndDate] = useState(false);
  const [recurringEvents,setRecurringEvents] = useState<RecurringEventDraft[]>(blankRecurringEvents);
  const [components,setComponents] = useState<ComponentLine[]>([blankLine()]);
  const catalogStoreId=editingStore?.id??storeId;
  const inventoryCatalogEnabled=Boolean(catalogStoreId)&&catalogStoreId!=="all";
  const originalInventory=useRef<ComponentLine[]>([]);
  const inventoryDuplicates=duplicateInventory(components);
  const [priceAdjustmentReason,setPriceAdjustmentReason]=useState("");
  const [priceApplication,setPriceApplication]=useState<PriceApplication|undefined>();
  const [threePeriodPrices,setThreePeriodPrices]=useState<Record<MarketName,MarketPrices>|null>(null);
  const [platforms,setPlatforms] = useState<PlatformLine[]>([{platform:"Shopee",packageSku:""}]);
  const [calculatorSettings,setCalculatorSettings] = useState<CalculatorSnapshot|null>(null);
  const hasCalculatorRecommendations=calculatorSettings?.calculationKind==="three_period_recommendations";
  const [prefillQueue,setPrefillQueue] = useState<PackagePrefill[][]>([]);
  const [prefillBatch,setPrefillBatch] = useState<PackagePrefill[]>([]);
  const createRequestId=useRef<string>("");
  const batchRequestIds=useRef<Record<string,string>>({});
  const loadSequence=useRef(0);
  const originalCampaignSchedules=useRef<PriceSchedule[]>([]);
  const originalRecurringCampaign=useRef(false);
  const hasPackageScope=Boolean(storeId);
  const hasSelectedStore=Boolean(storeId&&storeId!=="all");
  const allStoresSelected=storeId==="all";
  const draftAvailable=!!draftOwner&&canCreate&&hasSelectedStore&&!sampleMode;
  const packageDraftKey=draftAvailable?createDraftKey(draftOwner!,storeId,'packages'):undefined;
  const calculatorDraftKey=draftAvailable?createDraftKey(draftOwner!,storeId,'calculator'):undefined;
  const selectedDraft=resumeDraft&&(resumeDraft.key===packageDraftKey||resumeDraft.key===calculatorDraftKey)?resumeDraft:null;
  const activeCalculator=calculatorBatch??selectedDraft?.calculator;
  useEffect(()=>{
    if(!packageDraftKey||!calculatorDraftKey||batchStore===storeId||calculatorBatch||selectedDraft)return;
    let current=true;
    setDraftReadIssue(false);
    Promise.all([readCreateDraft(packageDraftKey),readCreateDraft(calculatorDraftKey)])
      .then(drafts=>{if(current)setLocalDrafts(drafts.filter((draft):draft is CreateDraft=>draft!==null));})
      .catch(()=>{if(current)setDraftReadIssue(true);});
    return()=>{current=false;};
  },[packageDraftKey,calculatorDraftKey,batchStore,storeId,calculatorBatch,selectedDraft]);
  const bulkImageTargets = useMemo(()=>items.filter(item => item.storeId===storeId && item.version>0 &&
    !item.pendingVersion && packageImageMarkets(sellingMarkets(item)).length &&
    (item.storeName === "Mizino Premium" || storeName === "Mizino Premium" ||
      Boolean(packageImageDestination(item.storeName ?? storeName,"MY"))))
    .map(item=>({id:item.id,name:item.name,version:item.version,
      markets:sellingMarkets(item),skus:item.platforms.map(line=>line.packageSku)})),[items,storeId,storeName]);

  function setHistoryOpen(id:string|null){historyOpenId.current=id;setOpenHistory(id);}
  function historyKey(item:PackageItem,environment=packageEnvironment){return `${environment}:${item.storeId}:${item.id}:${item.version}:${item.pendingVersion??""}`;}
  function invalidateHistory(clearState=true){
    ++historyGeneration.current;
    for(const request of historyRequests.current.values())request.abort();
    historyRequests.current.clear();
    if(clearState)setHistoryResults({});
  }
  async function requestPackageHistory(item:PackageItem,historySource=source,environment=packageEnvironment){
    if(sampleMode||historySource!=="database"||(item.historyLoaded!==false&&Array.isArray(item.history)))return;
    const key=historyKey(item,environment);
    if(historyRequests.current.has(key))return;
    const generation=historyGeneration.current;
    const controller=new AbortController();historyRequests.current.set(key,controller);
    setHistoryResults(current=>({...current,[key]:{status:"loading"}}));
    try{
      const response=await fetch(`/api/packages?storeId=${encodeURIComponent(item.storeId)}&packageId=${encodeURIComponent(item.id)}&history=1`,{cache:"no-store",signal:controller.signal});
      const data=await response.json();
      if(controller.signal.aborted||generation!==historyGeneration.current)return;
      if(!response.ok||data.packageId!==item.id||data.storeId!==item.storeId||!Array.isArray(data.history)||(data.environment&&data.environment!==environment))throw Error("History unavailable");
      setHistoryResults(current=>({...current,[key]:{status:"ready",history:data.history}}));
    }catch{
      if(!controller.signal.aborted&&generation===historyGeneration.current)setHistoryResults(current=>({...current,[key]:{status:"error"}}));
    }finally{if(historyRequests.current.get(key)===controller)historyRequests.current.delete(key);}
  }
  function toggleHistory(item:PackageItem){
    if(historyOpenId.current===item.id){setHistoryOpen(null);return;}
    setHistoryOpen(item.id);
    if(historyResults[historyKey(item)]?.status!=="ready")void requestPackageHistory(item);
  }

  function resetListScope() {
    setDisplayCount(30);setSelectedKitIds([]);setKitPreview(null);setKitError("");setHistoryOpen(null);setOpenDetails(null);setClosedStoreGroups(new Set());
  }

  async function load(afterSave=false,historyId?:string) {
    const loadStarted=performance.now();
    let loadSucceeded=false;
    listController.current?.abort();
    const controller=new AbortController();listController.current=controller;
    invalidateHistory();
    if(loadedStoreId!==storeId) resetListScope();
    const allowSamples=allowSamplePreview&&window.location.hostname==="shopee-hub-v2-260731-git-cod-e05b8d-shopeehubctg-5199s-projects.vercel.app";
    setCanShowSamples(allowSamples);
    if(!allowSamples||loadedStoreId!==storeId||!storeId)setSampleMode(allowSamples&&!standaloneCreate&&new URLSearchParams(window.location.search).get("packageSamples")==="1");
    const sequence=++loadSequence.current;
    setListState({storeId,status:"loading"});
    if (!hasPackageScope) {
      setItems([]);
      setSource("store-selection-required");
      setListState({storeId,status:"ready"});
      setCanDelete(false);
      setCanExportKits(false);
      setSelectedKitIds([]);
      setKitPreview(null);
      setKitError("");
      return;
    }
    try {
      const response = await fetch(`/api/packages?storeId=${encodeURIComponent(storeId)}&compact=1`,{cache:"no-store",signal:controller.signal});
      if (!response.ok) throw new Error("Package list unavailable");
      const data=await response.json();
      if (sequence!==loadSequence.current) return;
      if(staging&&data.environment!=="staging")throw Error("Package environment does not match Staging");
      setItems(data.packages ?? []);
      const environment=data.environment??(staging?"staging":"production");
      setPackageEnvironment(environment);
      const selectedHistory=historyId??historyOpenId.current??pendingInitialHistory.current;
      pendingInitialHistory.current = undefined;
      if(selectedHistory){const item=(data.packages??[]).find((item:PackageItem)=>item.id===selectedHistory);if(item){setHistoryOpen(selectedHistory);void requestPackageHistory(item,data.source??"",environment);}else setHistoryOpen(null);}
      setLoadedStoreId(storeId);
      setListState({storeId,status:"ready"});
      loadSucceeded=true;
      setSource(data.source ?? "");
      setCanDelete(data.canDelete === true);
      setCanExportKits(data.canExportKits === true);
      setUploadFolderShortcuts(Array.isArray(data.uploadFolderShortcuts)?data.uploadFolderShortcuts:[]);
      setSelectedKitIds([]);
      setKitPreview(null);
      setKitError("");
    } catch {
      if (sequence===loadSequence.current&&!controller.signal.aborted) {
        setListState({storeId,status:"error",error:afterSave?"Package saved, but the list could not be refreshed.":"Packages could not be loaded."});
      }
    } finally {
      if(new URLSearchParams(window.location.search).get("debugLoad")==="1")console.debug("[package-load]",JSON.stringify({durationMs:Math.round(performance.now()-loadStarted),success:loadSucceeded&&!controller.signal.aborted&&sequence===loadSequence.current,aborted:controller.signal.aborted||sequence!==loadSequence.current}));
    }
  }
  useEffect(()=>{
    void load();
    let loadedDay = marketDate(marketFromPlatform(storePlatform));
    const refreshAfterDateChange = () => {
      const today = marketDate(marketFromPlatform(storePlatform));
      if (today !== loadedDay) { loadedDay = today; void load(); }
    };
    const interval = window.setInterval(refreshAfterDateChange,60_000);
    window.addEventListener("focus",refreshAfterDateChange);
    return () => { window.clearInterval(interval); window.removeEventListener("focus",refreshAfterDateChange);listController.current?.abort();++loadSequence.current;invalidateHistory(false); };
  },[storeId,storePlatform,allowSamplePreview,standaloneCreate,staging]);

  function requestFulfillmentSheet(expectedSignature?: string) {
    return fetch("/api/packages/fulfillment-sheet", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ storeId, packageIds: selectedKitIds, expectedSignature }),
      cache: "no-store",
    });
  }

  async function previewKitExport() {
    setKitBusy(true); setKitError("");
    try {
      const response = await requestFulfillmentSheet();
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Could not validate these packages.");
      const { packageCount, rowCount, signature } = data as KitExportPreview;
      setKitPreview({ packageCount, rowCount, signature });
    } catch(error) { setKitError(error instanceof Error?error.message:"Could not validate these packages."); }
    finally { setKitBusy(false); }
  }

  async function downloadKitExport() {
    if (!kitPreview) return;
    setKitBusy(true); setKitError("");
    try {
      const response = await requestFulfillmentSheet(kitPreview.signature);
      if (!response.ok) {
        const data = await response.json().catch(() => null) as { error?: string; preview?: KitExportPreview } | null;
        if (data?.preview) setKitPreview(data.preview);
        throw new Error(data?.error ?? "Could not generate the file.");
      }
      const file = await response.blob();
      const url = URL.createObjectURL(file);
      const anchor=document.createElement("a");
      anchor.href=url;
      anchor.download=`${storeName.replace(/[^a-z0-9_-]+/gi,"-")}-Kit-Products.xls`;
      document.body.append(anchor); anchor.click(); anchor.remove();
      window.setTimeout(()=>URL.revokeObjectURL(url),60_000);
      packageUpdates.refresh();
      setKitPreview(null);
      setSelectedKitIds([]);
    } catch(error) { setKitError(error instanceof Error?error.message:"Could not generate the file."); }
    finally { setKitBusy(false); }
  }
  function groupPrefills(input:PackagePrefill[]) {
    const groups = new Map<string,PackagePrefill[]>();
    input.forEach(item=>{
      const key=batchIdentity(item);
      groups.set(key,[...(groups.get(key)??[]),item]);
    });
    return [...groups.values()];
  }
  function batchIdentity(item:PackagePrefill|undefined) { return item?.calculatorGroupId??item?.name.trim().toLowerCase()??""; }
  function readStoredBatch():StoredBatch|null {
    if (!draftStorageKey) return null;
    try {
      const saved=window.localStorage.getItem(draftStorageKey);
      return saved?JSON.parse(saved) as StoredBatch:null;
    } catch { return null; }
  }
  function saveStoredBatch(batch:StoredBatch) {
    if (!draftStorageKey) return;
    window.localStorage.setItem(draftStorageKey,JSON.stringify(batch));
  }
  function openPrefill(group:PackagePrefill[]) {
    setSampleMode(false);
    resetForm();
    const first=group[0];
    const stored=readStoredBatch();
    let recoveryUnavailable=Boolean(draftStorageKey&&!stored);
    if (stored) {
      const name=batchIdentity(first);
      const requestId=stored.requestIds?.[name]??batchRequestIds.current[name]??crypto.randomUUID();
      batchRequestIds.current[name]=requestId;
      createRequestId.current=requestId;
      try { saveStoredBatch({...stored,requestIds:{...stored.requestIds,[name]:requestId}}); }
      catch { recoveryUnavailable=true; }
    } else if (draftStorageKey) {
      createRequestId.current=batchRequestIds.current[batchIdentity(first)]??createRequestId.current;
    }
    const nonCampaign=group.find(item=>item.calculatorSettings.serviceScenario==="Non-Campaign Day")??first;
    const campaign=group.find(item=>item.calculatorSettings.serviceScenario==="Campaign Day")??first;
    const nonCampaignPrice=nonCampaign.sellingPrice.toFixed(2);
    const campaignPrice=campaign.sellingPrice.toFixed(2);
    setForm(current=>({...current,name:first.name,markets:["MY"],pricingMode:pricingMode(first.calculatorSettings.pricingMode),samePricing:first.calculatorSettings.pricingMode==="uniform",prices:{...current.prices,MY:{
      nonCampaignOriginal:"",nonCampaignSelling:nonCampaignPrice,
      campaignOriginal:"",campaignSelling:campaignPrice,normalLateSelling:group.find(item=>item.calculatorSettings.pricingPeriod==="normal_16_end")?.sellingPrice.toFixed(2)??"",
    }},changeNote:"Created from Shopee Pricing Calculator"}));
    setCalculatorSettings(first.calculatorSettings);
    setMessageType(recoveryUnavailable?"warning":"success");
    setMessage(recoveryUnavailable?"This package batch is unavailable in browser storage. Restore storage before saving so the remaining packages can be recovered.":"");
    setShowCreate(true);
  }
  useEffect(()=>{
    if (!prefills.length) return;
    const grouped=groupPrefills(prefills);
    const stored=readStoredBatch();
    const requestIds={...batchRequestIds.current,...stored?.requestIds};
    grouped.forEach(group=>{ const name=batchIdentity(group[0]); requestIds[name]??=crypto.randomUUID(); });
    batchRequestIds.current=requestIds;
    if (stored) {
      try { saveStoredBatch({...stored,requestIds}); } catch { /* Save is blocked until storage is available. */ }
    }
    openPrefill(grouped[0]);
    setPrefillQueue(grouped.slice(1));
    setPrefillBatch(prefills);
    onPrefillsAccepted?.();
  },[prefills[0]?.requestId]);

  const listLoading=!sampleMode&&hasPackageScope&&(listState.storeId!==storeId||listState.status==="loading");
  const listFailed=!sampleMode&&hasPackageScope&&listState.storeId===storeId&&listState.status==="error";
  const listReady=!listLoading&&!listFailed;
  const scopedItems=useMemo(()=>sampleMode?packageSamples(storeId||"all",storeName):(loadedStoreId===storeId?items:[]),[items,loadedStoreId,storeId,storeName,sampleMode]);
  const visible = useMemo(()=>scopedItems.filter(item =>
    (filter==="all"||item.status===filter) &&
    (durationFilter==="all"||packageDuration(item)===durationFilter) &&
    (countryFilter==="all"||sellingMarkets(item).includes(countryFilter)) &&
    `${item.packageSku} ${item.name} ${item.platforms?.map(platform=>platform.packageSku).join(" ")}`.toLowerCase().includes(search.toLowerCase())
  ),[scopedItems,filter,search,durationFilter,countryFilter]);
  const focusedPackage = initialHistoryId && visible.find(item => item.id === initialHistoryId);
  const displayed = focusedPackage
    ? [focusedPackage, ...visible.filter(item => item.id !== focusedPackage.id)].slice(0, displayCount)
    : visible.slice(0, displayCount);
  const badgeStore = canTrackPackageUpdates && hasSelectedStore && !sampleMode && listReady && loadedStoreId === storeId && source === "database" ? storeId : "";
  const packageUpdates = usePackageChangeBadges(badgeStore, displayed);
  const displayedStoreGroups = new Map<string, PackageItem[]>();
  for (const item of displayed) {
    const groupKey = allStoresSelected ? item.storeProjectId ?? item.storeId : storeId;
    const group = displayedStoreGroups.get(groupKey);
    if (group) group.push(item);
    else displayedStoreGroups.set(groupKey,[item]);
  }
  const active = scopedItems.filter(item=>item.status==="active").length;
  const scheduled = scopedItems.filter(item=>item.status==="scheduled").length;
  const drafts = scopedItems.filter(item=>item.status==="draft"||item.status==="review").length;

  function resetForm() {
    setPackageImages({});
    setImageValidation({});
    setImageUploadError("");
    setImageProject("");
    setImageRetry(null);
    setPriceApplication(undefined);setThreePeriodPrices(null);
    originalCampaignSchedules.current=[];
    originalRecurringCampaign.current=false;
    setCampaignPeriods([]);
    setCampaignMonths([]);
    setNonCampaignMonths([]);
    setShowRecurringEndDate(false);
    setRecurringEvents(blankRecurringEvents());
    createRequestId.current=crypto.randomUUID();
    setEditingPackageId(null);
    setEditingDraft(false);
    setEditingVersion(null);
    setEditingStore(null);
    setSavedDateOrigin(null);
    setForm(blankForm(marketFromPlatform(storePlatform)));
    setComponents([blankLine()]);
    setPriceAdjustmentReason("");
    setPlatforms([{platform:"Shopee",packageSku:""}]);
    setCalculatorSettings(null);
    setFormErrors([]);
  }

  function closeCreate() {
    if (standaloneCreate) {
      window.close();
      return;
    }
    setShowCreate(false);
    setPrefillQueue([]);
    setPrefillBatch([]);
    resetForm();
  }

  function togglePlatform(platform:PlatformName) {
    setPlatforms(current => current.some(item=>item.platform===platform)
      ? current.filter(item=>item.platform!==platform)
      : [...current,{platform,packageSku:""}]);
  }

  function addPlatformListing(platform:PlatformName) {
    setPlatforms(current=>[...current,{platform,packageSku:""}]);
  }

  function updatePlatformSku(index:number,packageSku:string) {
    setPlatforms(current=>current.map((item,itemIndex)=>itemIndex===index?{...item,packageSku}:item));
  }

  function removePlatformListing(index:number) {
    setPlatforms(current=>current.filter((_,itemIndex)=>itemIndex!==index));
  }

  function updatePromotionMonth(period:"nonCampaign"|"campaign",month:string) {
    const dates = period==="campaign"?campaignDates(month,form.campaign.campaignEvents[0]??"dday"):monthDates(month);
    setForm(current=>({...current,[period]:{...current[period],promotionMonth:month,effectiveFrom:dates.from,effectiveTo:dates.to}}));
    if(period==="nonCampaign")setNonCampaignMonths(month?[month]:[]);
  }

  function updateCampaignEvent(campaignEvent:CampaignEvent) {
    setForm(current=>{
      const selected=current.campaign.campaignEvents.includes(campaignEvent)
        ? current.campaign.campaignEvents.filter(item=>item!==campaignEvent)
        : [...current.campaign.campaignEvents,campaignEvent];
      const campaignEvents=selected.length?selected:[campaignEvent];
      const dates=campaignDates(current.campaign.promotionMonth,campaignEvents[0]);
      return {...current,campaign:{...current.campaign,campaignEvents,effectiveFrom:dates.from,effectiveTo:dates.to}};
    });
  }

  function toggleMarket(market:MarketName) {
    if (lockedMarkets.has(market)) return;
    setForm(current=>({...current,markets:current.markets.includes(market)
      ? current.markets.filter(item=>item!==market)
      : [...current.markets,market]}));
  }

  function updatePrice(market:MarketName,key:keyof ReturnType<typeof blankForm>["prices"]["MY"],value:string) {
    setForm(current=>({...current,prices:{...current.prices,[market]:{...current.prices[market],[key]:value,...(current.samePricing&&key==="nonCampaignSelling"?{campaignSelling:value,normalLateSelling:value}:{}),...(current.pricingMode==="split_normal"&&key==="nonCampaignOriginal"?{campaignOriginal:value}:{})}}}));
  }

  function recurringRule():RecurringCampaignRule|null {
    if (!form.campaignLongTerm||form.samePricing) return null;
    return {
      schema:1,startDate:form.campaign.effectiveFrom,endDate:form.campaign.effectiveTo||null,
      events:recurringEvents.filter(event=>form.campaign.campaignEvents.includes(event.id)).map(event=>({
        ...event,prices:Object.fromEntries(form.markets.map(market=>[market,{
          originalPrice:Number(lockedMarkets.has(market)
            ? event.prices[market]?.originalPrice || form.prices[market].campaignOriginal
            : form.prices[market].campaignOriginal),
          sellingPrice:Number(form.prices[market].campaignSelling),
        }])) as RecurringCampaignEvent["prices"],
      })),
    };
  }

  function activateRecurringCampaign() {
    setForm(current=>({...current,campaignLongTerm:true,campaign:{...current.campaign,promotionType:"custom",campaignEvents:current.campaign.campaignEvents.length?current.campaign.campaignEvents:["dday","mid_month","payday"],effectiveFrom:campaignStart||campaignPeriods.map(period=>period.effectiveFrom).sort()[0]||current.campaign.effectiveFrom||monthDates(current.campaign.promotionMonth).from,effectiveTo:""}}));
  }

  function recurringCampaignEditor() {
    return <div className="recurring-campaign-editor">
      <div className="date-fields"><label>Start Date<input type="date" disabled={Boolean(campaignStart)} value={form.campaign.effectiveFrom} onChange={event=>setForm(current=>({...current,campaign:{...current.campaign,effectiveFrom:event.target.value}}))}/></label><span>Ongoing every month</span></div>
      <fieldset className="recurring-event-options"><legend>Campaign Events · Multi-Select</legend>{recurringEvents.map(event=>{
        const selected=form.campaign.campaignEvents.includes(event.id);
        return <label className={`recurring-event${selected?" selected":""}`} key={event.id}><input type="checkbox" checked={selected} onChange={()=>setForm(current=>({...current,campaign:{...current.campaign,campaignEvents:selected?current.campaign.campaignEvents.filter(id=>id!==event.id):[...current.campaign.campaignEvents,event.id]}}))}/><b>{recurringEventLabels[event.id]}</b></label>;
      })}</fieldset>
      {editingPackageId&&<div className="recurring-end-date-control">{showRecurringEndDate||form.campaign.effectiveTo?<><label>End Date<input type="date" value={form.campaign.effectiveTo} min={form.campaign.effectiveFrom} onChange={event=>setForm(current=>({...current,campaign:{...current.campaign,effectiveTo:event.target.value}}))}/></label><button type="button" onClick={()=>{setShowRecurringEndDate(false);setForm(current=>({...current,campaign:{...current.campaign,effectiveTo:""}}));}}>Keep Ongoing</button></>:<button type="button" onClick={()=>setShowRecurringEndDate(true)}>Set End Date</button>}</div>}
    </div>;
  }

  function finiteCampaignEditor() {
    const events:CampaignEvent[]=["dday","mid_month","payday"];
    const labels:Record<CampaignEvent,string>={dday:"Double Day",mid_month:"Mid Month Madness",payday:"Payday"};
    const addSelectedMonth=(month:string)=>{
      if(!month||campaignMonths.includes(month)||campaignStart&&month<campaignStart.slice(0,7))return;
      setCampaignMonths(current=>[...current,month].sort());
      if(form.nonCampaign.promotionType==="monthly"&&!form.longTerm)setNonCampaignMonths(current=>current.includes(month)?current:[...current,month].sort());
      else if(!form.longTerm){
        const end=monthDates(month).to;
        setForm(current=>current.nonCampaign.effectiveTo&&current.nonCampaign.effectiveTo<end?{...current,nonCampaign:{...current.nonCampaign,effectiveTo:end}}:current);
      }
    };
    const addMonth=()=>{
      const last=campaignMonths.at(-1)||form.campaign.promotionMonth||new Date().toISOString().slice(0,7);
      const [year,month]=last.split("-").map(Number);
      let offset=campaignMonths.length?0:-1;
      let next="";
      do {next=new Date(Date.UTC(year,month+offset++,1)).toISOString().slice(0,7);} while(campaignMonths.includes(next));
      addSelectedMonth(next);
    };
    return <div className="campaign-date-controls campaign-month-editor">
      <label>Add a Campaign month<input type="month" min={campaignStart?.slice(0,7)} value="" onChange={event=>addSelectedMonth(event.target.value)}/></label>
      {campaignPeriods.length===1&&!campaignEventForDates(campaignPeriods[0].effectiveFrom,campaignPeriods[0].effectiveTo)&&<div className="date-fields"><label>Start Date<input type="date" disabled={Boolean(campaignStart)} value={campaignPeriods[0].effectiveFrom} onChange={event=>setCampaignPeriods(current=>current.map(line=>({...line,effectiveFrom:event.target.value})))}/></label><label>End Date<input type="date" min={campaignPeriods[0].effectiveFrom} value={campaignPeriods[0].effectiveTo} onChange={event=>setCampaignPeriods(current=>current.map(line=>({...line,effectiveTo:event.target.value})))}/></label></div>}
      {campaignMonths.map(month=>{
        const monthPeriods=campaignPeriods.filter(period=>period.effectiveFrom.slice(0,7)===month);
        const monthName=new Date(month+"-01T00:00:00Z").toLocaleString("en-US",{month:"long",year:"numeric",timeZone:"UTC"});
        return <div className="campaign-month-card" key={month}>
          <div className="campaign-month-head"><strong>{monthName}</strong><button type="button" onClick={()=>{setCampaignMonths(current=>current.filter(value=>value!==month));setCampaignPeriods(current=>current.filter(period=>period.effectiveFrom.slice(0,7)!==month));}} disabled={Boolean(campaignStart&&month===campaignStart.slice(0,7))} aria-label={"Remove "+month+" Campaign month"}>Remove month</button></div>
          <fieldset><legend>Campaign Events · Multi-Select</legend>{events.map(event=>{
            const dates=campaignDates(month,event);
            const selected=monthPeriods.some(period=>period.effectiveFrom===dates.from&&period.effectiveTo===dates.to);
            return <label key={event} className={selected?"selected":""}><input type="checkbox" checked={selected} disabled={Boolean(campaignStart&&dates.from<=campaignStart)} onChange={()=>setCampaignPeriods(current=>selected?current.filter(period=>!(period.effectiveFrom===dates.from&&period.effectiveTo===dates.to)):[...current.filter(period=>campaignEventForDates(period.effectiveFrom,period.effectiveTo)||!(period.effectiveFrom.slice(0,7)===month||period.effectiveFrom<=dates.to&&dates.from<=period.effectiveTo)),{effectiveFrom:dates.from,effectiveTo:dates.to}])}/><span><b>{labels[event]}</b></span></label>;
          })}</fieldset>
        </div>;
      })}
      <button type="button" onClick={addMonth}>+ Add Campaign Month</button>
      <small>Adding a Campaign month also covers that month with the Normal Day price.</small>
    </div>;
  }

  function priceSchedules():PriceScheduleInput[] {
    const schedules:PriceScheduleInput[]=[];
    const existingMarkets=lockedOriginal ? form.markets.filter(market=>lockedMarkets.has(market)) : form.markets;
    existingMarkets.forEach(market=>{
      const nonCampaign:PriceScheduleInput={market,priceType:"non_campaign",originalPrice:form.prices[market].nonCampaignOriginal,sellingPrice:form.prices[market].nonCampaignSelling,promotionType:form.nonCampaign.promotionType,effectiveFrom:form.nonCampaign.effectiveFrom,effectiveTo:form.longTerm?null:form.nonCampaign.effectiveTo};
      const normalLines=form.longTerm||form.nonCampaign.promotionType!=="monthly"?[nonCampaign]:nonCampaignMonths.map(month=>({...nonCampaign,promotionType:"monthly" as const,effectiveFrom:monthDates(month).from,effectiveTo:monthDates(month).to}));
      schedules.push(...normalLines);
      const campaignOriginal=form.samePricing?nonCampaign.originalPrice:form.prices[market].campaignOriginal;
      const campaignSelling=form.samePricing?nonCampaign.sellingPrice:form.prices[market].campaignSelling;
      if (!form.samePricing&&form.campaignLongTerm) {
        schedules.push({market,priceType:"campaign",originalPrice:campaignOriginal,sellingPrice:campaignSelling,promotionType:"custom",effectiveFrom:form.campaign.effectiveFrom,effectiveTo:form.campaign.effectiveTo||null});
        return;
      }
      if (editingPackageId) {
        const retained=originalCampaignSchedules.current.filter(line=>line.market===market);
        if (form.samePricing) {
          if (retained.length) retained.forEach(line=>schedules.push({...line,originalPrice:campaignOriginal,sellingPrice:campaignSelling}));
          else normalLines.forEach(line=>schedules.push({...line,priceType:"campaign"}));
          return;
        }
        const first=retained[0];
        const pricesEdited=Boolean(first)&&(
          Number(campaignOriginal)!==first.originalPrice||Number(campaignSelling)!==first.sellingPrice
        );
        campaignPeriods.forEach(period=>{
          const existing=period.originalFrom===undefined?undefined:retained.find(line=>line.effectiveFrom===period.originalFrom&&line.effectiveTo===period.originalTo);
          schedules.push({...(existing??first??nonCampaign),
            market,priceType:"campaign",promotionType:existing?.promotionType??"custom",
            originalPrice:!pricesEdited&&existing?String(existing.originalPrice):campaignOriginal,
            sellingPrice:!pricesEdited&&existing?String(existing.sellingPrice):campaignSelling,
            effectiveFrom:period.effectiveFrom,effectiveTo:period.effectiveTo,
          });
        });
        return;
      }
      if (form.samePricing) {
        normalLines.forEach(line=>schedules.push({...line,priceType:"campaign"}));
        return;
      }
      campaignPeriods.forEach(period=>{
        schedules.push({market,priceType:"campaign",originalPrice:campaignOriginal,sellingPrice:campaignSelling,promotionType:"custom",effectiveFrom:period.effectiveFrom,effectiveTo:period.effectiveTo});
      });
    });
    if (!lockedOriginal || !savedDateOrigin) return schedules;
    // New selling markets use the existing package's shared dates and their own prices.
    const sharedPeriods=schedules.filter(line=>line.market===existingMarkets[0]);
    for (const market of form.markets.filter(market=>!lockedMarkets.has(market))) {
      const prices=form.prices[market];
      for (const period of sharedPeriods) {
        const normal=period.priceType==="non_campaign"||form.samePricing;
        schedules.push({
          ...period,market,
          originalPrice:normal?prices.nonCampaignOriginal:prices.campaignOriginal,
          sellingPrice:normal?prices.nonCampaignSelling:prices.campaignSelling,
        });
      }
    }
    return schedules.map(line=>{
      const original=lockedMarkets.has(line.market)?savedOriginalPrice(savedDateOrigin.prices,line):undefined;
      return original===undefined?line:{...line,originalPrice:String(original)};
    });
  }

  function validateForm() {
    const errors:FormError[]=[];
    const addError=(section:FormSection,message:string)=>errors.push({section,message});
    if(savedDateOrigin){
      const schedules=priceSchedules();
      const changed=changedPackageStart(savedDateOrigin.prices,schedules,savedDateOrigin.status,marketDate(marketFromPlatform(editingStore?.platform??storePlatform)));
      if(changed)addError("Pricing & Promotion",changed);
      if(schedules.some(line=>lockedMarkets.has(line.market)&&Number(line.sellingPrice)>Number(line.originalPrice))){
        addError("Pricing & Promotion","Disc Price must be at or below the saved Original Price in every period.");
      }
    }
    if (!form.name.trim()) addError("Package Details","Enter a package name.");
    if (!form.markets.length) addError("Package Details","Select at least one selling market.");
    if (!platforms.length) addError("Package Details","Select at least one sales platform.");
    platforms.forEach((line,index)=>{
      if (!line.packageSku.trim()) addError("Package Details",`Enter the SKU for ${line.platform} listing ${platforms.filter((item,itemIndex)=>item.platform===line.platform&&itemIndex<=index).length}.`);
    });
    const normalizedPlatformSkus=platforms.map(line=>line.packageSku.trim().toLowerCase()).filter(Boolean);
    if (new Set(normalizedPlatformSkus).size!==normalizedPlatformSkus.length) addError("Package Details","Each platform listing SKU must be unique.");

    const validatePeriod=(label:string,period:typeof form.nonCampaign)=>{
      if ((label==="Non-Campaign"&&form.longTerm)||(label==="Campaign"&&form.campaignLongTerm)) {
        if (!period.effectiveFrom) addError("Pricing & Promotion",`Choose a ${label} Long-term Package start date.`);
        return;
      }
      if (period.promotionType==="monthly"&&!period.promotionMonth) addError("Pricing & Promotion",`Select the ${label} promotion month.`);
      if (period.promotionType==="custom"&&(!period.effectiveFrom||!period.effectiveTo)) addError("Pricing & Promotion",`Enter both ${label} start and end dates.`);
      if (period.effectiveFrom&&period.effectiveTo&&period.effectiveTo<period.effectiveFrom) addError("Pricing & Promotion",`${label} end date cannot be before its start date.`);
    };
    if(!form.longTerm&&form.nonCampaign.promotionType==="monthly"){
      if(!nonCampaignMonths.length)addError("Pricing & Promotion","Select at least one Normal Day month.");
      if(nonCampaignMonths.some(month=>!/^\d{4}-\d{2}$/.test(month)))addError("Pricing & Promotion","Choose a valid Normal Day month.");
    } else validatePeriod("Non-Campaign",form.nonCampaign);
    {
      if (form.campaignLongTerm&&!form.samePricing) {
        try { validateRecurringCampaign(recurringRule(),form.markets); }
        catch(error) { addError("Pricing & Promotion",error instanceof Error?error.message:"Check the monthly Campaign events."); }
      } else if (!form.samePricing) {
        if (!campaignPeriods.length) addError("Pricing & Promotion","Add at least one Campaign date range.");
        if(!form.longTerm&&form.nonCampaign.promotionType==="monthly"&&campaignMonths.some(month=>!nonCampaignMonths.includes(month)))addError("Pricing & Promotion","Every Campaign month must also be selected under Normal Day.");
        campaignMonths.forEach(month=>{if(!campaignPeriods.some(period=>period.effectiveFrom.slice(0,7)===month)) addError("Pricing & Promotion","Select an event or keep custom dates for "+month+".");});
        campaignPeriods.forEach((period,index)=>{
          if (!period.effectiveFrom||!period.effectiveTo) addError("Pricing & Promotion",`Enter both dates for Campaign period ${index+1}.`);
          else if (period.effectiveTo<period.effectiveFrom) addError("Pricing & Promotion",`Campaign period ${index+1} end date cannot be before its start date.`);
        });
        const keys=campaignPeriods.map(period=>`${period.effectiveFrom}|${period.effectiveTo}`);
        if (new Set(keys).size!==keys.length) addError("Pricing & Promotion","Campaign date ranges must be unique.");
        if (campaignPeriods.some((period,index)=>period.originalFrom===undefined&&campaignPeriods.some((other,otherIndex)=>otherIndex!==index&&period.effectiveFrom<=other.effectiveTo&&other.effectiveFrom<=period.effectiveTo))) addError("Pricing & Promotion","New Campaign events cannot overlap saved dates. Remove saved custom dates before selecting events inside the same range.");
      }
    }

    if(form.samePricing&&hasCalculatorRecommendations&&threePeriodPrices&&!priceApplication)addError("Pricing & Promotion","Choose which price to use for the whole month.");
    form.markets.forEach(market=>{
      const validatePrice=(label:string,originalValue:string,sellingValue:string)=>{
        const original=Number(originalValue);
        const selling=Number(sellingValue);
        if (!originalValue||!Number.isFinite(original)||original<=0) addError("Pricing & Promotion",`Enter a valid ${market} ${label} original price.`);
        if (!sellingValue||!Number.isFinite(selling)||selling<=0) addError("Pricing & Promotion",`Enter a valid ${market} ${label} selling price.`);
        if (original>0&&selling>original) addError("Pricing & Promotion",`${market} ${label} selling price cannot be higher than the original price.`);
      };
      validatePrice("Non-Campaign",form.prices[market].nonCampaignOriginal,form.prices[market].nonCampaignSelling);
      if(form.pricingMode==="split_normal")validatePrice("Normal 16th–End",form.prices[market].nonCampaignOriginal,form.prices[market].normalLateSelling);
      if (!form.samePricing) validatePrice("Campaign",form.prices[market].campaignOriginal,form.prices[market].campaignSelling);
    });

    if(components.length>MAX_INVENTORY_ITEMS)addError("Inventory Items",`Use up to ${MAX_INVENTORY_ITEMS} inventory items.`);
    if(!editingPackageId||!inventoryLinesUnchanged(originalInventory.current,components))inventoryDuplicates.forEach(d=>addError("Inventory Items",d.message));
    if (!components.length) addError("Inventory Items","Add at least one OXM inventory item.");
    components.forEach((line,index)=>{
      if (!line.inventorySku.trim()) addError("Inventory Items",`Enter the OXM inventory SKU for item ${index+1}.`);
      if (!line.name.trim()) addError("Inventory Items",`Enter the name for inventory item ${index+1}.`);
      if (!Number.isInteger(line.quantity)||line.quantity<1) addError("Inventory Items",`Enter a whole-number quantity of at least 1 for inventory item ${index+1}.`);
    });
    if (!form.changeNote.trim()) addError("Package Details","Enter a change note explaining this package version.");
    setFormErrors(errors.filter((error,index)=>errors.findIndex(item=>item.section===error.section&&item.message===error.message)===index));
    return errors.length===0;
  }

  async function uploadExistingImages(entries:BulkImageAssignment[]) {
    const completed:string[]=[];
    const issues:string[]=[];
    if (storeName === "Mizino Premium" && !bulkImageProject) {
      return {completed,issues:["Choose Mizino Placenta or Mizino SlimPro first."]};
    }
    for (const entry of entries) {
      const item=bulkImageTargets.find(target=>target.id===entry.targetId);
      const target=item && packageImageSlotTarget(entry.slot,item.markets);
      if (!item || !target) {
        issues.push(entry.file.name+": Reload the package list and check the selected market.");
        continue;
      }
      const payload=new FormData();
      payload.set("packageId",item.id);
      payload.set("version",String(item.version));
      payload.set("existing","1");
      payload.set("market",target.market);
      payload.set("project",bulkImageProject);
      if (entry.listingSku) payload.set("listingSku",entry.listingSku);
      payload.set(target.kind,entry.file);
      try {
        const response=await fetch("/api/packages/images",{method:"POST",body:payload,signal:AbortSignal.timeout(60000)});
        if (!response.ok) {
          const result=await response.json().catch(()=>null);
          throw new Error(typeof result?.error==="string"?result.error:`Upload failed (HTTP ${response.status}).`);
        }
        completed.push(entry.key);
      } catch (error) {
        issues.push(entry.file.name+": "+(error instanceof Error?error.message:"Upload failed."));
      }
    }
    return {completed,issues};
  }

  async function sendPackageImages(saved: {packageId:string;version:number}) {
    for (const slot of PACKAGE_IMAGE_SLOTS) {
      const file = packageImages[slot];
      if (!file) continue;
      const target = packageImageSlotTarget(slot, imageMarkets);
      if (!target) throw new Error("Review the selling markets for the selected images.");
      const payload = new FormData();
      payload.set("packageId", saved.packageId);
      payload.set("version", String(saved.version));
      payload.set("project", imageProject);
      payload.set("market", target.market);
      payload.set(target.kind, file);
      const response = await fetch("/api/packages/images", {
        method: "POST", body: payload, signal: AbortSignal.timeout(60000),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => null);
        throw new Error(typeof result?.error === "string" ? result.error : `Drive upload failed (HTTP ${response.status}). Try again.`);
      }
    }
  }

  async function save(mode:"draft"|"publish") {
    if (saving || imageSelectionBlocked) return;
    setImageUploadError("");
    if (imageRetry) {
      setSaving(true);
      try {
        await sendPackageImages(imageRetry);
        setImageRetry(null);
        setPackageImages({});
        setFormErrors([]);
        setMessageType("success");
        setMessage(`Images uploaded to Drive · Version ${imageRetry.version}`);
        if (editingPackageId && !editingDraft) {
          setHistoryOpen(imageRetry.packageId);
          closeCreate();
        }
        void load(true,imageRetry.packageId);
      } catch (error) {
        setImageUploadError(`Version ${imageRetry.version} was saved. ${error instanceof Error ? error.message : "Image upload failed."} Click ${imageRetryLabel} to retry the images.`);
      } finally {
        setSaving(false);
      }
      return;
    }
    if (!validateForm()) return;
    if (mode === "publish" && packageImageRequired && !canChoosePackageImages) {
      setImageUploadError(`${imageStore}: Ask your Dashboard administrator to set up a Dashboard Upload folder before creating packages.`);
      return;
    }
    if (mode === "publish" && packageImageRequired && !packageImages.package) {
      setImageUploadError("Add a package image before creating this package. A main image is optional.");
      return;
    }
    if (hasPackageImages && (!canChoosePackageImages ||
        PACKAGE_IMAGE_SLOTS.some(slot => packageImages[slot] && !packageImageSlotTarget(slot, imageMarkets)))) {
      setImageUploadError("Review selling markets before saving with the selected images.");
      return;
    }
    if (hasPackageImages && imageProjectRequired && !imageProject) {
      setImageUploadError("Choose Mizino Placenta or Mizino SlimPro before saving with images.");
      return;
    }
    if (draftStorageKey && prefillBatch.length) {
      let stored=readStoredBatch();
      if (!stored) {
        try {
          saveStoredBatch({prefills:prefillBatch,storeId,requestIds:batchRequestIds.current});
          stored=readStoredBatch();
        } catch { /* Keep the current package open for retry. */ }
      }
      if (stored?.requestIds?.[batchIdentity(prefillBatch[0])]!==createRequestId.current) {
        setFormErrors([{section:"Saving",message:"This package batch could not be verified in browser storage. Restore storage and reload before saving."}]);
        return;
      }
    }
    setSaving(true);
    setMessage("");
    setFormErrors([]);
    try {
      if (hasPackageImages) {
        try {
          await checkPackageImageFolders(editingStore?.id ?? storeId, PACKAGE_IMAGE_SLOTS.flatMap(slot => {
            const target = packageImages[slot] && packageImageSlotTarget(slot, imageMarkets);
            return target ? [{ market: target.market, project: imageProject }] : [];
          }));
        } catch (error) {
          setImageUploadError(error instanceof Error ? error.message : "Drive could not be checked before saving.");
          return;
        }
      }
      const clientRequestId=editingPackageId?undefined:(createRequestId.current ||= crypto.randomUUID());
      const schedules=priceSchedules();
      const campaignLines=schedules.filter(line=>line.priceType==="campaign");
      const response = await fetch("/api/packages",{
        method:"POST",
        headers:{"Content-Type":"application/json"},
        body:JSON.stringify({priceApplication,priceAdjustmentReason,name:form.name,mode,clientRequestId,...(inventoryCatalogEnabled?{captureInventory:true}:{}),markets:form.markets,changeNote:form.changeNote,
          pricingMode:form.samePricing?"uniform":form.pricingMode,normalMonthlyRule:form.pricingMode==="split_normal"?{schema:1,prices:Object.fromEntries(form.markets.map(m=>[m,{early:{originalPrice:Number(form.prices[m].nonCampaignOriginal),sellingPrice:Number(form.prices[m].nonCampaignSelling)},late:{originalPrice:Number(form.prices[m].nonCampaignOriginal),sellingPrice:Number(form.prices[m].normalLateSelling)}}]))}:null,priceSchedules:schedules,samePricing:form.samePricing,longTerm:form.longTerm,campaignLongTerm:form.campaignLongTerm||campaignLines.length>0&&campaignLines.every(line=>line.effectiveTo===null),recurringCampaign:recurringRule(),storeId:editingStore?.id??storeId,storeName:editingStore?.name??storeName,components,platforms,packageId:editingPackageId,expectedVersion:editingVersion??undefined,
          calculatorSettings:calculatorSettings?{scenarios:prefillBatch.filter(item=>batchIdentity(item)===batchIdentity(prefillBatch[0])).map(item=>item.calculatorSettings)}:null}),
      });
      const data = await response.json().catch(()=>null);
      if (!response.ok && !data?.savedAsDraft) {
        if (editingPackageId && data?.packageId && data?.version) {
          setMessageType("warning");
          setMessage(data.error ?? "Changes are saved in history and awaiting Google Sheet sync. Use Retry Sheet Sync on the package card.");
          await load(false,editingPackageId);
          setShowCreate(false);
          resetForm();
          return;
        }
        const apiErrors=Array.isArray(data?.errors)?data.errors.filter((error:unknown):error is FormError=>Boolean(error&&typeof error==="object"&&"section" in error&&"message" in error)):
          [{section:(data?.section??"Saving") as FormSection,message:data?.error??`We could not save the package (error ${response.status}). Please try again.`}];
        setFormErrors(apiErrors.length?apiErrors:[{section:"Saving",message:"We could not save the package. Please try again."}]);
        return;
      }
      let uploadedImages = false;
      if (hasPackageImages) {
        if (typeof data?.packageId !== "string" || !Number.isSafeInteger(data.version) || data.version < 1) {
          setImageUploadError("The saved version could not be confirmed. Check the package history before trying again.");
          return;
        }
        const saved = {packageId: data.packageId as string, version: data.version as number};
        try {
          await sendPackageImages(saved);
          uploadedImages = true;
          setPackageImages({});
        } catch (error) {
          setImageRetry(saved);
          setImageUploadError(`Version ${saved.version} was saved. ${error instanceof Error ? error.message : "Image upload failed."} Click ${imageRetryLabel} to retry the images.`);
          return;
        }
      }
      const savedMessage=data?.savedAsDraft?data.error:mode==="draft"
        ? `Draft saved · Version ${data.version} · not sent to Google Sheet`
        : editingPackageId&&!editingDraft?`Changes saved · Version ${data.version} · View History to review the edit`
        : `Package created · Version ${data.version} · Google Sheet synced`;
      if (editingPackageId) setHistoryOpen(editingPackageId);
      const next = prefillQueue[0];
      const currentName=batchIdentity(prefillBatch[0]);
      const remaining=prefillBatch.filter(item=>batchIdentity(item)!==currentName);
      const stored=readStoredBatch();
      let recoveryFailed=Boolean(draftStorageKey&&prefillBatch.length&&(
        !stored || stored.requestIds?.[currentName]!==clientRequestId || !stored.prefills?.some(item=>batchIdentity(item)===currentName)
      ));
      if (stored&&!recoveryFailed) {
        try {
          if (remaining.length) saveStoredBatch({...stored,prefills:remaining});
          else window.localStorage.removeItem(draftStorageKey!);
        } catch { recoveryFailed=true; }
      }
      if (recoveryFailed) {
        setMessageType("warning");
        setMessage(`${savedMessage}. Browser storage could not record the batch progress. Retry this save after storage is available; the request ID prevents a duplicate package.`);
        void load(true,editingPackageId??undefined);
        return;
      }
      if (next) {
        setPrefillQueue(current=>current.slice(1));
        setPrefillBatch(remaining);
        openPrefill(next);
      } else {
        if (standaloneCreate) {
          window.location.assign(`${window.location.pathname}?section=packages`);
          return;
        }
        setShowCreate(false);
        setPrefillBatch([]);
        resetForm();
      }
      setMessageType(data?.savedAsDraft?"warning":"success");
      setMessage(uploadedImages ? `${savedMessage} · Images uploaded to Drive` : savedMessage);
      void load(true,editingPackageId??undefined);
    } catch {
      setFormErrors([{section:"Saving",message:"We could not reach the server. Check your internet connection and try again."}]);
    } finally {
      setSaving(false);
    }
  }

  async function publishDraft(item:PackageItem) {
    setSaving(true);setMessage("");
    try {
      const response=await fetch("/api/packages",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"publish",packageId:item.id})});
      const data=await response.json();
      setMessageType(response.ok?"success":"error");
      setMessage(response.ok?`${item.name} created · Google Sheet synced`:data.error??"Could not create the package.");
      await load();
    }catch{setMessageType("error");setMessage("Could not reach the server. Try again.");}
    finally{setSaving(false);}
  }

  async function retrySheetSync(item:PackageItem) {
    setSaving(true);setMessage("");
    try {
      const response=await fetch("/api/packages",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"retry",packageId:item.id})});
      const data=await response.json();
      setMessageType(response.ok?"success":"error");
      setMessage(response.ok?`${item.name} · Version ${item.pendingVersion} synced to Google Sheet`:data.error??"Could not sync the package to Google Sheet.");
      await load();
    }catch{setMessageType("error");setMessage("Could not reach the server. Try again.");}
    finally{setSaving(false);}
  }

  async function endPackage(item:PackageItem) {
    if(!window.confirm(`End ${item.name} now? It will move to Expired immediately, its end date will be today (store local time), and an email notification will be queued through Package History.`))return;
    setSaving(true);setMessage("");
    try {
      const response=await fetch("/api/packages",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({packageId:item.id,action:"end",expectedVersion:item.version})});
      const data=await response.json();
      if(!response.ok){setMessageType("error");setMessage(data.error??"Could not end the package. Refresh the list and try again.");return;}
      setMessageType(data.warning?"warning":"success");
      setMessage(data.warning??`${item.name} ended · Moved to Expired · End date: ${data.endedDate??"today (store local time)"} · Notification recorded in Package History`);
      setFilter("expired");
      await load(true);
    }catch{setMessageType("error");setMessage("Could not confirm the result. Refresh the list before trying again.");}
    finally{setSaving(false);}
  }

  async function deletePackage(item:PackageItem) {
    if(!window.confirm(`Remove ${item.name} from Packages & Pricing? Its versions and audit history will be retained.`))return;
    setSaving(true);setMessage("");
    try {
      const response=await fetch("/api/packages",{method:"DELETE",headers:{"Content-Type":"application/json"},body:JSON.stringify({packageId:item.id})});
      const data=await response.json();
      setMessageType(response.ok?"success":"error");
      setMessage(response.ok?`${item.name} removed. Its history is retained.`:data.error??"Could not remove the package.");
      if(response.ok)await load();
    }catch{setMessageType("error");setMessage("Could not reach the server. Try again.");}
    finally{setSaving(false);}
  }

  function startVersion(item:PackageItem) {
    if(item.status==="expired"){
      setMessageType("error");setMessage(expiredPackageMessage);return;
    }
    setPrefillQueue([]);
    setPrefillBatch([]);
    const stored = source === "database";
    const storedSchedules=item.priceSchedules??[];
    const legacyMarket=isMarket(item.market)?item.market:"MY";
    const fallbackSchedule=(priceType:PriceType):PriceSchedule=>({market:legacyMarket,priceType,originalPrice:stored?item.originalPrice/100:item.originalPrice,sellingPrice:stored?item.sellingPrice/100:item.sellingPrice,promotionType:item.promotionType,effectiveFrom:item.effectiveFrom,effectiveTo:item.effectiveTo??null});
    const sourceSchedules=storedSchedules.length?storedSchedules:[fallbackSchedule("non_campaign"),fallbackSchedule("campaign")];
    setSavedDateOrigin(stored?{prices:sourceSchedules,status:item.status}:null);
    const sourceMarkets=MARKET_CODES.filter(market=>sourceSchedules.some(line=>line.market===market)||item.recurringCampaign?.events.some(event=>event.prices[market]));
    const schedules=sourceMarkets.flatMap(market=>{
      const available=sourceSchedules.filter(line=>line.market===market);
      const base=available[0]??fallbackSchedule("campaign");
      return (["non_campaign","campaign"] as PriceType[]).map(priceType=>available.find(line=>line.priceType===priceType)??{...base,priceType,market});
    });
    const nc=schedules.find(line=>line.priceType==="non_campaign")??fallbackSchedule("non_campaign");
    const campaign=schedules.find(line=>line.priceType==="campaign")??fallbackSchedule("campaign");
    const markets=[...new Set(schedules.map(line=>line.market))] as MarketName[];
    const priceFor=(market:MarketName,type:PriceType)=>schedules.find(line=>line.market===market&&line.priceType===type);
    const samePricing=pricingMode(item.calculatorSettings?._pricingMode)!=='split_normal'&&(item.samePricing??markets.every(market=>{
      const nonCampaign=priceFor(market,"non_campaign");
      const campaignSchedules=sourceSchedules.filter(line=>line.market===market&&line.priceType==="campaign");
      return Boolean(nonCampaign&&campaignSchedules.length>0&&campaignSchedules.every(line=>line.originalPrice===nonCampaign.originalPrice&&line.sellingPrice===nonCampaign.sellingPrice));
    }));
    originalCampaignSchedules.current=sourceSchedules.filter(line=>line.priceType==="campaign").map(line=>({...line}));
    originalRecurringCampaign.current=Boolean(item.recurringCampaign);
    setShowRecurringEndDate(Boolean(item.recurringCampaign?.endDate));
    setRecurringEvents(recurringEventIds.map(id=>{
      const saved=item.recurringCampaign?.events.find(event=>event.id===id);
      const base=saved??defaultRecurringEvent(id);
      return {...base,prices:Object.fromEntries(markets.map(market=>[market,{
        originalPrice:String(saved?.prices[market]?.originalPrice??priceFor(market,"campaign")?.originalPrice??""),
        sellingPrice:String(saved?.prices[market]?.sellingPrice??priceFor(market,"campaign")?.sellingPrice??""),
      }])) as RecurringEventDraft["prices"]};
    }));
    const finiteCampaignPeriods=sourceSchedules.filter(line=>line.market===markets[0]&&line.priceType==="campaign").map(line=>({effectiveFrom:line.effectiveFrom,effectiveTo:line.effectiveTo??"",originalFrom:line.effectiveFrom,originalTo:line.effectiveTo??""}));
    setNonCampaignMonths(sourceSchedules.filter(line=>line.market===markets[0]&&line.priceType==="non_campaign"&&line.promotionType==="monthly").map(line=>line.effectiveFrom.slice(0,7)).sort());
    setCampaignPeriods(finiteCampaignPeriods);
    setCampaignMonths([...new Set(finiteCampaignPeriods.map(period=>period.effectiveFrom.slice(0,7)).filter(Boolean))].sort());
    setEditingPackageId(stored ? item.id : null);
    setEditingVersion(stored ? item.version : null);
    setEditingStore({id:item.storeId,name:item.storeName??storeName,platform:item.storePlatform??storePlatform});
    setForm({
      name:item.name,markets,samePricing,pricingMode:pricingMode(item.calculatorSettings?._pricingMode),longTerm:sourceSchedules.some(line=>line.priceType==="non_campaign"&&line.effectiveTo==null),campaignLongTerm:Boolean(item.recurringCampaign)||sourceSchedules.some(line=>line.priceType==="campaign"&&line.effectiveTo==null),
      nonCampaign:{promotionType:nc.promotionType,promotionMonth:nc.promotionType==="monthly"?sourceSchedules.filter(line=>line.priceType==="non_campaign").map(line=>line.effectiveFrom).sort()[0]?.slice(0,7)??"":"",effectiveFrom:sourceSchedules.filter(line=>line.priceType==="non_campaign").map(line=>line.effectiveFrom).sort()[0]??nc.effectiveFrom,effectiveTo:sourceSchedules.filter(line=>line.priceType==="non_campaign").map(line=>line.effectiveTo??"").sort().at(-1)??""},
      campaign:{promotionType:"custom",promotionMonth:campaign.effectiveFrom.slice(0,7),campaignEvents:item.recurringCampaign?.events.map(event=>event.id)??[...new Set(sourceSchedules.filter(line=>line.priceType==="campaign").map(line=>campaignEventForDates(line.effectiveFrom,line.effectiveTo??"")).filter((event):event is CampaignEvent=>event!==null))],effectiveFrom:item.recurringCampaign?.startDate??sourceSchedules.filter(line=>line.priceType==="campaign").map(line=>line.effectiveFrom).sort()[0]??campaign.effectiveFrom,effectiveTo:item.recurringCampaign?.endDate??campaign.effectiveTo??""},
      prices:Object.fromEntries(MARKET_CODES.map(market=>{const normal=priceFor(market,"non_campaign");const campaign=item.recurringCampaign?.events.find(event=>event.prices[market])?.prices[market]??priceFor(market,"campaign");return [market,{nonCampaignOriginal:String(normal?.originalPrice??""),nonCampaignSelling:String(normal?.sellingPrice??""),campaignOriginal:String(campaign?.originalPrice??""),campaignSelling:String(campaign?.sellingPrice??""),normalLateSelling:String(readNormalMonthlyRule(item.calculatorSettings)?.prices[market]?.late.sellingPrice??"")}];})) as Record<MarketName,MarketPrices>,
      changeNote:stored ? `Changes from Version ${item.version}` : "Migrated from Fulfillment Sheet",
    });
    originalInventory.current=structuredClone(item.savedComponents??item.components);
    setComponents((item.savedComponents??item.components).map(line=>({...line,uiKey:crypto.randomUUID()})));
    setPriceAdjustmentReason(String((item.calculatorSettings?._pricingEvidence as PricingEvidence|undefined)?.adjustmentReason??""));
    setPlatforms((item.platforms?.length ? item.platforms : [{platform:"Shopee" as const,packageSku:item.packageSku}]).map(line=>({...line})));
    setCalculatorSettings(null);
    setPriceApplication((item.calculatorSettings?._pricingEvidence as PricingEvidence|undefined)?.priceApplication);
    setThreePeriodPrices(null);
    setFormErrors([]);
    setEditingDraft(stored&&item.status==="draft");
    setShowCreate(true);
  }

  function renderSelection(item:PackageItem) { if(sampleMode)return null; return <>{canExportKits&&hasSelectedStore&&source==="database"&&<label className="kit-package-selector"><input type="checkbox" checked={selectedKitIds.includes(item.id)} disabled={kitBusy||item.sheetSyncStatus!=="synced"||Boolean(item.pendingVersion)||["draft","review"].includes(item.status)} onChange={event=>{setKitError("");setKitPreview(null);setSelectedKitIds(current=>event.target.checked?[...current,item.id]:current.filter(id=>id!==item.id));}} aria-label={`Select ${item.name} for fulfillment sheet`}/><span className="package-selection-label">Select for Fulfillment Sheet</span></label>}</>; }
  function renderHistory(item:PackageItem) {
    if(openHistory!==item.id)return null;
    const result=historyResults[historyKey(item)];
    const inline=item.historyLoaded!==false&&Array.isArray(item.history);
    const lines=inline?item.history:result?.history;
    if(!inline&&source==="database"&&!sampleMode&&result?.status!=="ready")return <div className="version-history">{result?.status==="error"?<div role="alert">History could not be loaded. <button type="button" onClick={()=>void requestPackageHistory(item)}>Retry history</button></div>:<p role="status">Loading history…</p>}</div>;
    return <div className="version-history">{!lines?.length?<p>No recorded history is available.</p>:lines.map(line=><details className="history-entry" key={line.version}>
        <summary><b>v{line.version}</b><span>{line.changeNote}</span><small>{line.effectiveFrom} → {line.effectiveTo || "Open Ended"} · Sheet {line.sheetSyncStatus ?? "preview"}</small></summary>
        <div className="history-entry-body">
          <p className="history-author">Changed by <strong>{line.createdBy || "Not recorded"}</strong> · <time dateTime={line.createdAt || undefined}>{packageHistoryTime(line.createdAt)}</time></p>
          <div className="history-changes"><table><caption>{line.version===1?"Initial package details":`Changes in version ${line.version}`}</caption><thead><tr><th scope="col">Field</th><th scope="col">Previous</th><th scope="col">Updated</th></tr></thead><tbody>{packageHistoryChanges(lines?.find(previous=>previous.version===line.version-1),line).map(change=><tr key={change.field}><th scope="row">{change.field}</th><td>{change.before}</td><td>{change.after}</td></tr>)}</tbody></table></div>
          <div className="history-diff"><span className="added">+ {(line.addedComponents ?? []).map(lineText).join(", ") || "No Additions"}</span><span className="removed">− {(line.removedComponents ?? []).map(lineText).join(", ") || "No Removals"}</span></div>
          <PricingEvidencePanel value={line.calculatorSettings?._pricingEvidence}/>
          {calculatorSnapshots(line.calculatorSettings).length>0&&<div className="calculator-history"><b>Calculator Snapshot</b>{calculatorSnapshots(line.calculatorSettings).map(snapshot=><section className="calculator-history-scenario" key={snapshotPeriod(snapshot)}><strong>{pricingPeriodLabels[snapshotPeriod(snapshot)]}</strong><span>{snapshot.category}</span>{snapshot.pricingGoal?<span>Goal · {snapshot.pricingGoal==="facebookPayout"?"Match Meta Order Income":snapshot.pricingGoal==="sameCustomerPrice"?"Match Meta Buyer Payment":`Lower Than Meta by ${snapshot.discountUnit==="rm"?money(snapshot.discountValue??0,"MY"):`${(snapshot.discountValue??0).toFixed(2)}%`}`}</span>:null}<span>Meta {money(snapshot.facebookPrice,"MY")} → Shopee {money(snapshot.suggestedShopeePrice,"MY")}</span>{snapshot.mainProductQuantity?<span>Main Product Qty {snapshot.mainProductQuantity} · Meta Price Per Unit {snapshot.facebookPricePerUnit==null?"—":money(snapshot.facebookPricePerUnit,"MY")} · Buyer Price Per Unit {snapshot.customerPricePerUnit==null?"—":money(snapshot.customerPricePerUnit,"MY")}</span>:null}<span>Commission {snapshot.commissionRate.toFixed(2)}% · Service {snapshot.serviceRate.toFixed(2)}% · Payout {money(snapshot.actualPayout,"MY")}</span></section>)}</div>}
        </div>
      </details>)}</div>;
  }
  function renderActions(item:PackageItem) { if(sampleMode)return <div className="package-card-foot"><button type="button" onClick={()=>toggleHistory(item)}>{openHistory===item.id?"Hide History":"View History"}</button></div>; return (<div className="package-card-foot"><span>{item.components.length} Inventory SKU Lines</span>{item.status==="expired"&&<span className="package-expired-note">{expiredPackageMessage}</span>}<button onClick={()=>toggleHistory(item)} aria-label={`${openHistory===item.id?"Hide":"View"} history for ${item.name}`}>{openHistory===item.id?"Hide History":"View History"}</button>{item.status==="draft"&&source==="database"&&<button onClick={()=>publishDraft(item)} disabled={saving} aria-label={`Create package ${item.name}`}>Create Package</button>}{item.status!=="expired"&&item.pendingVersion&&source==="database"&&<button onClick={()=>retrySheetSync(item)} disabled={saving} aria-label={`Retry Google Sheet sync for ${item.name} version ${item.pendingVersion}`}>Retry Sheet Sync</button>}{item.status!=="expired"&&!(item.pendingVersion&&source==="database")&&<button onClick={()=>startVersion(item)} disabled={saving} aria-label={`${item.status==="draft"?"Edit draft":source==="database"?"Edit package":"Migrate and edit"} ${item.name}`}>{item.status==="draft"&&source==="database"?"Edit Draft":source==="database"?"Edit / Modify":"Migrate & Edit"}</button>}{source==="database"&&item.status==="active"&&<button onClick={()=>endPackage(item)} disabled={saving||Boolean(item.pendingVersion)||item.sheetSyncStatus!=="synced"} className="package-end" aria-label={`End package ${item.name}`}>End Package</button>}{item.status!=="expired"&&canDelete&&source==="database"&&<button onClick={()=>deletePackage(item)} disabled={saving} className="package-delete" aria-label={`Remove package ${item.name}`}>Remove Package</button>}</div>); }
  function renderListPrices(item:PackageItem,market:MarketName) {
    const schedules=orderedPriceSchedules(item.priceSchedules?.filter(line=>line.market===market)??[]);
    if(readNormalMonthlyRule(item.calculatorSettings))return <PackagePriceSummary item={item} country={market}/>;
    const hasRecurringPrice=Boolean(item.recurringCampaign?.events.some(event=>event.prices[market]));
    return <>{schedules.length?schedules.map((line,index)=><div className="package-sheet-price" key={`${line.priceType}-${index}`}><span>{line.priceType==="non_campaign"?"Normal":"Campaign"}</span><strong>{money(line.sellingPrice,market)}</strong><small>Original {money(line.originalPrice,market)}</small><small>{displayDate(line.effectiveFrom)} → {line.effectiveTo?displayDate(line.effectiveTo):"Ongoing"}</small></div>):!item.priceSchedules?.length&&!hasRecurringPrice&&item.market===market?<div className="package-sheet-price"><span>{item.currentPriceLabel??"Price"}</span><strong>{money(item.sellingPrice,market,source==="database")}</strong><small>Original {money(item.originalPrice,market,source==="database")}</small></div>:hasRecurringPrice?null:"—"}
    {item.recurringCampaign?.events.map(event=>{const price=event.prices[market];return price?<div className="package-sheet-price" key={event.id}><span>{recurringEventLabels[event.id]} · Every month</span><strong>{money(price.sellingPrice,market)}</strong><small>Original {money(price.originalPrice,market)}</small></div>:null;})}</>;
  }
  function renderListDates(item:PackageItem) {
    return <>{item.priceSchedules?.length?orderedPriceSchedules(item.priceSchedules.filter(line=>countryFilter==="all"||line.market===countryFilter)).map((line,index)=><div key={index}><b>{line.market} {line.priceType==="non_campaign"?"Normal":"Campaign"}</b><span>{displayDate(line.effectiveFrom)} → {line.effectiveTo?displayDate(line.effectiveTo):"Ongoing"}</span></div>):<div>{displayDate(item.effectiveFrom)} → {item.effectiveTo===null?"Ongoing":item.effectiveTo?displayDate(item.effectiveTo):"Not recorded"}</div>}
      {item.recurringCampaign&&<div><b>Monthly campaign</b><span>{displayDate(item.recurringCampaign.startDate)} → {item.recurringCampaign.endDate?displayDate(item.recurringCampaign.endDate):"Ongoing"}</span></div>}</>;
  }


  function selectedMarket(item:PackageItem){
    const markets=sellingMarkets(item);
    return countryFilter==="all"?markets[0]:countryFilter;
  }

  function renderFeaturedPrice(item:PackageItem){
    const price=catalogFeaturedPrice(item,selectedMarket(item));
    return price?<div className="package-catalog-price">
      <strong>{marketMoney(price.value,price.market)}</strong><small>{price.market} · {price.label}</small>
    </div>:<span className="package-catalog-secondary">Price unavailable</span>;
  }

  function renderStatus(item:PackageItem){
    return <div className="package-catalog-status">
      <span className={`package-status ${item.status}`}>{item.status}</span>
      {(item.pendingVersion||item.sheetSyncStatus==="failed")&&<span className="package-catalog-sync">Needs sync</span>}
    </div>;
  }

  function toggleDetails(item:PackageItem){
    if(openDetails===item.id||openHistory===item.id){
      setOpenDetails(null);
      if(openHistory===item.id)setHistoryOpen(null);
    }else setOpenDetails(item.id);
  }

  function renderDetails(item:PackageItem){
    const markets=sellingMarkets(item).filter(market=>countryFilter==="all"||countryFilter===market);
    const lines=item.platforms?.length?item.platforms:[{platform:"Shopee",packageSku:item.packageSku}];
    return <div className="package-catalog-detail">
      <div className="package-catalog-detail-meta">
        <span>{durationLabel(item)} · Version {item.version}</span>
        <span>{lines.map(line=>`${line.platform} · ${line.packageSku}`).join("  /  ")}</span>
      </div>
      <div className="package-catalog-market-detail">
        {markets.map(market=>{
          const prices=catalogPrices(item,market);
          return <section key={market}>
            <h4>{MARKET_CONFIG[market].name}</h4>
            <dl className="package-catalog-detail-prices">
              {packagePriceColumns.map(({key,label})=><div key={key}><dt>{label}</dt><dd>{catalogPriceText(prices[key],market)}</dd></div>)}
            </dl>
            {renderListPrices(item,market)}
          </section>;
        })}
      </div>
      <div className="package-sheet-dates">{renderListDates(item)}</div>
      <div className="component-list">
        {item.components.map((line,index)=><div key={`${line.inventorySku}-${index}`}>
          <span className={`component-kind ${line.kind}`}>{line.kind}</span><b>{line.inventorySku}</b>
          <span>{line.name}</span><strong>× {line.quantity}</strong>
        </div>)}
      </div>
      {renderActions(item)}
      {renderHistory(item)}
    </div>;
  }

  function renderListRow(item:PackageItem){
    const opened=openDetails===item.id||openHistory===item.id;
    const cells=countryFilter==="all"?null:catalogPrices(item,countryFilter);
    const markets=sellingMarkets(item).join(" / ");
    return <Fragment key={item.id}>
      <tr data-package-id={item.id} className={highlightedIds.includes(item.id)?"package-reprice-highlight":""}>
        <th scope="row" className="package-sheet-name">
          <div className="package-catalog-identity">
            {renderSelection(item)}
            <div className="package-catalog-title">
              <div className="package-change-name">
                <button type="button" onClick={()=>toggleDetails(item)} aria-expanded={opened} aria-label={`View details for ${item.name}`}>{item.name}</button>
                <PackageChangeBadge update={packageUpdates.entries.get(item.id)}/>
              </div>
              <span className="package-catalog-secondary">{[item.packageSku,markets,durationLabel(item),allStoresSelected&&item.storeProjectId&&item.storeName].filter(Boolean).join(" · ")}</span>
            </div>
          </div>
        </th>
        {cells&&packagePriceColumns.map(({key})=><td key={key} className="package-catalog-price-column">
          {catalogPriceText(cells[key],countryFilter as MarketCode)}
        </td>)}
        <td className={cells?"package-catalog-mobile-price":"package-catalog-list-price"}>{renderFeaturedPrice(item)}</td>
        <td className="package-catalog-state-column">{renderStatus(item)}</td>
      </tr>
      {opened&&<tr className="package-sheet-detail"><td colSpan={catalogColumnCount}>{renderDetails(item)}</td></tr>}
    </Fragment>;
  }

  const canBulkUpload = imageUploadsEnabled && !sampleMode && canCreate && hasSelectedStore
    && loadedStoreId === storeId && source === "database" && bulkImageTargets.length > 0;
  const canGenerateFulfillment = !sampleMode && canExportKits && hasSelectedStore
    && loadedStoreId === storeId && source === "database";
  const folderShortcuts = !sampleMode && hasSelectedStore && loadedStoreId === storeId ? uploadFolderShortcuts : [];
  const availableDrafts = localDrafts.filter(draft => draft.key === packageDraftKey || draft.key === calculatorDraftKey);
  const canExportListings = canExportActiveListings && !sampleMode && hasPackageScope;
  const showTools = canExportListings || folderShortcuts.length > 0 || !staging || canBulkUpload;

  function dismissWorkspaceDisclosure(event: KeyboardEvent<HTMLDetailsElement>) {
    if (event.key !== "Escape" || !event.currentTarget.open) return;
    event.preventDefault();
    event.currentTarget.open = false;
    event.currentTarget.querySelector("summary")?.focus();
  }

  function closeCatalogFilter(event: MouseEvent<HTMLDivElement>){
    if(!(event.target instanceof HTMLElement)||!event.target.closest("button"))return;
    const menu=event.currentTarget.closest("details");
    if(menu){menu.open=false;menu.querySelector("summary")?.focus();}
  }

  if(canCreate&&hasSelectedStore&&!sampleMode&&(batchStore===storeId||activeCalculator?.storeId===storeId||selectedDraft))return <PackageBatchPreview calculatorBatch={activeCalculator??undefined} draftOwner={draftOwner} initialDraft={selectedDraft??undefined} staging={staging} key={JSON.stringify([draftOwner,storeId,activeCalculator?.id,selectedDraft?.revision])} storeId={storeId} storeName={storeName} defaultMarket={marketFromPlatform(storePlatform)} onExit={(notice)=>{if(calculatorBatch)onCalculatorExit?.();setBatchStore(null);setResumeDraft(null);if(notice){setBatchListView(true);setShowCreate(false);setMessage(notice);setMessageType("success");setFilter("all");setSearch("");}void load();}}/>;
  return <div className={`package-control package-workspace${standaloneCreate?" standalone-create":""}`}>
    <section className="package-workspace-frame" aria-label="Package workspace">
      <header className="package-workspace-header">
        <div className="package-workspace-title">
          <h2>Packages &amp; Pricing</h2>
          <p className="package-summary-scope">
            {sampleMode ? "Sample data · Read only" : !hasPackageScope ? "Select a store" : `${allStoresSelected ? "Accessible stores" : storeName} · All selling countries`}
            {!sampleMode && source === "sheet-migration-preview" && " · Preview data"}
          </p>

        </div>
        <div className="package-workspace-actions">
          {availableDrafts.length > 0 && <details className="package-workspace-disclosure" name="package-workspace-actions" onKeyDown={dismissWorkspaceDisclosure}>
            <summary>Drafts <span className="package-draft-count">({availableDrafts.length})</span></summary>
            <div className="package-workspace-popover">
              {availableDrafts.map(draft => <button key={draft.key} type="button" onClick={() => setResumeDraft(draft)}>
                {draft.calculator ? "Resume Calculator Draft" : "Resume Package Draft"}
              </button>)}
            </div>
          </details>}
          {showTools && <details className="package-workspace-disclosure" name="package-workspace-actions" onKeyDown={dismissWorkspaceDisclosure}>
            <summary>Tools</summary>
            <div className="package-workspace-popover">
              {canExportListings && <ActiveListingsExport key={storeId} storeId={storeId} />}
              {canBulkUpload && <button type="button" aria-expanded={bulkImageStore === storeId} aria-controls="existing-package-bulk-images" onClick={event => {
                setBulkImageStore(current => current === storeId ? null : storeId);
                setBulkImageProject("");
                setBulkImagePending(false);
                const disclosure = event.currentTarget.closest("details");
                if (disclosure) {
                  disclosure.open = false;
                  disclosure.querySelector("summary")?.focus();
                }
              }}>Bulk Upload Images</button>}
              {folderShortcuts.map(({ project, href }) => <a key={project} href={href} target="_blank" rel="noopener noreferrer">
                {folderShortcuts.length === 1 ? "Dashboard Upload" : project + " · Dashboard Upload"}
              </a>)}
              {!staging && <a href={HISTORY_SHEET_URL} target="_blank" rel="noopener noreferrer">Google Sheet History</a>}
            </div>
          </details>}
          {!sampleMode && canCreate && hasSelectedStore && <button className="package-workspace-create" type="button" onClick={() => setBatchStore(storeId)}><span aria-hidden="true">+</span> Create Packages</button>}
        </div>
      </header>
    </section>

    <section className="metric-grid package-metrics" aria-label="Package summary">
      <article className="metric"><span>Total Packages</span><strong>{listReady?scopedItems.length:"—"}</strong><em>{sampleMode?"Sample packages":!hasPackageScope?"No Store Selected":allStoresSelected?"All Stores":storeName}</em></article>
      <article className="metric"><span>Active Now</span><strong>{listReady?active:"—"}</strong><em>Currently Selling</em></article>
      <article className="metric"><span>Scheduled</span><strong>{listReady?scheduled:"—"}</strong><em>Future promotions</em></article>
      <article className="metric warn"><span>Needs Review</span><strong>{listReady?drafts:"—"}</strong><em>Draft + Review</em></article>
    </section>

    <div className="package-controls">
      <input className="package-catalog-search" aria-label="Search package or platform SKU" value={search}
        onChange={event=>{resetListScope();setSearch(event.target.value);}} placeholder="Search package or platform SKU"/>
      <div className="package-filter-row package-catalog-filters">
        <details className="package-catalog-filter" name="package-catalog-filter" onKeyDown={dismissWorkspaceDisclosure}>
          <summary>{filter==="all"?"All statuses":filter[0].toUpperCase()+filter.slice(1)}</summary>
          <div role="group" aria-label="Package status" onClick={closeCatalogFilter}>
            {["All","Active","Scheduled","Draft","Review","Expired"].map(label=>{
              const value=label.toLowerCase();
              return <button type="button" key={value} className={filter===value?"active":""} aria-pressed={filter===value}
                onClick={()=>{resetListScope();setFilter(value);}}>{label}</button>;
            })}
          </div>
        </details>
        <details className="package-catalog-filter" name="package-catalog-filter" onKeyDown={dismissWorkspaceDisclosure}>
          <summary>{durationFilter==="all"?"All types":durationFilter==="long-term"?"Long Term":"Monthly"}</summary>
          <div role="group" aria-label="Package duration" onClick={closeCatalogFilter}>
            {[["all","All types"],["long-term","Long Term"],["monthly","Monthly"]].map(([value,label])=>
              <button type="button" key={value} className={durationFilter===value?"active":""} aria-pressed={durationFilter===value}
                onClick={()=>{resetListScope();setDurationFilter(value);}}>{label}</button>)}
          </div>
        </details>
        <details className="package-catalog-filter" name="package-catalog-filter" onKeyDown={dismissWorkspaceDisclosure}>
          <summary>{countryFilter==="all"?"All Countries":MARKET_CONFIG[countryFilter].name}</summary>
          <div className="package-country-filter" role="group" aria-label="Package country" onClick={closeCatalogFilter}>
            <button type="button" className={countryFilter==="all"?"active":""} aria-pressed={countryFilter==="all"}
              onClick={()=>{resetListScope();setCountryFilter("all");}}>All Countries</button>
            {MARKET_CODES.map(country=><button type="button" key={country} className={countryFilter===country?"active":""}
              aria-pressed={countryFilter===country} onClick={()=>{resetListScope();setCountryFilter(country);}}>{MARKET_CONFIG[country].name}</button>)}
          </div>
        </details>
      </div>
      <div className="package-view-controls"><div role="group" aria-label="Package view">
        {(["list","grid"] as const).map(value=><button type="button" key={value} aria-pressed={view===value}
          className={view===value?"active":""} onClick={()=>setView(value)}>{value==="grid"?"Grid View":"List View"}</button>)}
      </div></div>
    </div>

    {draftAvailable&&draftReadIssue&&<p role="status">Drafts saved on this device could not be loaded.</p>}
    {bulkImageStore === storeId && canBulkUpload &&
      <section id="existing-package-bulk-images" aria-label="Upload images for existing packages" style={{marginBlock:16}}>
        {storeName==="Mizino Premium"&&<label>Media Resources project
          <select disabled={bulkImagePending} value={bulkImageProject} onChange={event=>setBulkImageProject(event.currentTarget.value)}>
            <option value="">Select project</option><option>Mizino Placenta</option><option>Mizino SlimPro</option>
          </select>
        </label>}
        <PackageBulkImages key={storeId} targets={bulkImageTargets} uploadImmediately
          disabled={storeName==="Mizino Premium"&&!bulkImageProject} onPendingChange={setBulkImagePending} onConfirm={uploadExistingImages}/>
      </section>}
    {sampleMode&&canShowSamples&&!standaloneCreate&&<div className="package-sample-toolbar"><span role="status">{sampleMode?"Sample data · Read only":""}</span><button type="button" disabled={saving||showCreate} aria-pressed={sampleMode} onClick={()=>{resetListScope();setFilter("all");setDurationFilter("all");setCountryFilter("all");setSearch("");setSampleMode(value=>!value);}}>{sampleMode?"Back to real data":"View sample data"}</button></div>}

    {listReady && (filter !== "all" || durationFilter !== "all" || countryFilter !== "all" || search.trim() || selectedKitIds.length > 0) &&
    <div className="package-workspace-list-state">
      <p className="package-result-count" role="status">{visible.length} matching package{visible.length===1?"":"s"} · {countryFilter==="all"?"All countries":MARKET_CONFIG[countryFilter].name}{countryFilter!=="all"?" · Package actions apply to all selling markets":""}</p>

    </div>}
    {!sampleMode&&message&&<div className={`package-message ${messageType}`} role={messageType==="error"?"alert":"status"} aria-live={messageType==="error"?"assertive":"polite"}>{message}{messageType==="warning"&&!staging&&<a href={HISTORY_SHEET_URL} target="_blank" rel="noopener noreferrer">Open History Sheet</a>}</div>}
    {kitError&&!kitPreview&&<div className="package-message error" role="alert">{kitError}</div>}

    {listLoading&&<div className="package-empty" role="status" aria-live="polite" aria-busy="true"><strong>Loading packages…</strong></div>}
    {listFailed&&<div className="package-message error" role="alert">{listState.error} <button type="button" onClick={()=>void load()}>Retry</button></div>}
    {listReady&&visible.length>0&&(view==="grid"?
      <div className="package-list package-catalog-grid">
        {displayed.map(item=>{
          const opened=openDetails===item.id||openHistory===item.id;
          return <article key={item.id} className={`package-card package-catalog-card${highlightedIds.includes(item.id)?" package-reprice-highlight":""}`} data-package-id={item.id}>
            <div className="package-catalog-card-top">
              <PackageCatalogThumb packageId={!sampleMode&&source==="database"&&imageUploadsEnabled?item.id:undefined} version={item.version} market={selectedMarket(item)}/>
              <div className="package-catalog-card-labels">
                {renderStatus(item)}
                <PackageChangeBadge update={packageUpdates.entries.get(item.id)}/>
              </div>
              {renderSelection(item)}
            </div>
            <div className="package-catalog-card-identification">
              <h3><button type="button" aria-expanded={opened} aria-label={`View details for ${item.name}`} onClick={()=>toggleDetails(item)}>{item.name}</button></h3>
              <span className="package-catalog-secondary">{item.packageSku}</span>
              <span className="package-catalog-secondary">{[allStoresSelected&&(item.storeName??item.storeId),sellingMarkets(item).join(" / ")].filter(Boolean).join(" · ")}</span>
            </div>
            <div className="package-catalog-card-price">{renderFeaturedPrice(item)}</div>
            {opened&&renderDetails(item)}
          </article>;
        })}
      </div>
      :<div className="package-catalog-table-frame">
        <table className="package-sheet package-catalog-table">
          <caption>Packages & Pricing · {visible.length} package{visible.length===1?"":"s"} · Showing {displayed.length}</caption>
          <thead><tr>
            <th scope="col" className="package-sheet-name">Package</th>
            {countryFilter!=="all"&&packagePriceColumns.map(({key,label})=><th scope="col" className="package-catalog-price-column" key={key}>{label}</th>)}
            <th scope="col" className={countryFilter==="all"?"package-catalog-list-price":"package-catalog-mobile-price"}>Price</th>
            <th scope="col" className="package-catalog-state-column">Status</th>
          </tr></thead>
          {[...displayedStoreGroups].map(([groupKey,group])=>{
            const expanded=!closedStoreGroups.has(groupKey);
            return <tbody key={groupKey}>
              {allStoresSelected&&<tr className="package-catalog-group"><td colSpan={catalogColumnCount}>
                <button type="button" aria-expanded={expanded} onClick={()=>setClosedStoreGroups(previous=>{
                  const next=new Set(previous);
                  if(next.has(groupKey))next.delete(groupKey);else next.add(groupKey);
                  return next;
                })}><strong>{group[0].storeProjectName??group[0].storeName??groupKey}</strong><span>{group.length} {group.length===1?"package":"packages"}</span></button>
              </td></tr>}
              {expanded&&group.map(renderListRow)}
            </tbody>;
          })}
        </table>
      </div>
    )}

    {listReady&&visible.length>displayCount&&<button type="button" className="package-load-more" onClick={()=>setDisplayCount(count=>count+30)}>Show more packages ({visible.length-displayCount} remaining)</button>}
    {listReady&&!visible.length&&<div className="package-empty"><strong>{!hasPackageScope?"Select a Store":allStoresSelected?"No Packages In Accessible Stores":"No Packages In This View"}</strong><span>{!hasPackageScope?"Package information will appear after you choose a store.":allStoresSelected?"Only packages from stores you have permission to access appear here.":"Choose another filter or create the first package."}</span></div>}

      {canGenerateFulfillment && selectedKitIds.length > 0 &&
        <div className="package-workspace-fulfillment package-catalog-fulfillment">
          <span role="status">{selectedKitIds.length} selected</span>
          <button type="button" onClick={previewKitExport} disabled={kitBusy}>Generate Fulfillment Sheet</button>
        </div>}
    {kitPreview&&<div className="package-modal" role="dialog" aria-modal="true" aria-labelledby="kit-export-title"><div className="package-form kit-export-dialog"><div className="package-form-head"><div><p className="kicker">ANCHANTO KIT PRODUCTS</p><h3 id="kit-export-title">Generate Fulfillment Sheet</h3><span>{storeName}</span></div><button type="button" onClick={()=>{setKitPreview(null);setKitError("");}} aria-label="Close" disabled={kitBusy}>×</button></div><p>{kitPreview.packageCount} selected package{kitPreview.packageCount===1?"":"s"} will generate <strong>{kitPreview.rowCount} {kitPreview.rowCount === 1 ? "row" : "rows"}</strong> in the Kit Products sheet. Price is 1 for every row.</p><p>Downloading marks the selected package versions as processed. The file is ready for you to upload to Anchanto.</p>{kitError&&<div className="package-message error" role="alert">{kitError}</div>}<div className="form-actions"><button type="button" className="secondary" onClick={()=>{setKitPreview(null);setKitError("");}} disabled={kitBusy}>Cancel</button><button type="button" onClick={downloadKitExport} disabled={kitBusy}>{kitBusy?"Generating…":"Download .xls"}</button></div></div></div>}

    {showCreate&&<div className={`package-modal${standaloneCreate?" standalone":""}`} role={standaloneCreate?undefined:"dialog"} aria-modal={standaloneCreate?undefined:"true"} aria-labelledby={standaloneCreate?undefined:"package-form-title"}><div className={`package-form${editingPackageId&&!editingDraft?" package-form-with-sticky-footer":""}`}>
      <div className="package-form-head"><div><p className="kicker">{editingDraft?"EDIT DRAFT":editingPackageId?"EDIT PACKAGE":"NEW PACKAGE"}</p><h3 id="package-form-title">{editingDraft?"Edit Draft":editingPackageId?"Edit / Modify Package":"Create A Package"}</h3><span>{editingStore?.name??storeName}{prefillQueue.length?` · ${prefillQueue.length} Ready Package${prefillQueue.length===1?"":"s"} Remaining`:""}</span></div><button onClick={closeCreate} disabled={saving} aria-label="Close">×</button></div>

      {editingPackageId&&!editingDraft&&<p className="package-edit-note">Saving creates a new version. Previous details, your account and the time of the edit are retained in View History for Super Admin review.</p>}

      {formErrors.length>0&&<div className="package-error-popout" role="alert" aria-live="assertive"><div><b>We could not save this package. Please check:</b><button type="button" onClick={()=>setFormErrors([])} aria-label="Dismiss errors">×</button></div>{([...new Set(formErrors.map(error=>error.section))] as FormSection[]).map(section=><div className="package-error-group" key={section}><strong>{section}</strong><ul>{formErrors.filter(error=>error.section===section).map(error=><li key={`${error.section}-${error.message}`}>{error.message}</li>)}</ul></div>)}</div>}

      {imageUploadError && <div className="package-error-popout package-image-upload-alert" role="alert">
        <strong>Images were not uploaded</strong>
        <p>{imageUploadError}</p>
      </div>}
      {canChoosePackageImages && <div className="form-section">
        <PackageImageFields images={packageImages} markets={imageMarkets} packageRequired={packageImageRequired}
          onChange={(kind, file) => setPackageImages(current => ({ ...current, [kind]: file }))}
          onValidationChange={(kind, state) => {
            setImageValidation(current => ({ ...current, [kind]: state }));
            setImageUploadError("");
          }}
          mizino={imageProjectRequired} project={imageProject}
          onProjectChange={setImageProject} disabled={saving || Boolean(imageRetry)} />
        {editingPackageId && !editingDraft && <p><small>Selected images upload to Drive when you save changes.</small></p>}
      </div>}

      {prefillBatch.length>0&&<section className="calculator-batch-transfer"><div><b>{prefillQueue.length+1} Calculator Packages Remaining</b><span>Non-Campaign and Campaign prices are grouped by package. Save each completed package as a draft to open the next one.</span></div><div className="calculator-batch-list">{groupPrefills(prefillBatch).slice(0,3).map((group,index)=>{const nonCampaign=group.find(item=>item.calculatorSettings.serviceScenario==="Non-Campaign Day")??group[0];const campaign=group.find(item=>item.calculatorSettings.serviceScenario==="Campaign Day")??group[0];return <div className={index===0?"current":""} key={batchIdentity(group[0])}><span>{index===0?"Current":"Queued"}</span><b>{group[0].name}</b><strong><small>Non-Campaign</small>{money(nonCampaign.sellingPrice,"MY")}</strong><strong><small>Campaign</small>{money(campaign.sellingPrice,"MY")}</strong></div>})}{prefillQueue.length>2&&<small>+ {prefillQueue.length-2} more in queue</small>}</div></section>}

      <section className="form-section"><div className="form-section-title"><span>1</span><div><h4>Package Details</h4><p>Name, markets and shared promotion dates</p></div></div>
        <div className="form-grid package-detail-grid">
          <label>Package Name<input value={form.name} onChange={event=>setForm({...form,name:event.target.value})} placeholder="Customer-Facing Package Name"/></label>
          <fieldset className="market-selector"><legend>Selling Markets</legend>{MARKET_CODES.map(market=><label key={market}><input type="checkbox" checked={form.markets.includes(market)} disabled={lockedMarkets.has(market)} onChange={()=>toggleMarket(market)}/><b>{market}</b><small>{MARKET_CONFIG[market].symbol}</small></label>)}</fieldset>
        </div>
        <div className="inline-platforms">{PLATFORM_NAMES.map(platform=>{
          const selected=platforms.some(item=>item.platform===platform);
          return <div className={selected?"selected":""} key={platform}>
            <div className="inline-platform-head"><label><input type="checkbox" checked={selected} onChange={()=>togglePlatform(platform)}/><b>{platform}</b></label>{selected&&<button type="button" onClick={()=>addPlatformListing(platform)}>+ Add Listing</button>}</div>
            {selected&&<div className="listing-skus">{platforms.map((line,index)=>line.platform===platform?<div key={`${platform}-${index}`}><input aria-label={`${platform} Listing ${platforms.filter((item,itemIndex)=>item.platform===platform&&itemIndex<=index).length} SKU`} value={line.packageSku} onChange={event=>updatePlatformSku(index,event.target.value)} placeholder={`Listing ${platforms.filter((item,itemIndex)=>item.platform===platform&&itemIndex<=index).length} SKU`}/>{platforms.filter(item=>item.platform===platform).length>1&&<button type="button" aria-label={`Remove ${platform} listing`} onClick={()=>removePlatformListing(index)}>×</button>}</div>:null)}</div>}
          </div>;
        })}</div>
        {calculatorSettings&&<div className="calculator-prefill">
          <div><b>✓ Calculator Settings Attached</b><span>Saved in Package History with this package</span></div>
          <span>{calculatorSettings.category}</span>
          <span>Meta {money(calculatorSettings.facebookPrice,"MY")} → Suggested Shopee {money(calculatorSettings.suggestedShopeePrice,"MY")}</span>
          {calculatorSettings.mainProductQuantity?<span>Main Product Qty {calculatorSettings.mainProductQuantity} · Meta Price Per Unit {calculatorSettings.facebookPricePerUnit==null?"—":money(calculatorSettings.facebookPricePerUnit,"MY")} · Buyer Price Per Unit {calculatorSettings.customerPricePerUnit==null?"—":money(calculatorSettings.customerPricePerUnit,"MY")}</span>:null}
          <span>Commission {calculatorSettings.commissionRate.toFixed(2)}% · {calculatorSettings.serviceScenario} {calculatorSettings.serviceRate.toFixed(2)}% · Payout {money(calculatorSettings.actualPayout,"MY")}</span>
        </div>}
      </section>

      <section className="form-section pricing-section"><div className="form-section-title"><span>2</span><div><h4>Pricing & Promotion Periods</h4><p>{form.samePricing?"Set one price and period for both day types":"Set Non-Campaign and Campaign prices for each market"}</p></div></div>
        {lockedOriginal&&<p className="package-edit-note" id="package-original-price-lock">Select another selling market to enter its prices. {originalPriceLockedMessage}</p>}
        <div className="pricing-mode-options" role="group" aria-label="Package Pricing Mode">{PACKAGE_PRICING_MODES.map(mode=><button type="button" key={mode} className={(form.samePricing?'uniform':form.pricingMode)===mode?'active':''} aria-pressed={(form.samePricing?'uniform':form.pricingMode)===mode} disabled={lockedOriginal} onClick={()=>{
          if(mode==='uniform'&&!form.samePricing){setThreePeriodPrices(structuredClone(form.prices));setPriceApplication(undefined);}
          if(mode==='split_normal'){if(threePeriodPrices)setForm(current=>({...current,prices:threePeriodPrices}));setThreePeriodPrices(null);setPriceApplication(undefined);}
          setForm(current=>({...current,pricingMode:mode,samePricing:mode==='uniform',campaignLongTerm:mode==='uniform'?false:current.campaignLongTerm}));
        }}>{pricingModeLabels[mode]}</button>)}</div>
        {form.samePricing&&hasCalculatorRecommendations&&threePeriodPrices&&<label className="uniform-price-source">Whole-month Price From<select aria-label="Whole-month Price From" value={priceApplication?.sourcePeriod??''} onChange={e=>{if(!e.target.value)return;const period=e.target.value as PriceSourcePeriod,key=period==='campaign'?'campaignSelling':period==='normal_16_end'?'normalLateSelling':'nonCampaignSelling';setPriceApplication({mode:'uniform',sourcePeriod:period});setForm(current=>({...current,prices:Object.fromEntries(MARKET_CODES.map(m=>[m,{...current.prices[m],nonCampaignSelling:threePeriodPrices[m][key],campaignSelling:threePeriodPrices[m][key],normalLateSelling:threePeriodPrices[m][key]}])) as Record<MarketName,MarketPrices>}));}}><option value="">Select a price</option>{PRICE_SOURCE_PERIODS.map(period=><option key={period} value={period}>{pricingPeriodLabels[period]}</option>)}</select></label>}

        {form.samePricing && <div className="same-pricing-note">
          Campaign prices will match Non-Campaign prices.{" "}
          {originalRecurringCampaign.current && "The monthly Campaign rules will be removed when you save. "}
          {editingPackageId ? "Previously saved Campaign dates are preserved." : "Campaign dates will follow Non-Campaign dates."}
          {editingPackageId && !lockedOriginal && " Choose Early Month, Campaign & Late Month Prices to edit the Campaign dates."}
        </div>}
        {([['nonCampaign','Non-Campaign'],['campaign','Campaign']] as const).map(([periodKey,title])=>{
          if (periodKey==="campaign"&&form.samePricing) return null;
          const period=form[periodKey];
          const startLocked=periodKey==="nonCampaign"?normalStart:campaignStart;
          return <div className={`scenario-editor ${periodKey}`} key={periodKey}>
            <div className="scenario-editor-head"><div><b>{title}</b><span>{title==="Campaign"?"Campaign Day Price & Dates":"Always-On Price & Dates"}</span></div>{periodKey==="nonCampaign"&&<div className="promotion-toggle" role="group" aria-label="Non-Campaign duration"><button type="button" disabled={Boolean(normalStart&&(form.nonCampaign.promotionType!=="monthly"||form.longTerm))} className={!form.longTerm&&period.promotionType==="monthly"?"active":""} aria-pressed={!form.longTerm&&period.promotionType==="monthly"} onClick={()=>{const month=form.nonCampaign.promotionMonth||form.nonCampaign.effectiveFrom.slice(0,7);if(month)setNonCampaignMonths(current=>current.length?current:[month]);setForm(current=>{const dates=monthDates(month);return {...current,longTerm:false,nonCampaign:{...current.nonCampaign,promotionType:"monthly",promotionMonth:month,effectiveFrom:dates.from,effectiveTo:dates.to}}});}}>Full Month</button><button type="button" className={!form.longTerm&&period.promotionType==="custom"?"active":""} aria-pressed={!form.longTerm&&period.promotionType==="custom"} onClick={()=>setForm(current=>({...current,longTerm:false,nonCampaign:{...current.nonCampaign,promotionType:"custom"}}))}>Custom Dates</button><button type="button" className={form.longTerm?"active":""} aria-pressed={form.longTerm} onClick={()=>setForm(current=>({...current,longTerm:true,nonCampaign:{...current.nonCampaign,promotionType:"custom",effectiveFrom:current.nonCampaign.effectiveFrom||monthDates(current.nonCampaign.promotionMonth).from,effectiveTo:""}}))}>Long-term Package</button></div>}</div>
            {periodKey==="campaign"&&<div className="promotion-toggle campaign-duration" role="group" aria-label="Campaign duration"><button type="button" className={!form.campaignLongTerm?"active":""} aria-pressed={!form.campaignLongTerm} disabled={Boolean((lockedOriginal&&originalRecurringCampaign.current)||campaignStart&&form.campaignLongTerm)} onClick={()=>{setForm(current=>({...current,campaignLongTerm:false}));if(editingPackageId){const month=form.campaign.effectiveFrom.slice(0,7);setCampaignMonths(current=>current.length?current:month?[month]:[]);setCampaignPeriods(current=>current.length&&current[0].effectiveTo?current:[]);}}}>Campaign Dates</button><button type="button" className={form.campaignLongTerm?"active":""} aria-pressed={form.campaignLongTerm} onClick={activateRecurringCampaign}>Long-term Package</button></div>}
            {periodKey==="campaign"&&editingPackageId&&!form.campaignLongTerm&&<div className="same-pricing-note">Choose Campaign events for each month, or add a month to extend this package. Existing Campaign dates stay unchanged until you select an event; selecting one replaces the saved custom date range. New events use the Campaign price shown for each market{form.samePricing?" (matching the Non-Campaign price)":""}.</div>}
            {startLocked&&<p className="package-edit-note">This {title} period has started. The Start Date is locked; you can change the End Date.</p>}
            <div className="scenario-body"><div className="market-price-grid">{form.markets.map(market=>{
              const prefix=periodKey==="campaign"?"campaign":"nonCampaign";
              const originalKey=`${prefix}Original` as keyof typeof form.prices.MY;
              const sellingKey=`${prefix}Selling` as keyof typeof form.prices.MY;
              const marketOriginalLocked=lockedMarkets.has(market);
              const same=Boolean(form.prices[market][originalKey])&&Number(form.prices[market][originalKey])===Number(form.prices[market][sellingKey]);
              return <div className={`market-price-card ${same?"same-price-warning":""}`} key={market}><strong>{market} <small>{MARKET_CONFIG[market].symbol}</small></strong>
                {periodKey==='nonCampaign'&&form.pricingMode==='split_normal'&&<b className="price-period-row">Normal Day · 1st–15th</b>}
                <label>Original Price <em>*</em><input required type="number" min="0.01" step="0.01" value={form.prices[market][originalKey]} readOnly={marketOriginalLocked} aria-describedby={marketOriginalLocked?"package-original-price-lock":undefined} onChange={event=>updatePrice(market,originalKey,event.target.value)}/></label><label>Disc Price<input required type="number" min="0.01" step="0.01" value={form.prices[market][sellingKey]} onChange={event=>updatePrice(market,sellingKey,event.target.value)}/></label>
                {periodKey==='nonCampaign'&&form.pricingMode==='split_normal'&&<><b className="price-period-row">Normal Day · 16th–End</b><label>Original Price (Same)<input aria-label={`${market} Late Original Price`} readOnly value={form.prices[market].nonCampaignOriginal}/></label><label>Disc Price<input type="number" min=".01" step=".01" value={form.prices[market].normalLateSelling} onChange={e=>updatePrice(market,'normalLateSelling',e.target.value)}/></label></>}
                {same&&<div className="same-price-alert">⚠️ Original Price equals Disc Price — please double-check.</div>}</div>;
            })}</div>

            {periodKey==="campaign"?(form.campaignLongTerm?recurringCampaignEditor():finiteCampaignEditor()):form.longTerm?<div className="date-fields"><label>Start Date<input type="date" disabled={Boolean(normalStart)} value={period.effectiveFrom} onChange={event=>setForm({...form,nonCampaign:{...form.nonCampaign,effectiveFrom:event.target.value}})}/></label><span>End Date: Ongoing</span>{editingPackageId&&<button type="button" onClick={()=>setForm(current=>({...current,longTerm:false,nonCampaign:{...current.nonCampaign,promotionType:"custom",effectiveTo:marketDate(marketFromPlatform(editingStore?.platform??storePlatform))<current.nonCampaign.effectiveFrom?current.nonCampaign.effectiveFrom:marketDate(marketFromPlatform(editingStore?.platform??storePlatform))}}))}>Set End Date</button>}</div>:period.promotionType==="monthly"?<div className="normal-month-editor"><label>Add a Normal Day month<input type="month" min={normalStart?.slice(0,7)} value="" onChange={event=>{const month=event.target.value;if(!month||nonCampaignMonths.includes(month)||normalStart&&month<normalStart.slice(0,7))return;setNonCampaignMonths(current=>[...current,month].sort());const dates=monthDates(month);setForm(current=>({...current,nonCampaign:{...current.nonCampaign,promotionMonth:month,effectiveFrom:normalStart||dates.from,effectiveTo:dates.to}}));}}/></label><div className="selected-months">{nonCampaignMonths.map(month=><span key={month}>{shortMonthLabel(month)} <button type="button" onClick={()=>setNonCampaignMonths(current=>current.filter(value=>value!==month))} disabled={Boolean(normalStart&&month===normalStart.slice(0,7))} aria-label={`Remove ${shortMonthLabel(month)} Normal Day month`}>×</button></span>)}</div></div>:<div className="date-fields"><label>Start Date<input type="date" disabled={Boolean(normalStart)} value={period.effectiveFrom} onChange={event=>setForm({...form,[periodKey]:{...period,effectiveFrom:event.target.value}})}/></label><label>End Date<input type="date" value={period.effectiveTo} min={period.effectiveFrom} onChange={event=>setForm({...form,[periodKey]:{...period,effectiveTo:event.target.value}})}/></label></div>}
            </div>
          </div>;
        })}
      </section>

      <section className="form-section"><div className="form-section-title"><span>3</span><div><h4>OXM Inventory SKU Items</h4><p>Added, removed and updated items are saved in History</p></div><button className="add-item-button" disabled={components.length>=MAX_INVENTORY_ITEMS} onClick={()=>setComponents([...components,blankLine()])}>+ Add Item</button></div>
        <div className="component-editor">{components.map((line,index)=>inventoryCatalogEnabled?<InventorySkuPicker key={line.uiKey??index} duplicateMessage={inventoryDuplicates.find(d=>d.index===index)?.message} storeId={catalogStoreId} value={line} index={index} onChange={value=>setComponents(current=>current.map((item,i)=>i===index?value:item))} onRemove={()=>setComponents(current=>current.filter((_,i)=>i!==index))}/>:<div className="component-row" key={index}>
          <input value={line.inventorySku} onChange={event=>setComponents(components.map((item,itemIndex)=>itemIndex===index?{...item,inventorySku:event.target.value}:item))} placeholder="OXM Inventory SKU" aria-invalid={inventoryDuplicates.some(d=>d.index===index)}/>
          <input value={line.name} onChange={event=>setComponents(components.map((item,itemIndex)=>itemIndex===index?{...item,name:event.target.value}:item))} placeholder="Item Name"/>
          <input type="number" min="1" value={line.quantity} onChange={event=>setComponents(components.map((item,itemIndex)=>itemIndex===index?{...item,quantity:Number(event.target.value)}:item))}/>
          <button onClick={()=>setComponents(components.filter((_,itemIndex)=>itemIndex!==index))} aria-label={`Remove ${line.inventorySku||"component"}`}>×</button>
        </div>)}</div>
        {!inventoryCatalogEnabled&&inventoryDuplicates.map(d=><p key={d.index} role="alert" className="inventory-notice">{d.message}</p>)}
      </section>

      {(editingPackageId||calculatorSettings)&&<label className="change-note">Price Change Reason<input value={priceAdjustmentReason} onChange={e=>setPriceAdjustmentReason(e.target.value)} placeholder="Required when changing a Calculator price"/></label>}
      <label className="change-note">Change Note<input value={form.changeNote} onChange={event=>setForm({...form,changeNote:event.target.value})} placeholder="What changed and why?"/></label>
      <div className={editingPackageId&&!editingDraft?"package-edit-footer":undefined}>
        {imageRejected && <p className="package-image-error">Replace or clear the rejected image to save.</p>}
        <div className="form-actions"><button className="secondary" onClick={closeCreate} disabled={saving}>Cancel</button>{!imageRetry&&(!editingPackageId||editingDraft)&&<button className="secondary" onClick={()=>save("draft")} disabled={saving||imageSelectionBlocked}>{saving?"Saving…":prefillQueue.length?`Save Draft & Next (${prefillQueue.length} More)`:"Save Draft"}</button>}{imageUploadsEnabled&&editingPackageId&&!editingDraft&&<span className="package-queued-images" role="status">
          {Object.values(imageValidation).includes("checking")?"Checking images…":`${queuedImageCount} ${queuedImageCount===1?"image":"images"} to upload`}
        </span>}<button onClick={()=>save("publish")} disabled={saving||imageSelectionBlocked}>{saving?"Saving…":imageRetry?imageRetryLabel:editingPackageId&&!editingDraft?"Save Changes":prefillQueue.length?`Create & Continue (${prefillQueue.length} More)`:"Create Package"}</button></div>
      </div>
    </div></div>}
  </div>;
}
