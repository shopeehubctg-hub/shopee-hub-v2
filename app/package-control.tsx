"use client";

import { allDayPriceLabel, catalogCampaignMonths, catalogDateRange, catalogHasSameDailyPrice, catalogPackagePeriod, catalogPriceLayout, catalogPrices, catalogRecurringCampaigns, packagePriceColumns, sameDailyPriceLabel } from "./package-catalog-pricing";
import { PackageCatalogThumb } from "./package-catalog-thumb";
import { ActiveListingsExport } from "./package-active-listings-export";
import { PackageImageFields, type PackageImageSelection, type PackageImageValidation } from "./package-image-fields";
import { packageImageDestination } from "./package-image-destination";
import { PACKAGE_IMAGE_SLOTS, packageImageMarkets, packageImageSlotTarget, type PackageImageSlot } from "./package-image-markets";
import "./pricing-periods.css";
import {type PriceApplication,pricingMode,readNormalMonthlyRule,pricingPeriodLabels,snapshotPeriod,type PricingMode} from "./pricing-periods";
import "./package-repricing.css";
import {excludingCampaignDates,offsetCampaignDate,uncoveredCampaignDates} from "./package-period-bounds";
import {changedPackageStart,startedPackageDates} from "./package-start-date-policy";
import {expiredPackageMessage} from "./package-lifecycle";
import { editedOriginalPrices } from "./package-original-price-edit";
import {originalPriceLocked, originalPriceLockedMessage, savedOriginalPrice} from "./package-original-price-policy";
import {duplicateInventory,MAX_INVENTORY_ITEMS,inventoryLinesUnchanged} from "./inventory-items";
import {PricingEvidencePanel} from "./pricing-evidence-panel";
import type {PricingEvidence} from "./pricing-evidence";
import {InventorySkuPicker} from "./inventory-sku-picker";
import type {CalculatorBatch} from "./calculator-batch-entry";
import {PackageBatchPreview} from "./package-batch-preview";
import {batchCampaignWindow, blankDates, earlyBirdCampaignWindows} from "./package-batch-model";
import {crossMonthDDay,readMonthlyDDayLeadIns,savedMonthlyDDayAnchor} from "./package-dday";
import {SellingScheduleMonthPicker,SellingSchedulePriceButtons,SellingScheduleTypeButtons,sellingCampaignLabels,sellingDateRangeLabel,type SellingScheduleType} from "./package-selling-schedule-controls";
import {createDraftKey,discardCreateDraft,readCreateDraft,type CreateDraft} from "./package-create-draft";
import {PackageBulkImages, type BulkImageAssignment} from "./package-bulk-images";
import {checkPackageImageFolders} from "./package-image-readiness";
import {DraftExpiryNotice, PackageRestoreDialog, type RestoredDateInput} from "./package-restore-dialog";
import {normalPeriodsBeforeOngoing,packageRestoreBatchLimit,type RestoreDraft} from "./package-restore";
import type {RestoreCampaignChoice} from "./package-restore-campaign";
import type {DashboardUploadShortcut} from "./package-folder-shortcut";

import { MARKET_CODES, MARKET_CONFIG, isMarket, marketMoney, marketFromPlatform, marketDate, type MarketCode } from "./markets";
import { Fragment, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent } from "react";
import "./package-list-view.css";
import { PackageChangeBadge, usePackageChangeBadges } from "./package-update-badge";
import { packageSamples } from "./package-samples";
import type { CalculatorSnapshot, PackagePrefill } from "./calculator-types";
import { calculatorSnapshots, packageHistoryChanges, packageHistoryTime, type PackageHistorySnapshot } from "./package-history";
import { campaignEventForDates, defaultRecurringEvent, recurringEventWindow, recurringEventIds, recurringEventLabels, validateRecurringCampaign, type RecurringCampaignEvent, type RecurringCampaignRule } from "./recurring-campaign";

type ComponentLine = { inventorySku:string; name:string; quantity:number; kind:"product"|"gift"; uiKey?:string };
type PlatformName = "Shopee"|"Lazada"|"TikTok Shop";
type PlatformLine = { platform:PlatformName; packageSku:string };
type MarketName = MarketCode;
type PriceType = "non_campaign"|"campaign";
type CampaignEvent = "dday"|"mid_month"|"payday";
type FormSection = "Package Details"|"Pricing & Promotion"|"Inventory Items"|"Saving";
type FormError = { section:FormSection; message:string };
type PriceSchedule = {
  id?:string;
  market:MarketName; priceType:PriceType; originalPrice:number; sellingPrice:number;
  promotionType:"monthly"|"custom"; effectiveFrom:string; effectiveTo:string|null;
};
type PriceScheduleInput = Omit<PriceSchedule,"originalPrice"|"sellingPrice"> & { originalPrice:string; sellingPrice:string };
type CampaignPeriod = { effectiveFrom:string; effectiveTo:string; originalFrom?:string; originalTo?:string; event?:CampaignEvent; fullDDay?:boolean };
type RecurringEventDraft = Omit<RecurringCampaignEvent,"prices"> & {prices:Partial<Record<MarketName,{originalPrice:string;sellingPrice:string}>>};
type CalculatorHistorySettings = (CalculatorSnapshot | { scenarios?:CalculatorSnapshot[] }) & {_pricingEvidence?:PricingEvidence;_monthlyDDayLeadIns?:string[]};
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
  restoreDraft?:RestoreDraft;
  draftMovedToExpired?:boolean;
  restoreDateSchedules?:Pick<PriceSchedule,"id"|"market"|"priceType"|"effectiveFrom"|"effectiveTo">[];
  restoreDatesEditable?:boolean;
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
type Props = { canTrackPackageUpdates?: boolean; canExportActiveListings?: boolean; initialHistoryId?: string; draftOwner?:string; calculatorBatch?:CalculatorBatch|null; onCalculatorExit?:()=>void; highlightedIds?:string[]; storeId:string; storeName:string; storePlatform?:string; canCreate?:boolean; allowSamplePreview?:boolean; reviewSamples?:PackageItem[]; staging?:boolean; prefills?:PackagePrefill[]; standaloneCreate?:boolean; draftStorageKey?:string; onPrefillsAccepted?:()=>void };
type PackageMoveTarget = {packageId:string;expectedVersion:number};
type StoredBatch = { prefills:PackagePrefill[]; storeId?:string; requestIds?:Record<string,string> };

const PLATFORM_NAMES:PlatformName[] = ["Shopee","Lazada","TikTok Shop"];
const compactListQuery = "(max-width: 900px)";
const kitPackageLimit = 100;

function kitEligible(item:PackageItem) {
  return item.sheetSyncStatus==="synced"&&!item.pendingVersion&&item.status!=="draft"&&item.status!=="review";
}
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

function campaignPeriodMonth(from:string,to:string,event?:CampaignEvent) {
  const month=to.slice(0,7);
  if(event==="dday"||campaignEventForDates(from,to)==="dday")return month;
  if(month!==from.slice(0,7)&&/^\d{4}-\d{2}$/.test(month)){
    const window=recurringEventWindow(month,defaultRecurringEvent("dday"));
    if(window.from<=from&&to<=window.to)return month;
  }
  return from.slice(0,7);
}

function completePendingMonthlyDDays(periods:CampaignPeriod[],schedules:PriceSchedule[],markets:MarketName[],today:string) {
  return periods.map(period=>{
    const month=period.effectiveTo.slice(0,7);
    const full=crossMonthDDay(month);
    if(!full||full.from<today||period.effectiveTo!==full.to||period.effectiveFrom<full.from||!period.originalFrom)
      return period;
    const compatible=markets.every(market=>
      schedules.some(line=>line.market===market&&line.priceType==="non_campaign"&&line.promotionType==="monthly"&&
        line.effectiveFrom===month+"-01"&&line.effectiveTo!==null&&line.effectiveTo>=full.to)&&
      schedules.some(line=>line.market===market&&line.priceType==="campaign"&&line.promotionType==="custom"&&
        line.effectiveFrom===period.originalFrom&&line.effectiveTo===period.originalTo)&&
      !schedules.some(line=>line.market===market&&line.priceType==="campaign"&&
        !(line.effectiveFrom===period.originalFrom&&line.effectiveTo===period.originalTo)&&
        line.effectiveFrom<=full.to&&(line.effectiveTo===null||line.effectiveTo>=full.from)));
    return compatible?{...period,event:"dday" as const,effectiveFrom:full.from,fullDDay:true}:period;
  });
}

function packageMonthLabel(month:string) {
  const parsed=/^\d{4}-\d{2}$/.test(month)?new Date(month+"-01T00:00:00Z"):null;
  return parsed&&!Number.isNaN(parsed.getTime())?parsed.toLocaleString("en-US",{month:"long",year:"numeric",timeZone:"UTC"}):"Campaign";
}
function shortMonthLabel(month:string) {
  const parsed=/^\d{4}-\d{2}$/.test(month)?new Date(month+"-01T00:00:00Z"):null;
  return parsed&&!Number.isNaN(parsed.getTime())?parsed.toLocaleString("en-US",{month:"short",year:"numeric",timeZone:"UTC"}):month;
}
export function PackageControl({ canTrackPackageUpdates = false, canExportActiveListings = false, initialHistoryId, draftOwner,calculatorBatch,onCalculatorExit,highlightedIds=[],storeId, storeName, storePlatform, canCreate=true, allowSamplePreview=false, reviewSamples, staging=false, prefills=[], standaloneCreate:initialStandaloneCreate=false, draftStorageKey, onPrefillsAccepted }:Props) {
  const [batchStore,setBatchStore] = useState<string|null>(null);
  const [resumeDraft,setResumeDraft] = useState<CreateDraft|null>(null);
  const [localDraftState,setLocalDraftState] = useState<{key:string;drafts:CreateDraft[];failed:boolean}|null>(null);
  const [localDraftRefresh,setLocalDraftRefresh] = useState(0);
  const [discardingDraft,setDiscardingDraft] = useState(false);
  const [discardError,setDiscardError] = useState<{key:string;message:string}|null>(null);
  const createPackagesButton = useRef<HTMLButtonElement>(null);
  const [batchListView,setBatchListView] = useState(false);
  const standaloneCreate=initialStandaloneCreate&&!batchListView;
  const [items,setItems] = useState<PackageItem[]>([]);
  const [sampleMode,setSampleMode] = useState(Boolean(reviewSamples));
  const [canShowSamples,setCanShowSamples] = useState(false);
  const [loadedStoreId,setLoadedStoreId] = useState("");
  const [listState,setListState] = useState<{
    storeId:string;status:"loading"|"ready"|"error";error?:string;
    canOpenUploadFolder?:boolean;canRestore?:boolean;canExpireDrafts?:boolean;canAdjustOriginalPrice?:boolean;
  }>({storeId,status:"loading"});
  const [restoreDialog,setRestoreDialog] = useState<{item:PackageItem;action:"restore"|"restore-dates"}|null>(null);
  const [expiryNotice,setExpiryNotice] = useState<PackageMoveTarget[]|null>(null);
  const [source,setSource] = useState("");
  const [canDelete,setCanDelete] = useState(false);
  const [canExportKits,setCanExportKits] = useState(false);
  const [uploadFolderShortcuts,setUploadFolderShortcuts] = useState<DashboardUploadShortcut[]>([]);
  const [selectedPackageIds,setSelectedPackageIds] = useState<string[]>([]);
  const selectionToolbar = useRef<HTMLDivElement>(null);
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
  const narrowViewport=useSyncExternalStore(subscribeCompactList,compactListViewport,desktopListViewport);
  const [catalogFrame,setCatalogFrame]=useState<HTMLDivElement|null>(null);
  const [narrowCatalog,setNarrowCatalog]=useState(false);
  const compactList=narrowViewport||narrowCatalog;
  useEffect(()=>{
    if(!catalogFrame||typeof ResizeObserver==="undefined")return;
    const observer=new ResizeObserver(([entry])=>setNarrowCatalog(entry.contentRect.width<1030));
    observer.observe(catalogFrame);
    return ()=>observer.disconnect();
  },[catalogFrame]);
  const catalogColumnCount=compactList?2:6;
  const [openDetails,setOpenDetails] = useState<string|null>(null);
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
  const [savedDateOrigin,setSavedDateOrigin]=useState<{prices:PriceSchedule[];status:string;normalFrom:string;normalTo:string;normalType:PriceSchedule["promotionType"];normalMonths:string[];evidence?:PricingEvidence;lateSelling?:number}|null>(null);
  const withoutCampaign=Boolean(savedDateOrigin?.prices.some(line=>line.priceType==="non_campaign")&&
    !savedDateOrigin.prices.some(line=>line.priceType==="campaign"));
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
  const canEditSavedOriginal = listState.canAdjustOriginalPrice === true && Boolean(savedDateOrigin
    && ["active","scheduled"].includes(savedDateOrigin.status));
  const originalPriceEdits = canEditSavedOriginal
    ? editedOriginalPrices(savedDateOrigin?.prices ?? [],form.markets,market=>form.prices[market].nonCampaignOriginal) : {};
  const changingOriginalPrice = Object.keys(originalPriceEdits).length > 0;
  const imageMarkets = packageImageMarkets(form.markets);
  const imageStore = editingStore ?? {id:storeId,name:storeName};
  const imageProjectRequired = imageStore.name === "Mizino Premium";
  const packageImageRequired = imageUploadsEnabled && imageMarkets.length > 0 && (!editingPackageId || editingDraft);
  const canChoosePackageImages = imageUploadsEnabled && imageMarkets.length > 0 &&
    (imageProjectRequired || Boolean(packageImageDestination(imageStore, imageMarkets[0])));
  const [campaignPeriods,setCampaignPeriods] = useState<CampaignPeriod[]>([]);
  const initialCampaignPeriods = useRef<CampaignPeriod[]>([]);
  const [nonCampaignMonths,setNonCampaignMonths] = useState<string[]>([]);
  const monthlySchedule=!form.longTerm&&form.nonCampaign.promotionType==="monthly";
  const campaignPriceActive=form.campaignLongTerm||campaignPeriods.length>0;
  const storeToday=marketDate(marketFromPlatform(editingStore?.platform??storePlatform));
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
    Promise.all([readCreateDraft(packageDraftKey),readCreateDraft(calculatorDraftKey)])
      .then(drafts=>{
        if(current)setLocalDraftState({key:packageDraftKey,drafts:drafts.filter((draft):draft is CreateDraft=>draft!==null),failed:false});
      })
      .catch(()=>{if(current)setLocalDraftState({key:packageDraftKey,drafts:[],failed:true});});
    return()=>{current=false;};
  },[packageDraftKey,calculatorDraftKey,batchStore,storeId,calculatorBatch,selectedDraft,localDraftRefresh]);
  const bulkImageTargets = useMemo(()=>items.filter(item => item.storeId===storeId && item.version>0 &&
    !item.restoreDraft && !item.pendingVersion && packageImageMarkets(sellingMarkets(item)).length &&
    (item.storeName === "Mizino Premium" || storeName === "Mizino Premium" ||
      Boolean(packageImageDestination({id:item.storeId,name:item.storeName ?? storeName},"MY"))))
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
    setDisplayCount(30);setSelectedPackageIds([]);setKitPreview(null);setKitError("");setHistoryOpen(null);setOpenDetails(null);
    setRestoreDialog(null);
    setExpiryNotice(null);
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
    if(!allowSamples||loadedStoreId!==storeId||!storeId)setSampleMode(allowSamples&&!standaloneCreate&&(Boolean(reviewSamples)||new URLSearchParams(window.location.search).get("packageSamples")==="1"));
    const sequence=++loadSequence.current;
    setListState({storeId,status:"loading"});
    if (!hasPackageScope) {
      setItems([]);
      setSource("store-selection-required");
      setListState({storeId,status:"ready"});
      setCanDelete(false);
      setCanExportKits(false);
      setSelectedPackageIds([]);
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
      setListState({storeId,status:"ready",canOpenUploadFolder:data.canOpenUploadFolder===true,
        canRestore:data.canRestore===true,canExpireDrafts:data.canExpireDrafts===true,canAdjustOriginalPrice:data.canAdjustOriginalPrice===true});
      loadSucceeded=true;
      setSource(data.source ?? "");
      setCanDelete(data.canDelete === true);
      setCanExportKits(data.canExportKits === true);
      setUploadFolderShortcuts(Array.isArray(data.uploadFolderShortcuts)?data.uploadFolderShortcuts:[]);
      setSelectedPackageIds([]);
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
  },[storeId,storePlatform,allowSamplePreview,reviewSamples,standaloneCreate,staging]);

  function requestFulfillmentSheet(expectedSignature?: string) {
    return fetch("/api/packages/fulfillment-sheet", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ storeId: kitStore?.id, packageIds: selectedPackageIds, expectedSignature }),
      cache: "no-store",
    });
  }

  async function previewKitExport() {
    if(!kitStore)return;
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
    if (!kitPreview || !kitStore) return;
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
      anchor.download=`${kitStore.name.replace(/[^a-z0-9_-]+/gi,"-")}-Kit-Products.xls`;
      document.body.append(anchor); anchor.click(); anchor.remove();
      window.setTimeout(()=>URL.revokeObjectURL(url),60_000);
      packageUpdates.refresh();
      setKitPreview(null);
      setSelectedPackageIds([]);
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
  const scopedItems=useMemo(()=>sampleMode?(reviewSamples??packageSamples(storeId||"all",storeName)):(loadedStoreId===storeId?items:[]),[items,loadedStoreId,storeId,storeName,sampleMode,reviewSamples]);
  const firstSelectedPackage = scopedItems.find(item=>item.id===selectedPackageIds[0]);
  const kitStore = firstSelectedPackage && {
    id:firstSelectedPackage.storeId,
    name:firstSelectedPackage.storeName ?? (allStoresSelected ? firstSelectedPackage.storeId : storeName),
  };
  const canUsePackageMoves = !sampleMode && listReady
    && hasPackageScope && loadedStoreId === storeId && source === "database";
  const canRestoreSelected = filter === "expired" && canUsePackageMoves && listState.canRestore === true;
  const canExpireSelected = filter === "draft" && canUsePackageMoves
    && (listState.canExpireDrafts === true || listState.canRestore === true);
  const clientExpiry = canExpireSelected && listState.canRestore !== true;
  const canMoveSelected = canRestoreSelected||canExpireSelected;
  const canGenerateFulfillment = filter !== "draft" && !sampleMode && canExportKits && hasPackageScope
    && loadedStoreId === storeId && source === "database";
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
  const shownKitPackages = canGenerateFulfillment ? displayed.filter(kitEligible) : [];
  const shownKitStores = new Set(shownKitPackages.map(item=>item.storeId));
  const kitSelectionStoreId = kitStore?.id ?? (shownKitStores.size===1 ? shownKitPackages[0].storeId : undefined);
  const shownSelection = canMoveSelected ? displayed.filter(canRestoreSelected?restoreEligible:expireEligible)
    : shownKitPackages.filter(item=>item.storeId===kitSelectionStoreId);
  const showFulfillmentAction = canGenerateFulfillment&&kitStore&&selectedPackageIds.every(id=>
    scopedItems.some(item=>item.id===id&&item.storeId===kitStore.id&&kitEligible(item)));
  const shownSelectionIds = shownSelection.map(item=>item.id);
  const allShownSelected = shownSelectionIds.length>0&&shownSelectionIds.every(id=>selectedPackageIds.includes(id));
  const someShownSelected = shownSelectionIds.some(id=>selectedPackageIds.includes(id));
  const mergedSelectionIds = [...new Set([...selectedPackageIds,...shownSelectionIds])];
  const selectAllIssue = !canMoveSelected&&!kitSelectionStoreId&&shownKitStores.size>1 ? "Select one package to choose its store."
    : !shownSelectionIds.length ? "No eligible packages shown."
    : !allShownSelected&&mergedSelectionIds.length>(canExpireSelected?packageRestoreBatchLimit:kitPackageLimit)
      ? `Select up to ${canExpireSelected?packageRestoreBatchLimit:kitPackageLimit} packages.` : "";
  const showSelectionToolbar = listReady&&visible.length>0&&(canGenerateFulfillment||canMoveSelected);
  useEffect(()=>{
    const toolbar=selectionToolbar.current;
    const nav=toolbar?.closest(".app-shell")?.querySelector<HTMLElement>(":scope > .side");
    if(!toolbar||!nav)return;
    const update=()=>toolbar.style.setProperty("--package-mobile-nav-height",`${nav.offsetHeight}px`);
    update();
    if(typeof ResizeObserver==="undefined")return;
    const observer=new ResizeObserver(update);
    observer.observe(nav);
    return ()=>observer.disconnect();
  },[showSelectionToolbar]);
  const badgeStore = canTrackPackageUpdates && hasSelectedStore && !sampleMode && listReady && loadedStoreId === storeId && source === "database" ? storeId : "";
  const packageUpdates = usePackageChangeBadges(badgeStore, displayed);
  const packageGroups = new Map<string, PackageItem[]>();
  if (view==="list") {
    for (const item of displayed) {
      const key=allStoresSelected?item.storeId:item.name.trim().toLowerCase();
      const group=packageGroups.get(key);
      if(group)group.push(item);
      else packageGroups.set(key,[item]);
    }
  }
  const active = scopedItems.filter(item=>item.status==="active").length;
  const scheduled = scopedItems.filter(item=>item.status==="scheduled").length;
  const needsReviewCount = scopedItems.filter(item=>item.status==="draft"||item.status==="review").length;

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

  function setSellingScheduleType(type:SellingScheduleType) {
    if(type==="months"){
      const month=form.nonCampaign.promotionMonth||form.nonCampaign.effectiveFrom.slice(0,7);
      if(month)setNonCampaignMonths(current=>current.length?current:[month]);
      if(savedDateOrigin)setCampaignPeriods(current=>completePendingMonthlyDDays(current,savedDateOrigin.prices,form.markets,storeToday));
      setForm(current=>{
        const dates=monthDates(month);
        return {...current,longTerm:false,nonCampaign:{...current.nonCampaign,promotionType:"monthly",promotionMonth:month,effectiveFrom:dates.from,effectiveTo:dates.to}};
      });
    } else {
      setCampaignPeriods(current=>current.map(period=>period.fullDDay&&period.originalFrom&&period.originalFrom>period.effectiveFrom?
        {...period,effectiveFrom:period.originalFrom,fullDDay:false}:period));
      setForm(current=>({...current,longTerm:type==="long",nonCampaign:{...current.nonCampaign,promotionType:"custom",
        ...(type==="long"?{effectiveFrom:current.nonCampaign.effectiveFrom||monthDates(current.nonCampaign.promotionMonth).from,effectiveTo:""}:{})
      }}));
    }
  }

  function setNormalEndDate() {
    const today=marketDate(marketFromPlatform(editingStore?.platform??storePlatform));
    setForm(current=>({...current,longTerm:false,nonCampaign:{...current.nonCampaign,promotionType:"custom",
      effectiveTo:today<current.nonCampaign.effectiveFrom?current.nonCampaign.effectiveFrom:today}}));
  }

  function normalMonthRanges(month:string) {
    const referenceMarket=savedDateOrigin?.prices.find(line=>line.priceType==="non_campaign")?.market;
    const saved=savedDateOrigin?.prices.filter(line=>line.market===referenceMarket&&line.priceType==="non_campaign"&&
      line.promotionType==="monthly"&&line.effectiveFrom.slice(0,7)===month)??[];
    if(saved.length)return saved.map(line=>({from:line.effectiveFrom,to:line.effectiveTo??monthDates(month).to}));
    const range=monthDates(month);
    return [{...range,from:month===storeToday.slice(0,7)?storeToday:range.from}];
  }

  function monthlyCampaignWindow(month:string,event:CampaignEvent,months:string[],allowFullDDay=false) {
    if(!months.includes(month))return null;
    const ranges=normalMonthRanges(month);
    const full=allowFullDDay&&event==="dday"?crossMonthDDay(month):null;
    if(full&&full.from>=storeToday&&ranges.some(range=>range.from===month+"-01"&&range.to>=full.to))
      return {event,effectiveFrom:full.from,effectiveTo:full.to,fullDDay:true};
    const dates=blankDates(true);
    const first=months[0];
    dates.normal={...dates.normal,months,start:normalMonthRanges(first)[0]?.from??""};
    const window=batchCampaignWindow(month,event,ranges[0].from,dates);
    if(!window.available)return null;
    const previous=window.fullStart.slice(0,7);
    const available=previous!==month&&months.includes(previous)?[...normalMonthRanges(previous),...ranges]:ranges;
    // A gap in a legacy Normal schedule cannot be filled by a new Campaign.
    const covered=available.map(range=>({from:range.from>window.from?range.from:window.from,to:range.to<window.to?range.to:window.to}))
      .filter(range=>range.from<=range.to).sort((a,b)=>a.from.localeCompare(b.from));
    const latest=covered.at(-1);
    if(!latest)return null;
    const earlier=covered.at(-2);
    const nextDay=earlier?new Date(Date.parse(earlier.to+'T00:00:00Z')+86400000).toISOString().slice(0,10):"";
    return {event,effectiveFrom:earlier&&nextDay===latest.from?earlier.from:latest.from,effectiveTo:latest.to};
  }

  function lockedSellingMonth(month:string) {
    return month===normalStart?.slice(0,7)||campaignPeriods.some(period=>
      (campaignPeriodMonth(period.effectiveFrom,period.effectiveTo,period.event)===month||period.effectiveFrom.slice(0,7)===month)
      &&Boolean(campaignStart&&period.effectiveFrom<=storeToday));
  }

  function toggleSellingMonth(month:string) {
    const removing=nonCampaignMonths.includes(month);
    if(removing&&lockedSellingMonth(month))return;
    const months=removing?nonCampaignMonths.filter(value=>value!==month):[...nonCampaignMonths,month].sort();
    setNonCampaignMonths(months);
    setForm(current=>({...current,nonCampaign:{...current.nonCampaign,promotionMonth:months[0]??"",
      effectiveFrom:normalStart||monthDates(months[0]??"").from,effectiveTo:monthDates(months.at(-1)??"").to}}));
    if(removing){
      setCampaignPeriods(current=>current.flatMap(line=>{
        const campaignMonth=campaignPeriodMonth(line.effectiveFrom,line.effectiveTo,line.event);
        if(campaignMonth===month)return [];
        if(line.effectiveFrom.slice(0,7)===month&&months.includes(campaignMonth)){
          return [line.fullDDay?line:{...line,effectiveFrom:monthDates(campaignMonth).from}];
        }
        return [line];
      }));
    }else if(!form.samePricing&&!form.campaignLongTerm&&!withoutCampaign){
      const next=recurringEventIds.flatMap(event=>{
        const period=monthlyCampaignWindow(month,event,months,true);
        return period?[period]:[];
      });
      setCampaignPeriods(current=>[...current,...next.filter(period=>!current.some(line=>
        period.effectiveFrom<=line.effectiveTo&&line.effectiveFrom<=period.effectiveTo))]);
    }
  }

  function setSellingPriceMode(samePrice:boolean) {
    if(samePrice){
      setThreePeriodPrices(structuredClone(form.prices));
      const evidence=savedDateOrigin?.evidence;
      const scenarios=evidence?.scenarios;
      const fixedThree=calculatorSettings?.calculationKind==="three_period_recommendations"||
        scenarios?.length===3&&scenarios.every(scenario=>scenario.calculationKind==="three_period_recommendations");
      setPriceApplication(evidence?.priceApplication??(fixedThree?{mode:"uniform",sourcePeriod:"normal_1_15"}:undefined));
    } else {
      setThreePeriodPrices(null);
      setPriceApplication(undefined);
    }
    setForm(current=>({...current,pricingMode:samePrice?"uniform":!current.longTerm&&current.nonCampaign.promotionType==="custom"?"normal_campaign":"split_normal",samePricing:samePrice,
      prices:samePrice?current.prices:Object.fromEntries(MARKET_CODES.map(market=>{
        const saved=threePeriodPrices?.[market];
        const prices=current.prices[market];
        return [market,saved?.nonCampaignSelling?saved:{...prices,
          campaignOriginal:prices.campaignOriginal||prices.nonCampaignOriginal,
          campaignSelling:prices.campaignSelling||prices.nonCampaignSelling,
          normalLateSelling:prices.normalLateSelling||prices.nonCampaignSelling}];
      })) as Record<MarketName,MarketPrices>,
    }));
  }

  function toggleMarket(market:MarketName) {
    if (lockedMarkets.has(market)) return;
    setForm(current=>({...current,markets:current.markets.includes(market)
      ? current.markets.filter(item=>item!==market)
      : [...current.markets,market]}));
  }

  function updatePrice(market:MarketName,key:keyof MarketPrices,value:string,fromMatrix=false) {
    setForm(current=>{
      const splitLegacy=fromMatrix&&!current.samePricing&&current.pricingMode==="normal_campaign"&&
        (key==="nonCampaignSelling"||key==="normalLateSelling");
      const prices=splitLegacy?Object.fromEntries(MARKET_CODES.map(code=>[
        code,{...current.prices[code],normalLateSelling:current.prices[code].nonCampaignSelling},
      ])) as Record<MarketName,MarketPrices>:current.prices;
      const pricingMode=splitLegacy?"split_normal":current.pricingMode;
      return {...current,pricingMode,prices:{...prices,[market]:{
        ...prices[market],[key]:value,
        ...(current.samePricing&&key==="nonCampaignSelling"?{campaignSelling:value,normalLateSelling:value}:{}),
        ...((fromMatrix||pricingMode==="split_normal")&&key==="nonCampaignOriginal"
          ? {campaignOriginal:lockedMarkets.has(market)?prices[market].campaignOriginal:value} : {}),
      }}};
    });
  }

  function campaignOriginalValue(prices:MarketPrices) {
    return prices.campaignOriginal||(editingPackageId?prices.nonCampaignOriginal:"");
  }

  function renderPriceEditor() {
    const matrix=Boolean(editingPackageId);
    const split=!form.samePricing&&(matrix||form.pricingMode==="split_normal");
    const showCampaignPrice=!form.samePricing&&(matrix||campaignPriceActive);
    const shownMarkets=matrix?MARKET_CODES.filter(market=>form.markets.includes(market)):form.markets;
    const marketFields=shownMarkets.map(market=>{
      const locked=lockedMarkets.has(market);
      const prices=form.prices[market];
      const separateCampaignOriginal=!matrix&&showCampaignPrice&&(
        (!split&&!locked)||Boolean(prices.campaignOriginal&&Number(prices.campaignOriginal)!==Number(prices.nonCampaignOriginal)));
      const samePrice=Boolean(prices.nonCampaignOriginal)&&Number(prices.nonCampaignOriginal)===Number(prices.nonCampaignSelling)
        ||campaignPriceActive&&showCampaignPrice&&Boolean(campaignOriginalValue(prices))&&Number(campaignOriginalValue(prices))===Number(prices.campaignSelling);
      return {market,locked,prices,separateCampaignOriginal,samePrice};
    });
    const lateDates=split&&monthlySchedule?nonCampaignMonths.flatMap(month=>{
      const lateStart=month+"-16";
      return normalMonthRanges(month).filter(range=>range.to>=lateStart)
        .map(range=>sellingDateRangeLabel(range.from>lateStart?range.from:lateStart,range.to));
    }).join(" · "):"";
    type PriceField = { key:keyof MarketPrices; label:string; detail?:string; detailId?:string };
    const fields:PriceField[]=[
      {key:"nonCampaignOriginal",label:"Original Price"},
      {key:"nonCampaignSelling",label:form.samePricing?"Discounted Price":matrix?"Normal Day 1–15":split?"Normal Day · 1–15":"Normal Day Price"},
    ];
    if(split)fields.push({key:"normalLateSelling",label:matrix?"Normal Day 16–31":"Normal Day · 16–Month End",
      detail:lateDates,detailId:"package-price-late-dates"});
    if(marketFields.some(market=>market.separateCampaignOriginal))fields.push({key:"campaignOriginal",label:"Campaign Original Price"});
    if(showCampaignPrice)fields.push({key:"campaignSelling",label:matrix?"Campaign Day":"Campaign Day Price",
      ...(!campaignPriceActive?{detail:"Select Campaign dates to apply this price.",detailId:"package-price-campaign-dates"}:{})});

    function hasField(field:PriceField,market:typeof marketFields[number]) {
      return field.key!=="campaignOriginal"||market.separateCampaignOriginal;
    }

    function priceInput({key,label}:PriceField,{market,prices,locked,separateCampaignOriginal}:typeof marketFields[number],description?:string) {
      const readOnly=locked&&(key==="nonCampaignOriginal"&&!canEditSavedOriginal||key==="campaignOriginal");
      const value=matrix&&key==="normalLateSelling"&&form.pricingMode==="normal_campaign"?prices.nonCampaignSelling:prices[key];
      return <input aria-label={market+" "+(key==="campaignSelling"?"Campaign Day Price":label)} data-price-field={key}
        required={key!=="campaignSelling"||campaignPriceActive} readOnly={readOnly} aria-describedby={readOnly&&!canEditSavedOriginal?"package-original-price-lock":description}
        type="number" min=".01" step=".01" value={value} onChange={event=>{
          const value=event.currentTarget.value;
          updatePrice(market,key,value,matrix);
          if(!matrix&&key==="nonCampaignOriginal"&&showCampaignPrice&&!separateCampaignOriginal&&!split)
            updatePrice(market,"campaignOriginal",value);
        }}/>;
    }

    const matchingMarkets=marketFields.filter(market=>market.samePrice);
    return <div className={`package-price-editor${editingPackageId?" package-price-editor-matrix":""}`}
      style={editingPackageId?{"--price-market-count":marketFields.length} as CSSProperties:undefined}
      role="group" aria-label="Package prices">
      <div className="package-price-heading"><h4>Prices</h4>
        {lockedOriginal&&!canEditSavedOriginal&&<small id="package-original-price-lock">Original Price is locked for saved markets.</small>}
      </div>
      {matrix&&marketFields.length>0?<div className="package-price-matrix-scroll" role="region" aria-label="Prices by market" tabIndex={0}>
        <table className="package-price-matrix">
          <thead><tr>
            <th scope="col" aria-label="Price type"/>
            {marketFields.map(({market})=><th scope="col" key={market}>
              {MARKET_CONFIG[market].name} <small>{MARKET_CONFIG[market].symbol}</small>
            </th>)}
          </tr></thead>
          <tbody>{fields.map(field=><tr key={field.key}>
            <th scope="row">{field.label}
              {field.detail&&<small id={field.detailId} className="package-price-dates">{field.detail}</small>}
            </th>
            {marketFields.map(entry=><td key={entry.market} data-market={entry.market}>
              {priceInput(field,entry,field.detail?field.detailId:undefined)}
            </td>)}
          </tr>)}</tbody>
        </table>
        {matchingMarkets.length>0&&<p className="package-price-matrix-warning">
          {matchingMarkets.map(({market})=>market).join(", ")} · Original and discounted price match.
        </p>}
      </div>:marketFields.map(entry=><div className="package-price-market" key={entry.market} role="group" aria-label={MARKET_CONFIG[entry.market].name+" prices"}>
        <strong>{entry.market} <small>{MARKET_CONFIG[entry.market].symbol}</small></strong>
        <div className="package-price-fields">{fields.filter(field=>hasField(field,entry)).map(field=><label key={field.key}>
          <span>{field.label}</span>{priceInput(field,entry)}
          {field.detail&&<small className="package-price-dates">{field.detail}</small>}
        </label>)}</div>
        {entry.samePrice&&<small className="package-price-warning">Original and discounted price match.</small>}
      </div>)}
    </div>;
  }

  function recurringRule():RecurringCampaignRule|null {
    if (!form.campaignLongTerm||form.samePricing) return null;
    const selectedEvents=form.campaign.campaignEvents.flatMap(id=>recurringEvents.filter(event=>event.id===id));
    const first=selectedEvents[0];
    return {
      schema:1,startDate:form.campaign.effectiveFrom,endDate:form.campaign.effectiveTo||null,
      events:selectedEvents.map(event=>({
        ...event,prices:Object.fromEntries(form.markets.map(market=>[market,{
          originalPrice:Number(originalPriceEdits[market]??(lockedMarkets.has(market)
            ? event.prices[market]?.originalPrice || campaignOriginalValue(form.prices[market])
            : campaignOriginalValue(form.prices[market]))),
          sellingPrice:Number(changingOriginalPrice&&form.prices[market].campaignSelling===first?.prices[market]?.sellingPrice
            ? event.prices[market]?.sellingPrice||form.prices[market].campaignSelling : form.prices[market].campaignSelling),
        }])) as RecurringCampaignEvent["prices"],
      })),
    };
  }

  function activateRecurringCampaign() {
    setForm(current=>({...current,campaignLongTerm:true,campaign:{...current.campaign,promotionType:"custom",campaignEvents:current.campaign.campaignEvents.length?current.campaign.campaignEvents:["dday","mid_month","payday"],effectiveFrom:campaignStart||current.nonCampaign.effectiveFrom,effectiveTo:""}}));
  }

  function useFixedCampaignDates() {
    setForm(current=>({...current,campaignLongTerm:false}));
    setCampaignPeriods(current=>current.filter(period=>Boolean(period.effectiveTo)));
  }

  function recurringCampaignEditor() {
    return <div className="recurring-campaign-editor">
      {form.campaign.effectiveFrom!==form.nonCampaign.effectiveFrom&&<details className="selling-saved-ranges">
        <summary>Saved Campaign start · {sellingDateRangeLabel(form.campaign.effectiveFrom,form.campaign.effectiveFrom)}</summary>
        <label className="selling-toolbar-date">Campaign starts<input type="date" disabled={Boolean(campaignStart)} value={form.campaign.effectiveFrom}
          onChange={event=>{const start=event.currentTarget.value;setForm(current=>({...current,campaign:{...current.campaign,effectiveFrom:start}}));}}/></label>
      </details>}
      <fieldset className="recurring-event-options"><legend>Campaign days</legend>{recurringEvents.map(event=>{
        const selected=form.campaign.campaignEvents.includes(event.id);
        return <label className={`recurring-event${selected?" selected":""}`} key={event.id}><input type="checkbox" checked={selected} onChange={()=>setForm(current=>({...current,campaign:{...current.campaign,campaignEvents:selected?current.campaign.campaignEvents.filter(id=>id!==event.id):[...current.campaign.campaignEvents,event.id]}}))}/><b>{sellingCampaignLabels[event.id]}</b></label>;
      })}</fieldset>
      {editingPackageId&&<div className="recurring-end-date-control">{showRecurringEndDate||form.campaign.effectiveTo?<><label>Campaign ends<input aria-label="Campaign end date" type="date" value={form.campaign.effectiveTo} min={form.campaign.effectiveFrom} onChange={event=>setForm(current=>({...current,campaign:{...current.campaign,effectiveTo:event.target.value}}))}/></label><button type="button" onClick={()=>{setShowRecurringEndDate(false);setForm(current=>({...current,campaign:{...current.campaign,effectiveTo:""}}));}}>Keep Ongoing</button></>:<button type="button" onClick={()=>setShowRecurringEndDate(true)}>Set Campaign End Date</button>}</div>}
    </div>;
  }

  function toggleEarlyBirdCampaign(event:CampaignPeriod) {
    setCampaignPeriods(current=>{
      const gaps=uncoveredCampaignDates(event,current);
      if(!gaps.length)return current.flatMap(period=>excludingCampaignDates(period,event));

      const originals=originalCampaignSchedules.current.filter(line=>line.market===form.markets[0]&&line.effectiveTo!==null);
      const restored:CampaignPeriod[]=[];
      let missing=gaps;
      for(const source of originals){
        const saved={effectiveFrom:source.effectiveFrom,effectiveTo:source.effectiveTo!};
        for(const gap of missing){
          const from=saved.effectiveFrom>gap.effectiveFrom?saved.effectiveFrom:gap.effectiveFrom;
          const to=saved.effectiveTo<gap.effectiveTo?saved.effectiveTo:gap.effectiveTo;
          if(from<=to)restored.push({...event,effectiveFrom:from,effectiveTo:to,originalFrom:saved.effectiveFrom,originalTo:saved.effectiveTo});
        }
        missing=missing.flatMap(gap=>excludingCampaignDates(gap,saved));
      }
      const merged:CampaignPeriod[]=[];
      for (const period of [...current,...restored,...missing.map(gap=>({...event,...gap}))]
        .sort((a,b)=>a.effectiveFrom.localeCompare(b.effectiveFrom))) {
        const last=merged.at(-1);
        if(last?.originalFrom&&last.originalFrom===period.originalFrom&&last.originalTo===period.originalTo&&
          offsetCampaignDate(last.effectiveTo,1)===period.effectiveFrom)last.effectiveTo=period.effectiveTo;
        else merged.push({...period});
      }
      return merged;
    });
  }

  function finiteCampaignEditor() {
    const dates=blankDates(true);
    dates.normal={...dates.normal,mode:"custom",start:form.nonCampaign.effectiveFrom,end:form.nonCampaign.effectiveTo};
    const earlyBird=!monthlySchedule&&!form.longTerm;
    const earlyBirdWindows=earlyBird?earlyBirdCampaignWindows(dates):[];
    const campaignKeys=(market:MarketName)=>originalCampaignSchedules.current.filter(line=>line.market===market)
      .map(line=>line.effectiveFrom+"|"+line.effectiveTo).sort().join(",");
    const sharedCampaignDates=!earlyBird||[...lockedMarkets].every(market=>campaignKeys(market)===campaignKeys(form.markets[0]));
    const savedEarlyBird=savedDateOrigin?.normalType==="custom"&&
      dates.normal.start===savedDateOrigin.normalFrom&&dates.normal.end===savedDateOrigin.normalTo?savedDateOrigin:null;
    const crossingNormalGap=(event:CampaignPeriod)=>savedEarlyBird&&[...lockedMarkets].some(market=>{
      const covered=savedEarlyBird.prices.flatMap(line=>line.market===market&&line.priceType==="non_campaign"&&line.effectiveTo!==null?
        [{effectiveFrom:line.effectiveFrom,effectiveTo:line.effectiveTo}]:[]);
      return uncoveredCampaignDates(event,covered).length>0;
    });
    const savedMonths=campaignPeriods.map(period=>campaignPeriodMonth(period.effectiveFrom,period.effectiveTo,period.event)).filter(Boolean);
    const months=[...new Set([...savedMonths,...(monthlySchedule?nonCampaignMonths:
      form.longTerm?[form.nonCampaign.effectiveFrom.slice(0,7)].filter(Boolean):earlyBirdWindows.map(window=>campaignPeriodMonth(window.from,window.to)))])].sort();
    if(!months.length)return null;
    return <div className="selling-month-plans campaign-month-editor" role="group" aria-label="Campaign days">
      <div className="selling-event-head" aria-hidden="true">
        <span>{monthlySchedule?"Selling dates":"Campaign dates"}</span>{recurringEventIds.map(event=><span key={event}>{sellingCampaignLabels[event]}</span>)}
      </div>
      {months.map(month=>{
        const ranges=campaignPeriods.filter(period=>campaignPeriodMonth(period.effectiveFrom,period.effectiveTo,period.event)===month);
        const options=recurringEventIds.map(event=>{
          const early=earlyBirdWindows.find(window=>window.event===event&&campaignPeriodMonth(window.from,window.to)===month);
          const candidate=monthlySchedule?monthlyCampaignWindow(month,event,nonCampaignMonths,true):early?{event,effectiveFrom:early.from,effectiveTo:early.to}:form.longTerm?
            monthlyCampaignWindow(month,event,[month]):null;
          const full=event==="dday"&&monthlySchedule?crossMonthDDay(month):null;
          const matched=ranges.find(line=>(line.event??campaignEventForDates(line.effectiveFrom,line.effectiveTo))===event ||
            (candidate&&line.effectiveFrom===candidate.effectiveFrom&&line.effectiveTo===candidate.effectiveTo)||
            (full&&full.from<=line.effectiveFrom&&full.to===line.effectiveTo));
          return {event,candidate,matched};
        });
        const custom=ranges.filter(line=>!options.some(option=>option.matched===line));
        const sellingRanges=monthlySchedule&&nonCampaignMonths.includes(month)?normalMonthRanges(month):[];
        return <div className="selling-month-plan campaign-month-card" role="group" aria-label={packageMonthLabel(month)} key={month}>
          <div className="selling-period"><strong>{packageMonthLabel(month)}</strong>
            {sellingRanges.map(range=><small key={range.from}>{sellingDateRangeLabel(range.from,range.to)}</small>)}
          </div>
          <div className="selling-event-list">{options.map(({event,candidate,matched})=>{
            const period=matched??candidate;
            const overlaps=Boolean(candidate&&campaignPeriods.some(line=>line!==matched&&candidate.effectiveFrom<=line.effectiveTo&&line.effectiveFrom<=candidate.effectiveTo));
            const gaps=earlyBird&&candidate?uncoveredCampaignDates(candidate,campaignPeriods):[];
            const covered=earlyBird&&candidate?gaps.length===0:Boolean(matched);
            const partial=earlyBird&&Boolean(candidate)&&!covered&&overlaps;
            const wouldRemoveSavedCampaign=earlyBird&&candidate&&covered&&lockedOriginal&&originalCampaignSchedules.current.length>0&&
              campaignPeriods.every(line=>line.effectiveFrom>=candidate.effectiveFrom&&line.effectiveTo<=candidate.effectiveTo);
            const disabledReason=earlyBird
              ? !candidate||crossingNormalGap(candidate)?"Outside selling dates":!sharedCampaignDates?"Saved dates differ by market":
                lockedOriginal&&candidate.effectiveFrom<=storeToday?"Already started":wouldRemoveSavedCampaign?"Keep at least one Campaign date":""
              : !period?"Outside selling dates":campaignStart&&period.effectiveFrom<=storeToday?"Already started":
                !matched&&overlaps?"Overlaps saved dates":!matched&&monthlySchedule&&!nonCampaignMonths.includes(month)?"Outside selling dates":"";
            const full=event==="dday"&&monthlySchedule?crossMonthDDay(month):null;
            const shortened=full&&period&&period.effectiveFrom!==full.from;
            const displayed=earlyBird?candidate:period;
            return <div className="selling-event-choice" key={event}><label><input type="checkbox" aria-label={sellingCampaignLabels[event]}
              checked={covered} ref={input=>{if(input)input.indeterminate=partial;}}
              disabled={Boolean(disabledReason)} onChange={()=>{
                if(earlyBird&&candidate)toggleEarlyBirdCampaign(candidate);
                else setCampaignPeriods(current=>matched?current.filter(line=>line!==matched):candidate?[...current,candidate]:current);
              }}/>
              <span>{sellingCampaignLabels[event]}</span>
              <small>{full?`${sellingDateRangeLabel(full.from,full.to)} · 4 days`:
                displayed?sellingDateRangeLabel(displayed.effectiveFrom,displayed.effectiveTo):"Outside selling dates"}
                {displayed&&disabledReason&&<span className="selling-event-full">{disabledReason}</span>}
                {partial&&!disabledReason&&<span className="selling-event-full">Partially included</span>}
                {shortened&&<span className="selling-event-full">{matched?"Saved: ":"Available: "}{sellingDateRangeLabel(period.effectiveFrom,period.effectiveTo)}</span>}
              </small>
              </label>
            </div>;
          })}</div>
          {custom.length>0&&<details className="selling-saved-ranges">
            <summary>Saved custom Campaign dates</summary>
            {custom.map(line=><p key={line.effectiveFrom+"|"+line.effectiveTo}>{sellingDateRangeLabel(line.effectiveFrom,line.effectiveTo)}</p>)}
            {campaignPeriods.length===1&&<div className="selling-toolbar-fields">
              <label className="selling-toolbar-date">Campaign starts<input type="date" value={custom[0].effectiveFrom} disabled={Boolean(campaignStart)}
                onChange={event=>{const from=event.currentTarget.value;if(!from)return;setCampaignPeriods(current=>current.map(line=>({...line,effectiveFrom:from})));}}/></label>
              <label className="selling-toolbar-date">Campaign ends<input type="date" value={custom[0].effectiveTo} min={custom[0].effectiveFrom}
                onChange={event=>{const to=event.currentTarget.value;if(!to)return;setCampaignPeriods(current=>current.map(line=>({...line,effectiveTo:to})));}}/></label>
            </div>}
          </details>}
        </div>;
      })}
    </div>;
  }

  function priceSchedules():PriceScheduleInput[] {
    const schedules:PriceScheduleInput[]=[];
    // The normal editor previews an eligible full Double Day. Keep saved dates
    // when changing Original Price unless the user also changed the Campaign selection.
    const keepSavedCampaignDates=changingOriginalPrice&&JSON.stringify(campaignPeriods)===JSON.stringify(initialCampaignPeriods.current);
    const selectedCampaignPeriods=keepSavedCampaignDates?campaignPeriods.map(period=>
      period.fullDDay&&period.originalFrom&&period.originalFrom>period.effectiveFrom
        ? {...period,effectiveFrom:period.originalFrom,fullDDay:false} : period,
    ):campaignPeriods;
    const existingMarkets=lockedOriginal ? form.markets.filter(market=>lockedMarkets.has(market)) : form.markets;
    existingMarkets.forEach(market=>{
      const nonCampaign:PriceScheduleInput={market,priceType:"non_campaign",originalPrice:form.prices[market].nonCampaignOriginal,sellingPrice:form.prices[market].nonCampaignSelling,promotionType:form.nonCampaign.promotionType,effectiveFrom:form.nonCampaign.effectiveFrom,effectiveTo:form.longTerm?null:form.nonCampaign.effectiveTo};
      const savedNormal=savedDateOrigin?.prices.filter(line=>line.market===market&&line.priceType==="non_campaign")??[];
      const baseline=savedNormal.find(line=>line.effectiveTo===null)??savedNormal[0];
      const originalChanged=baseline&&Number(nonCampaign.originalPrice)!==baseline.originalPrice;
      const priceChanged=baseline&&Number(nonCampaign.sellingPrice)!==baseline.sellingPrice;
      const preserveNormal=(line:PriceSchedule):PriceScheduleInput=>({...line,
        originalPrice:originalChanged?nonCampaign.originalPrice:String(line.originalPrice),
        sellingPrice:form.samePricing||priceChanged?nonCampaign.sellingPrice:String(line.sellingPrice),
      });
      const keepCustomDates=!form.longTerm&&savedDateOrigin?.normalType==="custom"&&savedNormal.length>0&&
        savedNormal.every(line=>line.effectiveTo!==null)&&nonCampaign.effectiveFrom===savedDateOrigin.normalFrom&&
        nonCampaign.effectiveTo===savedDateOrigin.normalTo;
      const normalLines=form.longTerm||form.nonCampaign.promotionType!=="monthly"
        ? keepCustomDates?savedNormal.map(preserveNormal):[nonCampaign]
        : nonCampaignMonths.flatMap(month=>{
        const existing=savedNormal.filter(line=>line.promotionType==="monthly"&&line.effectiveFrom.slice(0,7)===month);
        if(existing.length)return existing.map(preserveNormal);
        const range=monthDates(month);
        return [{...nonCampaign,promotionType:"monthly" as const,
          effectiveFrom:month===storeToday.slice(0,7)?storeToday:range.from,effectiveTo:range.to}];
      });
      schedules.push(...normalLines);
      if(form.samePricing&&withoutCampaign)return;
      const campaignOriginal=form.samePricing?nonCampaign.originalPrice:campaignOriginalValue(form.prices[market]);
      const campaignSelling=form.samePricing?nonCampaign.sellingPrice:form.prices[market].campaignSelling;
      if (!form.samePricing&&form.campaignLongTerm) {
        schedules.push({market,priceType:"campaign",originalPrice:campaignOriginal,sellingPrice:campaignSelling,promotionType:"custom",effectiveFrom:form.campaign.effectiveFrom,effectiveTo:form.campaign.effectiveTo||null});
        return;
      }
      if (editingPackageId) {
        const retained=originalCampaignSchedules.current.filter(line=>line.market===market);
        if (form.samePricing) {
          const removedMonths=monthlySchedule?savedDateOrigin?.normalMonths.filter(month=>!nonCampaignMonths.includes(month))??[]:[];
          const stillSelected=retained.flatMap(line=>{
            const month=campaignPeriodMonth(line.effectiveFrom,line.effectiveTo??"");
            if(removedMonths.includes(month))return [];
            const updated=selectedCampaignPeriods.find(period=>period.fullDDay&&period.originalFrom===line.effectiveFrom&&period.originalTo===line.effectiveTo);
            if(monthlySchedule&&updated)return [{...line,effectiveFrom:updated.effectiveFrom,effectiveTo:updated.effectiveTo}];
            if(removedMonths.includes(line.effectiveFrom.slice(0,7))&&nonCampaignMonths.includes(month))
              return [{...line,effectiveFrom:monthDates(month).from}];
            return [line];
          });
          if (stillSelected.length) stillSelected.forEach(line=>schedules.push({...line,originalPrice:campaignOriginal,sellingPrice:campaignSelling}));
          else normalLines.forEach(line=>schedules.push({...line,priceType:"campaign"}));
          return;
        }
        const first=retained[0];
        const pricesEdited=Boolean(first)&&(
          Number(campaignOriginal)!==first.originalPrice||Number(campaignSelling)!==first.sellingPrice
        );
        selectedCampaignPeriods.forEach(period=>{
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
      selectedCampaignPeriods.forEach(period=>{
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
          originalPrice:normal?prices.nonCampaignOriginal:campaignOriginalValue(prices),
          sellingPrice:normal?prices.nonCampaignSelling:prices.campaignSelling,
        });
      }
    }
    return schedules.map(line=>{
      const original=originalPriceEdits[line.market]??(lockedMarkets.has(line.market)?savedOriginalPrice(savedDateOrigin.prices,line):undefined);
      return original===undefined?line:{...line,originalPrice:String(original)};
    });
  }

  function calculatorSellingPriceEdited() {
    if (savedDateOrigin?.evidence?.source!=="Calculator") return false;
    const baseline=savedDateOrigin.prices.map(line=>({...line,originalPrice:line.sellingPrice}));
    return priceSchedules().some(line=>line.market==="MY"&&Number(line.sellingPrice)!==savedOriginalPrice(baseline,line))
      || Number(form.prices.MY.normalLateSelling)!==savedDateOrigin.lateSelling && form.pricingMode==="split_normal";
  }

  function validateForm() {
    const errors:FormError[]=[];
    const addError=(section:FormSection,message:string)=>errors.push({section,message});
    if(savedDateOrigin){
      const schedules=priceSchedules();
      const carriedNormal=normalPeriodsBeforeOngoing(savedDateOrigin.prices);
      const changed=changedPackageStart(savedDateOrigin.prices,[...schedules,...carriedNormal],savedDateOrigin.status,marketDate(marketFromPlatform(editingStore?.platform??storePlatform)));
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
      const hiddenSavedMonths=savedDateOrigin?.prices.filter(line=>line.priceType==="non_campaign"&&line.promotionType==="monthly")
        .map(line=>line.effectiveFrom.slice(0,7))
        .filter(month=>!savedDateOrigin.normalMonths.includes(month)&&!nonCampaignMonths.includes(month))??[];
      if(hiddenSavedMonths.length){
        const months=[...new Set(hiddenSavedMonths)].sort().map(shortMonthLabel).join(", ");
        addError("Pricing & Promotion",`Some markets already sell in ${months}. Select those months to include them in the shared schedule before saving.`);
      }
      if(!nonCampaignMonths.length)addError("Pricing & Promotion","Select at least one Normal Day month.");
      if(nonCampaignMonths.some(month=>!/^\d{4}-\d{2}$/.test(month)))addError("Pricing & Promotion","Choose a valid Normal Day month.");
    } else validatePeriod("Non-Campaign",form.nonCampaign);
    {
      if (form.campaignLongTerm&&!form.samePricing) {
        try { validateRecurringCampaign(recurringRule(),form.markets); }
        catch(error) { addError("Pricing & Promotion",error instanceof Error?error.message:"Check the monthly Campaign events."); }
      } else if (!form.samePricing) {
        if(monthlySchedule&&campaignPeriods.some(period=>!nonCampaignMonths.includes(campaignPeriodMonth(period.effectiveFrom,period.effectiveTo,period.event)))) {
          addError("Pricing & Promotion","Select the months that contain saved Campaign dates in Selling Schedule.");
        }
        campaignPeriods.forEach((period,index)=>{
          if (!period.effectiveFrom||!period.effectiveTo) addError("Pricing & Promotion",`Enter both dates for Campaign period ${index+1}.`);
          else if (period.effectiveTo<period.effectiveFrom) addError("Pricing & Promotion",`Campaign period ${index+1} end date cannot be before its start date.`);
        });
        const keys=campaignPeriods.map(period=>`${period.effectiveFrom}|${period.effectiveTo}`);
        if (new Set(keys).size!==keys.length) addError("Pricing & Promotion","Campaign date ranges must be unique.");
        if (campaignPeriods.some((period,index)=>period.originalFrom===undefined&&campaignPeriods.some((other,otherIndex)=>otherIndex!==index&&period.effectiveFrom<=other.effectiveTo&&other.effectiveFrom<=period.effectiveTo))) addError("Pricing & Promotion","New Campaign events cannot overlap saved dates. Remove saved custom dates before selecting events inside the same range.");
      }
    }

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
      if (campaignPriceActive&&!form.samePricing) validatePrice("Campaign",originalPriceEdits[market]??campaignOriginalValue(form.prices[market]),form.prices[market].campaignSelling);
    });

    if(components.length>MAX_INVENTORY_ITEMS)addError("Inventory Items",`Use up to ${MAX_INVENTORY_ITEMS} inventory items.`);
    if(!editingPackageId||!inventoryLinesUnchanged(originalInventory.current,components))inventoryDuplicates.forEach(d=>addError("Inventory Items",d.message));
    if (!components.length) addError("Inventory Items","Add at least one OXM inventory item.");
    components.forEach((line,index)=>{
      if (!line.inventorySku.trim()) addError("Inventory Items",`Enter the OXM inventory SKU for item ${index+1}.`);
      if (!line.name.trim()) addError("Inventory Items",`Enter the name for inventory item ${index+1}.`);
      if (!Number.isInteger(line.quantity)||line.quantity<1) addError("Inventory Items",`Enter a whole-number quantity of at least 1 for inventory item ${index+1}.`);
    });
    if (!changingOriginalPrice&&!form.changeNote.trim()) addError("Package Details","Enter a change note explaining this package version.");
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
      setImageUploadError(`${imageStore.name}: Ask your Dashboard administrator to set up a Dashboard Upload folder before creating packages.`);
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
      const monthlyDDayLeadIns=[...new Set(campaignPeriods.filter(period=>period.fullDDay&&
        campaignLines.some(line=>line.effectiveFrom===period.effectiveFrom&&line.effectiveTo===period.effectiveTo))
        .map(period=>period.effectiveTo.slice(0,7)))];
      const response = await fetch("/api/packages",{
        method:"POST",
        headers:{"Content-Type":"application/json"},
        body:JSON.stringify({priceApplication,priceAdjustmentReason,name:form.name,mode,clientRequestId,
          ...(changingOriginalPrice?{originalPriceEdits}:{}),
          ...(monthlySchedule&&monthlyDDayLeadIns.length?{monthlyDDayLeadIns}:{}),...(!campaignLines.length?{campaignDisabled:true}:{}),...(inventoryCatalogEnabled?{captureInventory:true}:{}),markets:form.markets,changeNote:form.changeNote,
          pricingMode:form.samePricing?"uniform":form.pricingMode,normalMonthlyRule:form.pricingMode==="split_normal"?{schema:1,prices:Object.fromEntries(form.markets.map(m=>[m,{early:{originalPrice:Number(form.prices[m].nonCampaignOriginal),sellingPrice:Number(form.prices[m].nonCampaignSelling)},late:{originalPrice:Number(form.prices[m].nonCampaignOriginal),sellingPrice:Number(form.prices[m].normalLateSelling)}}]))}:null,priceSchedules:schedules,samePricing:form.samePricing,longTerm:form.longTerm,campaignLongTerm:!form.samePricing&&form.campaignLongTerm||campaignLines.length>0&&campaignLines.every(line=>line.effectiveTo===null),recurringCampaign:recurringRule(),storeId:editingStore?.id??storeId,storeName:editingStore?.name??storeName,components,platforms,packageId:editingPackageId,expectedVersion:editingVersion??undefined,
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
      const response=await fetch("/api/packages",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({
        action:"publish",packageId:item.id,expectedVersion:item.version,
      })});
      const data=await response.json();
      setMessageType(response.ok?"success":"error");
      setMessage(response.ok?`${item.name} ${item.restoreDraft?"published":"created"} · Google Sheet synced`:data.error??"Could not publish the package.");
      if(response.ok&&item.restoreDraft)setFilter(data.status==="scheduled"?"scheduled":"active");
      await load();
    }catch{setMessageType("error");setMessage("Could not reach the server. Try again.");}
    finally{setSaving(false);}
  }

  async function saveRestoredPackage(dates:RestoredDateInput[],setLongTerm:boolean,campaignChoices:RestoreCampaignChoice[]) {
    if(!restoreDialog)return "Open the restored package again to continue.";
    const {item,action}=restoreDialog;
    setSaving(true);
    try {
      const response=await fetch("/api/packages",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({
        action,packageId:item.id,expectedVersion:item.version,
        ...(action==="restore-dates"?{dates,setLongTerm,...(campaignChoices.length?{campaignChoices}:{})}:{}),
      })});
      const data=await response.json();
      if(!response.ok)return data.error??"Could not save the restored package.";
      setRestoreDialog(null);
      setFilter("draft");
      setMessageType("success");
      setMessage(action==="restore"
        ? item.draftMovedToExpired?`${item.name} returned to Draft.`:`${item.name} moved to Draft. Set new selling dates before publishing.`
        : "New dates saved. The package is ready to publish.");
      await load(true);
      return null;
    }catch{
      return "Could not confirm the save. Reload the package list before trying again.";
    }finally{
      setSaving(false);
    }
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
    const sourceMarkets=MARKET_CODES.filter(market=>sourceSchedules.some(line=>line.market===market)||item.recurringCampaign?.events.some(event=>event.prices[market]));
    const schedules=sourceMarkets.flatMap(market=>{
      const available=sourceSchedules.filter(line=>line.market===market);
      const base=available[0]??fallbackSchedule("campaign");
      return (["non_campaign","campaign"] as PriceType[]).map(priceType=>
        (priceType==="non_campaign"?available.find(line=>line.priceType==="non_campaign"&&line.effectiveTo===null):undefined)
        ??available.find(line=>line.priceType===priceType)??{...base,priceType,market});
    });
    const nc=schedules.find(line=>line.priceType==="non_campaign")??fallbackSchedule("non_campaign");
    const savedNormal=sourceSchedules.filter(line=>line.priceType==="non_campaign");
    const activeNormal=savedNormal.filter(line=>line.effectiveTo===null);
    const normalFrom=(activeNormal.length?activeNormal:savedNormal).map(line=>line.effectiveFrom).sort()[0]??nc.effectiveFrom;
    const normalTo=savedNormal.map(line=>line.effectiveTo??"").sort().at(-1)??"";
    const evidence=item.calculatorSettings?._pricingEvidence as PricingEvidence|undefined;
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
    const savedLeadIns=readMonthlyDDayLeadIns(item.calculatorSettings?._monthlyDDayLeadIns);
    const finiteCampaignPeriods=sourceSchedules.filter(line=>line.market===markets[0]&&line.priceType==="campaign").map(line=>({
      effectiveFrom:line.effectiveFrom,effectiveTo:line.effectiveTo??"",originalFrom:line.effectiveFrom,originalTo:line.effectiveTo??"",
      fullDDay:savedLeadIns.includes(savedMonthlyDDayAnchor(line)??""),
    }));
    const normalMonths=[...new Set(savedNormal.filter(line=>line.market===markets[0]&&line.promotionType==="monthly").map(line=>line.effectiveFrom.slice(0,7)))].sort();
    setNonCampaignMonths(normalMonths);
    setSavedDateOrigin(stored?{prices:sourceSchedules,status:item.status,normalFrom,normalTo,normalType:nc.promotionType,normalMonths,evidence,lateSelling:readNormalMonthlyRule(item.calculatorSettings)?.prices.MY?.late.sellingPrice}:null);
    const editToday=marketDate(marketFromPlatform(item.storePlatform??storePlatform));
    const editorCampaignPeriods=nc.promotionType==="monthly"
      ? completePendingMonthlyDDays(finiteCampaignPeriods,sourceSchedules,markets,editToday) : finiteCampaignPeriods;
    initialCampaignPeriods.current=editorCampaignPeriods;
    setCampaignPeriods(editorCampaignPeriods);
    setEditingPackageId(stored ? item.id : null);
    setEditingVersion(stored ? item.version : null);
    setEditingStore({id:item.storeId,name:item.storeName??storeName,platform:item.storePlatform??storePlatform});
    setForm({
      name:item.name,markets,samePricing,pricingMode:pricingMode(item.calculatorSettings?._pricingMode),longTerm:sourceSchedules.some(line=>line.priceType==="non_campaign"&&line.effectiveTo==null),campaignLongTerm:Boolean(item.recurringCampaign)||sourceSchedules.some(line=>line.priceType==="campaign"&&line.effectiveTo==null),
      nonCampaign:{promotionType:nc.promotionType,promotionMonth:nc.promotionType==="monthly"?sourceSchedules.filter(line=>line.priceType==="non_campaign").map(line=>line.effectiveFrom).sort()[0]?.slice(0,7)??"":"",effectiveFrom:normalFrom,effectiveTo:normalTo},
      campaign:{promotionType:"custom",promotionMonth:campaign.effectiveFrom.slice(0,7),campaignEvents:item.recurringCampaign?.events.map(event=>event.id)??[...new Set(sourceSchedules.filter(line=>line.priceType==="campaign").map(line=>campaignEventForDates(line.effectiveFrom,line.effectiveTo??"")).filter((event):event is CampaignEvent=>event!==null))],effectiveFrom:item.recurringCampaign?.startDate??sourceSchedules.filter(line=>line.priceType==="campaign").map(line=>line.effectiveFrom).sort()[0]??campaign.effectiveFrom,effectiveTo:item.recurringCampaign?.endDate??campaign.effectiveTo??""},
      prices:Object.fromEntries(MARKET_CODES.map(market=>{const normal=priceFor(market,"non_campaign");const campaign=item.recurringCampaign?.events.find(event=>event.prices[market])?.prices[market]??priceFor(market,"campaign");return [market,{nonCampaignOriginal:String(normal?.originalPrice??""),nonCampaignSelling:String(normal?.sellingPrice??""),campaignOriginal:String(campaign?.originalPrice??""),campaignSelling:String(campaign?.sellingPrice??""),normalLateSelling:String(readNormalMonthlyRule(item.calculatorSettings)?.prices[market]?.late.sellingPrice??"")}];})) as Record<MarketName,MarketPrices>,
      changeNote:stored ? `Changes from Version ${item.version}` : "Migrated from Fulfillment Sheet",
    });
    originalInventory.current=structuredClone(item.savedComponents??item.components);
    setComponents((item.savedComponents??item.components).map(line=>({...line,uiKey:crypto.randomUUID()})));
    setPriceAdjustmentReason(String(evidence?.adjustmentReason??""));
    setPlatforms((item.platforms?.length ? item.platforms : [{platform:"Shopee" as const,packageSku:item.packageSku}]).map(line=>({...line})));
    setCalculatorSettings(null);
    setPriceApplication(evidence?.priceApplication);
    setThreePeriodPrices(null);
    setFormErrors([]);
    setEditingDraft(stored&&item.status==="draft");
    setShowCreate(true);
  }

  function restoreEligible(item:PackageItem) {
    return item.status==="expired" && !item.pendingVersion && (item.sheetSyncStatus==="synced"||item.draftMovedToExpired===true);
  }

  function expireEligible(item:PackageItem) {
    return item.status==="draft" && !item.pendingVersion && item.sheetSyncStatus==="not_sent"
      && (!clientExpiry || !item.restoreDraft);
  }

  async function moveSelected(confirmedTargets?:PackageMoveTarget[]) {
    if (!canMoveSelected || saving || !selectedPackageIds.length || selectedPackageIds.length>packageRestoreBatchLimit) return;
    const targets = displayed.filter(item=>selectedPackageIds.includes(item.id)&&(canRestoreSelected?restoreEligible(item):expireEligible(item)))
      .map(item=>({packageId:item.id,expectedVersion:item.version}));
    if (targets.length!==selectedPackageIds.length || confirmedTargets&&(
      !clientExpiry || targets.length!==confirmedTargets.length ||
      targets.some(target=>!confirmedTargets.some(saved=>saved.packageId===target.packageId&&saved.expectedVersion===target.expectedVersion))
    )) {
      setExpiryNotice(null);
      setMessageType("error");setMessage("The selection changed. Refresh and select the packages again.");
      return;
    }
    const label = targets.length===1?"1 package":`${targets.length} packages`;
    if (clientExpiry) {
      if (!confirmedTargets) {
        setExpiryNotice(targets);
        return;
      }
      setExpiryNotice(null);
    } else if (!window.confirm(canRestoreSelected?`Restore ${label} to Draft?`:`Move ${label} to Expired? You can restore them to Draft later.`)) return;
    setSaving(true);setMessage("");
    try {
      const response=await fetch("/api/packages",{method:"PATCH",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({action:canRestoreSelected?"restore-batch":"expire-drafts",targets,
          ...(clientExpiry?{confirmed:true}:{})})});
      const data=await response.json().catch(()=>null);
      if (!response.ok) {
        const failed = displayed.find(item=>item.id===data?.failedPackageId);
        const reason = data?.error??"Could not move the selected packages. Refresh and try again.";
        setMessageType("error");setMessage(failed ? `${failed.name} · ${reason}` : reason);
        return;
      }
      resetListScope();
      setFilter(canRestoreSelected?"draft":"expired");setMessageType("success");setMessage(canRestoreSelected?`Restored ${label} to Draft.`:`Moved ${label} to Expired.`);
      await load(true);
    } catch {
      setMessageType("error");setMessage("Could not confirm the move. Refresh the list before trying again.");
    } finally {
      setSaving(false);
    }
  }

  function renderSelection(item:PackageItem) {
    if(!canGenerateFulfillment&&!canMoveSelected)return null;
    const checked=selectedPackageIds.includes(item.id);
    const otherStore=kitStore && item.storeId!==kitStore.id;
    const unavailable=canMoveSelected
      ? (canRestoreSelected?!restoreEligible(item):!expireEligible(item))
        ? canRestoreSelected?"This package is not ready to restore":clientExpiry&&item.restoreDraft
          ?"Contact your Shopee Hub Specialist to move this restored draft":"Only saved drafts can be moved"
        : !checked&&selectedPackageIds.length>=(canExpireSelected?packageRestoreBatchLimit:kitPackageLimit)
          ? `Select up to ${canExpireSelected?packageRestoreBatchLimit:kitPackageLimit} packages` : undefined
      : otherStore ? "Choose packages from one store per sheet"
      : !kitEligible(item) ? "Only published, synced packages can be exported"
        : !checked&&selectedPackageIds.length>=kitPackageLimit ? "A sheet can contain up to 100 packages" : undefined;
    return <label className="kit-package-selector" title={unavailable}>
      <input type="checkbox" checked={checked} disabled={kitBusy||saving||(!checked&&Boolean(unavailable))}
        onChange={event=>{
          const select=event.currentTarget.checked;
          setKitError("");
          setKitPreview(null);
          setSelectedPackageIds(current=>select?[...current,item.id]:current.filter(id=>id!==item.id));
        }}
        aria-label={`Select ${item.name} for ${canRestoreSelected?"restore":canExpireSelected?"move to Expired":"fulfillment sheet"}`}/>
    </label>;
  }

  function renderHistory(item:PackageItem) {
    if(openHistory!==item.id)return null;
    const result=historyResults[historyKey(item)];
    const inline=item.historyLoaded!==false&&Array.isArray(item.history);
    const lines=inline?item.history:result?.history;
    const created=lines?.find(line=>line.version===1);
    if(!inline&&source==="database"&&!sampleMode&&result?.status!=="ready")return <div className="version-history">{result?.status==="error"?<div role="alert">History could not be loaded. <button type="button" onClick={()=>void requestPackageHistory(item)}>Retry history</button></div>:<p role="status">Loading history…</p>}</div>;
    return <div className="version-history">{created&&<p className="history-author">Created by <strong>{created.createdBy||"Not recorded"}</strong> · Created at <time dateTime={created.createdAt||undefined}>{packageHistoryTime(created.createdAt)}</time></p>}{!lines?.length?<p>No recorded history is available.</p>:lines.map(line=><details className="history-entry" key={line.version}>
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
  function renderActions(item:PackageItem) {
    if(sampleMode)return <div className="package-card-foot"><button type="button" onClick={()=>toggleHistory(item)}>{openHistory===item.id?"Hide History":"View History"}</button></div>;
    const fromDatabase=source==="database";
    const canRestore=fromDatabase&&listState.canRestore===true;
    const history=<button onClick={()=>toggleHistory(item)} aria-label={`${openHistory===item.id?"Hide":"View"} history for ${item.name}`}>{openHistory===item.id?"Hide History":"View History"}</button>;
    if(item.restoreDraft)return <div className="package-card-foot">{history}
      {canRestore&&(item.restoreDatesEditable??item.sheetSyncStatus==="not_sent")&&<button onClick={()=>setRestoreDialog({item,action:"restore-dates"})} disabled={saving} aria-label={`Edit dates for ${item.name}`}>Edit Dates</button>}
      {canRestore&&<button onClick={()=>publishDraft(item)} disabled={saving||!item.restoreDraft.datesSet} aria-label={`Publish package ${item.name}`}>Publish Package</button>}
    </div>;
    return <div className="package-card-foot">{history}
      {canRestore&&item.status==="expired"&&<button onClick={()=>setRestoreDialog({item,action:"restore"})}
        disabled={saving||!restoreEligible(item)} aria-label={`Restore package ${item.name}`}>Restore Package</button>}
      {item.status==="draft"&&fromDatabase&&<button onClick={()=>publishDraft(item)} disabled={saving} aria-label={`Create package ${item.name}`}>Create Package</button>}
      {item.status!=="expired"&&item.pendingVersion&&fromDatabase&&<button onClick={()=>retrySheetSync(item)} disabled={saving} aria-label={`Retry Google Sheet sync for ${item.name} version ${item.pendingVersion}`}>Retry Sheet Sync</button>}
      {item.status!=="expired"&&!(item.pendingVersion&&fromDatabase)&&<button onClick={()=>startVersion(item)} disabled={saving} aria-label={`${item.status==="draft"?"Edit draft":fromDatabase?"Edit package":"Migrate and edit"} ${item.name}`}>{item.status==="draft"&&fromDatabase?"Edit Draft":fromDatabase?"Edit / Modify":"Migrate & Edit"}</button>}
      {fromDatabase&&item.status==="active"&&<button onClick={()=>endPackage(item)} disabled={saving||Boolean(item.pendingVersion)||item.sheetSyncStatus!=="synced"} className="package-end" aria-label={`End package ${item.name}`}>End Package</button>}
      {item.status!=="expired"&&canDelete&&fromDatabase&&<button onClick={()=>deletePackage(item)} disabled={saving} className="package-delete" aria-label={`Remove package ${item.name}`}>Remove Package</button>}
    </div>;
  }
  function selectedMarket(item:PackageItem){
    const markets=sellingMarkets(item);
    return countryFilter==="all"?markets[0]:countryFilter;
  }

  function renderStatus(item:PackageItem){
    return <div className="package-catalog-status">
      <div className="package-catalog-status-badges">
        <span className={`package-status ${item.status}`}>{item.status}</span>
        <PackageChangeBadge update={packageUpdates.entries.get(item.id)}/>
      </div>
      {(item.pendingVersion||item.sheetSyncStatus==="failed")&&<span className="package-catalog-sync">Needs sync</span>}
    </div>;
  }

  function toggleDetails(id:string) {
    setOpenDetails((openHistory??openDetails)===id?null:id);
    if(openHistory)setHistoryOpen(null);
  }

  function visibleMarkets(item:PackageItem) {
    return countryFilter==="all"?sellingMarkets(item):[countryFilter];
  }

  function renderListings(item:PackageItem){
    const platforms=item.platforms?.length?item.platforms:[{platform:"Shopee",packageSku:item.packageSku}];
    const lines=new Map<string,Set<string>>();
    for(const {platform,packageSku} of platforms){
      if(!packageSku)continue;
      const channels=lines.get(packageSku)??new Set<string>();
      channels.add(platform);
      lines.set(packageSku,channels);
    }
    if(!lines.size)return null;
    return <div className="package-catalog-listings" aria-label="Listing SKUs">
      {[...lines].map(([sku,channels])=><div key={sku}><span>{[...channels].join(" / ")}</span><b>{sku}</b></div>)}
    </div>;
  }

  function renderCatalogPrices(item:PackageItem, columnsVisible:boolean){
    const markets=visibleMarkets(item);
    const period=catalogPackagePeriod(item)?.key;
    const longTerm=!columnsVisible&&period==="long-term";
    const earlyBird=period==="early-bird";
    const datedCampaign=period==="monthly"||earlyBird;
    const sameEveryDay=catalogHasSameDailyPrice(item,sellingMarkets(item));
    const {starts,originals,sharedNormalDates,rows}=catalogPriceLayout(item,markets,sameEveryDay);
    const totals=Object.fromEntries(markets.map(market=>[market,catalogPrices(item,market)]));
    const dateOnly=columnsVisible&&rows.every(row=>markets.every(market=>row.amounts[market]?.every(amount=>
      totals[market].original.length<=1&&amount.periods.every(period=>totals[market][period].length===1&&totals[market][period][0]===amount.selling)
    )??true));
    const scopeLabel=(scope:MarketCode[])=>scope.length===markets.length?"":scope.join(" / ");
    return <section className="package-catalog-market-detail" aria-label={`${markets.map(market=>MARKET_CONFIG[market].name).join(" / ")} pricing`}>
      <div className={`package-pricing-summary${dateOnly?" date-only":""}${markets.length>2?" multiple-markets":markets.length===1?" single-market":""}`}
        style={{"--package-market-count":markets.length} as CSSProperties}>
        {markets.length>0&&<header className="package-pricing-summary-head">
          {markets.map(market=><div key={market} data-market={market}>
            <h4>{MARKET_CONFIG[market].name}</h4>
            {!columnsVisible&&originals[market]!==undefined&&<small>Original {marketMoney(originals[market],market)}</small>}
          </div>)}
        </header>}
        {[...starts].map(([start,scope])=><p className="package-catalog-secondary" key={start}>
          {scopeLabel(scope)&&<strong>{scopeLabel(scope)} · </strong>}{start}
        </p>)}
        {sharedNormalDates.length>0&&<p className="package-catalog-secondary"><strong>Normal dates</strong> · {sharedNormalDates.join(" · ")}</p>}
        {rows.map(row=>{
          const campaignDates=datedCampaign&&row.terms.get("Campaign");
          const calendar=campaignDates?catalogCampaignMonths(item,row,campaignDates,earlyBird):null;
          return <div className="package-catalog-price-band" key={row.key}>
            <div className="package-catalog-terms">
              {[...row.terms].map(([label,dates])=>{
                const campaignNames=longTerm&&(label==="Campaign"||label===allDayPriceLabel)
                  ?catalogRecurringCampaigns(item,markets,row.amounts).map(event=>sellingCampaignLabels[event]):[];
                const descriptor=label==="Campaign"
                  ?longTerm?campaignNames:calendar?.remainingDates??dates
                  :[...dates,...campaignNames];
                return <div key={label}><span>{label}</span>
                  {descriptor.length>0&&<small>{descriptor.join(" · ")}</small>}
                </div>;
              })}
              {dateOnly&&scopeLabel(markets.filter(market=>row.amounts[market]))&&
                <small>{scopeLabel(markets.filter(market=>row.amounts[market]))}</small>}
            </div>
            {!dateOnly&&markets.map(market=><div className="package-catalog-band-amount" data-market={market} key={market}>
              <small className="package-pricing-inline-market">{market}</small>
              {row.amounts[market]?.map((amount,index,amounts)=>{
                const needsPrice=!columnsVisible||amount.periods.some(period=>totals[market][period].length!==1||totals[market][period][0]!==amount.selling);
                const needsOriginal=(columnsVisible?totals[market].original.length>1:originals[market]===undefined)&&amount.original!==amount.selling;
                const showOnce=sameEveryDay||!columnsVisible&&row.terms.has(allDayPriceLabel);
                return <div key={`${amount.original}:${amount.selling}`}>
                  {needsPrice&&(!showOnce||amounts.findIndex(price=>price.selling===amount.selling)===index)&&
                    <strong>{marketMoney(amount.selling,market)}</strong>}
                  {needsOriginal&&<small>Original {marketMoney(amount.original,market)}</small>}
                </div>;
              })??<small>—</small>}
            </div>)}
            {!!calendar?.months.length&&<div className="package-catalog-campaign-months" aria-label="Campaign dates by month">
              {calendar.months.map(({month,label,events})=><section className="package-catalog-campaign-month" key={month}>
                <h5>{label}</h5>
                <dl>
                  {events.map(event=><div key={event.key}>
                    <dt>{event.label}{scopeLabel(event.markets)&&<small> · {scopeLabel(event.markets)}</small>}</dt>
                    <dd>{event.date}</dd>
                  </div>)}
                </dl>
              </section>)}
            </div>}
          </div>;
        })}
        {!rows.length&&<p className="package-catalog-secondary">{markets.length?"Price details unavailable":catalogDateRange(item.effectiveFrom,item.effectiveTo)}</p>}
      </div>
    </section>;
  }

  function renderInventory(item:PackageItem){
    return <section className="package-catalog-inventory" aria-label="Inventory SKUs">
      <h4>Inventory SKUs</h4>
      {item.components.length ? <ul>
        {item.components.map((line,index)=><li key={`${line.inventorySku}-${index}`}>
          <div><b>{line.inventorySku}</b>{line.name&&line.name!==line.inventorySku&&<span>{line.name}</span>}</div>
          <strong>×{line.quantity}</strong>
          {line.kind==="gift"&&<span className="package-inventory-gift">Gift</span>}
        </li>)}
      </ul>:<p className="package-catalog-secondary">No inventory SKUs recorded</p>}
    </section>;
  }

  function renderDetails(item:PackageItem){
    return <div className="package-catalog-detail">
      <div className="package-catalog-detail-columns">
        <div className="package-catalog-detail-inventory">
          {renderInventory(item)}
        </div>
        <section className="package-catalog-periods">
          <h4>Campaign Periods</h4>
          {renderCatalogPrices(item,true)}
        </section>
      </div>
      {!reviewSamples&&<>{renderActions(item)}{renderHistory(item)}</>}
    </div>;
  }

  function renderListPrices(item:PackageItem){
    const markets=visibleMarkets(item);
    if(!markets.length)return <span className="package-catalog-secondary">Prices unavailable</span>;
    const sameEveryDay=catalogHasSameDailyPrice(item,sellingMarkets(item));
    const columns=sameEveryDay?[
      packagePriceColumns[0],
      {key:"early" as const,label:sameDailyPriceLabel},
    ]:packagePriceColumns;
    return markets.map(market=>{
      const prices=catalogPrices(item,market);
      return <div className="package-catalog-list-prices" key={market} role="group" aria-label={`${MARKET_CONFIG[market].name} prices`}>
        <div className="package-catalog-price-market" aria-hidden="true">{market}</div>
        {columns.map(({key,label})=><dl key={key} className={`package-catalog-list-amount ${sameEveryDay&&key==="early"?"daily":key}`}>
          <dt>{label}</dt>
          <dd>{prices[key].length?prices[key].map(value=><span key={value}>{marketMoney(value,market)}</span>):"—"}</dd>
        </dl>)}
      </div>;
    });
  }

  function renderListRow(item:PackageItem, disambiguateName:boolean) {
    const itemOpened=(openHistory??openDetails)===item.id;
    return <Fragment key={item.id}>
      <tr data-package-id={item.id} className={highlightedIds.includes(item.id)?"package-reprice-highlight":""}>
        <th scope="row" className="package-sheet-name">
          <div className="package-catalog-identity">
            {renderSelection(item)}
            <div className="package-catalog-title">
              <div className="package-change-name">
                <button type="button" className="package-catalog-toggle"
                  onClick={()=>toggleDetails(item.id)} aria-expanded={itemOpened}
                  aria-label={`View details for ${item.name}${disambiguateName&&item.packageSku?` (${item.packageSku})`:""}`}>{item.name}</button>
              </div>
              {renderListings(item)}
              <span className="package-catalog-secondary">{durationLabel(item)}</span>
              {compactList&&renderStatus(item)}
            </div>
          </div>
        </th>
        <td className="package-catalog-list-price" colSpan={compactList?1:4}>{renderListPrices(item)}</td>
        {!compactList&&<td className="package-catalog-state-column">{renderStatus(item)}</td>}
      </tr>
      {itemOpened&&<tr className="package-sheet-detail"><td colSpan={catalogColumnCount}>{renderDetails(item)}</td></tr>}
    </Fragment>;
  }

  const canBulkUpload = imageUploadsEnabled && !sampleMode && canCreate && hasSelectedStore
    && loadedStoreId === storeId && source === "database" && bulkImageTargets.length > 0;
  const folderShortcuts = !sampleMode && hasSelectedStore && loadedStoreId === storeId ? uploadFolderShortcuts : [];
  const deviceDrafts = localDraftState?.key === packageDraftKey ? localDraftState : null;
  const canExportListings = canExportActiveListings && !sampleMode && hasPackageScope;
  const showTools = canExportListings || folderShortcuts.length > 0 || !staging || canBulkUpload;

  async function discardLocalDraft(draft:CreateDraft, label:string, trigger:HTMLButtonElement) {
    if (!packageDraftKey || discardingDraft || !deviceDrafts?.drafts.includes(draft)) return;
    const effect = draft.journal?.active ? " Pending upload and retry information for this draft will also be lost." : "";
    if (!window.confirm(`Discard the ${label} draft for ${storeName}? This removes only this draft from this browser.${effect}`)) return;
    const restoreFocus=document.activeElement===trigger;
    const focusTarget=deviceDrafts.drafts.length===1
      ? createPackagesButton.current : trigger.closest("details")?.querySelector("summary");
    setDiscardError(null);
    setDiscardingDraft(true);
    try {
      await discardCreateDraft(draft.key, draft.revision);
      if(restoreFocus&&(document.activeElement===trigger||document.activeElement===document.body))focusTarget?.focus();
      setLocalDraftState(current => current?.key === packageDraftKey
        ? {...current,drafts:current.drafts.filter(item => item.key !== draft.key || item.revision !== draft.revision)}
        : current);
      setMessage("Draft discarded from this browser.");
      setMessageType("success");
    } catch (error) {
      setDiscardError({key:packageDraftKey,message:error instanceof Error ? error.message : "This draft could not be discarded. Try again."});
      setLocalDraftRefresh(value => value + 1);
    } finally {
      setDiscardingDraft(false);
    }
  }

  function dismissWorkspaceDisclosure(event: KeyboardEvent<HTMLDetailsElement>) {
    if (event.key !== "Escape" || !event.currentTarget.open) return;
    event.preventDefault();
    event.currentTarget.open = false;
    event.currentTarget.querySelector("summary")?.focus();
  }

  if(canCreate&&hasSelectedStore&&!sampleMode&&(batchStore===storeId||activeCalculator?.storeId===storeId||selectedDraft))return <PackageBatchPreview calculatorBatch={activeCalculator??undefined} draftOwner={draftOwner} initialDraft={selectedDraft??undefined} staging={staging} key={JSON.stringify([draftOwner,storeId,activeCalculator?.id,selectedDraft?.revision])} storeId={storeId} storeName={storeName} defaultMarket={marketFromPlatform(storePlatform)} onExit={(notice)=>{if(calculatorBatch)onCalculatorExit?.();setBatchStore(null);setResumeDraft(null);if(notice){setBatchListView(true);setShowCreate(false);setMessage(notice);setMessageType("success");setFilter("all");setSearch("");}void load();}}/>;
  return <div className={`package-control package-workspace${standaloneCreate?" standalone-create":""}`}>
    <section className="package-workspace-frame" aria-label="Package workspace">
      <header className="package-workspace-header dashboard-brand-banner">
        <div className="package-workspace-title">
          <h2>Packages &amp; Pricing</h2>
          <p className="package-summary-scope">
            {sampleMode ? (reviewSamples ? `${storeName} · Read only` : "Sample data · Read only") : !hasPackageScope ? "Select a store" : `${allStoresSelected ? "Accessible stores" : storeName} · All selling countries`}
            {!sampleMode && source === "sheet-migration-preview" && " · Preview data"}
          </p>

        </div>
        <div className="package-workspace-actions">
          {!!deviceDrafts?.drafts.length && <details className="package-workspace-disclosure" name="package-workspace-actions" onKeyDown={dismissWorkspaceDisclosure}>
            <summary>Resume setup</summary>
            <div className="package-workspace-popover">
              <div className="package-device-drafts" role="group" aria-label="Setup drafts in this browser" aria-busy={discardingDraft}>
                <p>Saved in this browser</p>
                {deviceDrafts.drafts.map(draft => {
                  const label=draft.calculator ? "Calculator setup" : "Package setup";
                  return <div key={draft.key} className="package-device-draft-row">
                    <button type="button" aria-label={`Continue ${label}`} disabled={discardingDraft} onClick={() => setResumeDraft(draft)}>{label}</button>
                    <button type="button" className="package-discard-draft" aria-label={`Discard draft for ${label}`} disabled={discardingDraft}
                      onClick={event=>void discardLocalDraft(draft,label,event.currentTarget)}>Discard draft</button>
                  </div>;
                })}
                {discardError && discardError.key === packageDraftKey && <p role="alert">{discardError.message}</p>}
              </div>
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
          {!sampleMode && canCreate && hasSelectedStore && <button ref={createPackagesButton} className="package-workspace-create" type="button" onClick={() => setBatchStore(storeId)}><span aria-hidden="true">+</span> Create Packages</button>}
        </div>
      </header>
    </section>

    <section className="metric-grid package-metrics" aria-label="Package summary">
      <article className="metric"><span>Total Packages</span><strong>{listReady?scopedItems.length:"—"}</strong><em>{sampleMode?"Sample packages":!hasPackageScope?"No Store Selected":allStoresSelected?"All Stores":storeName}</em></article>
      <article className="metric"><span>Active Now</span><strong>{listReady?active:"—"}</strong><em>Currently Selling</em></article>
      <article className="metric"><span>Scheduled</span><strong>{listReady?scheduled:"—"}</strong><em>Future promotions</em></article>
      <article className="metric warn"><span>Needs Review</span><strong>{listReady?needsReviewCount:"—"}</strong><em>Draft + Review</em></article>
    </section>

    <div className="package-controls">
      <div className="package-search-row">
        <input className="package-catalog-search" type="search" aria-label="Search package or platform SKU" value={search}
          onChange={event=>{resetListScope();setSearch(event.target.value);}} placeholder="Search package or SKU"/>
      </div>
      <div className="package-filter-row">
        <div role="group" aria-label="Package status">
          {["All","Active","Scheduled","Draft","Review","Expired"].map(label=>{
            const value=label.toLowerCase();
            return <button type="button" key={value} className={filter===value?"active":""} aria-pressed={filter===value}
              onClick={()=>{resetListScope();setFilter(value);}}>{label}</button>;
          })}
        </div>
        <div role="group" aria-label="Package duration">
          {[["all","All Types"],["long-term","Long Term"],["monthly","Monthly"]].map(([value,label])=>
            <button type="button" key={value} className={durationFilter===value?"active":""} aria-pressed={durationFilter===value}
              onClick={()=>{resetListScope();setDurationFilter(value);}}>{label}</button>)}
        </div>
        <div className="package-country-view-row">
          <div className="package-country-filter" role="group" aria-label="Package country">
            <button type="button" className={countryFilter==="all"?"active":""} aria-pressed={countryFilter==="all"}
              onClick={()=>{resetListScope();setCountryFilter("all");}}>All Countries</button>
            {MARKET_CODES.map(country=><button type="button" key={country} className={countryFilter===country?"active":""}
              aria-pressed={countryFilter===country} onClick={()=>{resetListScope();setCountryFilter(country);}}>{MARKET_CONFIG[country].name}</button>)}
          </div>
          <div className="package-view-controls" role="group" aria-label="Package view">
            {(["grid","list"] as const).map(value=><button type="button" key={value} aria-pressed={view===value}
              className={view===value?"active":""} onClick={()=>setView(value)}>{value==="grid"?"Grid View":"List View"}</button>)}
          </div>
        </div>
      </div>
    </div>

    {deviceDrafts?.failed&&<p role="status">Setup drafts in this browser could not be loaded.</p>}
    {!deviceDrafts?.drafts.length&&discardError&&discardError.key===packageDraftKey&&
      <p className="package-message error" role="alert">{discardError.message}</p>}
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
    {sampleMode&&!reviewSamples&&canShowSamples&&!standaloneCreate&&<div className="package-sample-toolbar"><span role="status">{sampleMode?"Sample data · Read only":""}</span><button type="button" disabled={saving||showCreate} aria-pressed={sampleMode} onClick={()=>{resetListScope();setFilter("all");setDurationFilter("all");setCountryFilter("all");setSearch("");setSampleMode(value=>!value);}}>{sampleMode?"Back to real data":"View sample data"}</button></div>}

    {listReady&&(filter!=="all"||durationFilter!=="all"||countryFilter!=="all"||search.trim())&&
      <div className="package-workspace-list-state">
        <p className="package-result-count" role="status">{visible.length} matching package{visible.length===1?"":"s"} · {countryFilter==="all"?"All countries":MARKET_CONFIG[countryFilter].name}{countryFilter!=="all"?" · Package actions apply to all selling markets":""}</p>
      </div>}
    {showSelectionToolbar&&
      <div ref={selectionToolbar} className="package-workspace-fulfillment package-selection-toolbar" role="group" aria-label="Package selection and actions">
        <div className="package-catalog-select-all">
          <label>
            <input type="checkbox" checked={allShownSelected}
              ref={element=>{if(element)element.indeterminate=someShownSelected&&!allShownSelected;}}
              disabled={kitBusy||saving||Boolean(selectAllIssue)} aria-describedby="package-select-all-scope"
              onChange={()=>{
                setKitError("");
                setKitPreview(null);
                setSelectedPackageIds(allShownSelected ? selectedPackageIds.filter(id=>!shownSelectionIds.includes(id)) : mergedSelectionIds);
              }}/>
            Select All
          </label>
          <span id="package-select-all-scope">{selectAllIssue||`${shownSelectionIds.length} eligible shown${!canMoveSelected&&allStoresSelected&&kitStore?` · ${kitStore.name}`:""}`}</span>
        </div>
        {selectedPackageIds.length>0&&<strong className="package-selection-count" role="status">{selectedPackageIds.length} selected</strong>}
        {selectedPackageIds.length>0&&(canMoveSelected||showFulfillmentAction)&&<div className="package-selection-actions">
          {showFulfillmentAction&&<button type="button" onClick={previewKitExport} disabled={kitBusy||saving}>Generate Fulfillment Sheet</button>}
          {canMoveSelected&&<button type="button" onClick={()=>void moveSelected()} disabled={kitBusy||saving||selectedPackageIds.length>packageRestoreBatchLimit}>
            {saving?"Moving…":canRestoreSelected?"Restore to Draft":"Move to Expired"}
          </button>}
          {canMoveSelected&&selectedPackageIds.length>packageRestoreBatchLimit&&<small>Move up to {packageRestoreBatchLimit} packages at a time.</small>}
        </div>}
      </div>}
    {!sampleMode&&message&&<div className={`package-message ${messageType}`} role={messageType==="error"?"alert":"status"} aria-live={messageType==="error"?"assertive":"polite"}>{message}{messageType==="warning"&&!staging&&<a href={HISTORY_SHEET_URL} target="_blank" rel="noopener noreferrer">Open History Sheet</a>}</div>}
    {kitError&&!kitPreview&&<div className="package-message error" role="alert">{kitError}</div>}

    {listLoading&&<div className="package-empty" role="status" aria-live="polite" aria-busy="true"><strong>Loading packages…</strong></div>}
    {listFailed&&<div className="package-message error" role="alert">{listState.error} <button type="button" onClick={()=>void load()}>Retry</button></div>}
    {listReady&&visible.length>0&&(view==="grid"?
      <div className="package-list package-catalog-grid">
        {displayed.map(item=>{
          const period=catalogPackagePeriod(item);
          return <article key={item.id} className={`package-card package-catalog-card${highlightedIds.includes(item.id)?" package-reprice-highlight":""}`} data-package-id={item.id}>
          <div className="package-catalog-card-top">
            <PackageCatalogThumb name={item.name} packageId={!sampleMode&&source==="database"&&imageUploadsEnabled?item.id:undefined} version={item.version} market={selectedMarket(item)} canOpenFolder={listState.canOpenUploadFolder===true}/>
            <div className="package-catalog-card-identification">
              <h3>{item.name}</h3>
              <div className="package-catalog-card-meta package-catalog-secondary">
                {(allStoresSelected||reviewSamples&&item.storeName!==storeName)&&<span>{item.storeName??item.storeId}</span>}
                <span className="package-catalog-card-version">
                  <span>v{item.version}</span>
                  {period&&<span className={`package-period-badge ${period.key}`}>{period.label}</span>}
                </span>
              </div>
            </div>
            <div className="package-catalog-card-labels">
              {renderStatus(item)}
              {renderSelection(item)}
            </div>
          </div>
          {renderListings(item)}
          {renderCatalogPrices(item,false)}
          {!reviewSamples&&<>{renderInventory(item)}{renderActions(item)}{renderHistory(item)}</>}
        </article>})}
      </div>
      :<div className="package-catalog-table-frame" ref={setCatalogFrame}>
        <table className={`package-sheet package-catalog-table${compactList?" compact-prices":""}`}>
          <caption>{visible.length} package{visible.length===1?"":"s"}{visible.length>displayed.length&&` · Showing ${displayed.length}`}</caption>
          <colgroup>
            <col/>
            {compactList?<col className="package-catalog-compact-price-width"/>:<>
              {packagePriceColumns.map(({key})=><col key={key} className={`package-catalog-price-width ${key}`}/>)}
              <col className="package-catalog-state-width"/>
            </>}
          </colgroup>
          <thead><tr>
            <th scope="col" className="package-sheet-name">Package</th>
            {!compactList&&packagePriceColumns.map(({key,label})=><th scope="col" className="package-catalog-price-column" key={key}>{label}</th>)}
            {compactList&&<th scope="col">Prices</th>}
            {!compactList&&<th scope="col" className="package-catalog-state-column">Status</th>}
          </tr></thead>
          {[...packageGroups].map(([groupKey,group])=><tbody key={groupKey}>
            {allStoresSelected&&<tr className="package-catalog-store-heading">
              <th scope="rowgroup" colSpan={catalogColumnCount}>{group[0].storeName??groupKey}</th>
            </tr>}
            {group.map(item=>renderListRow(item,group.some(other=>other.id!==item.id&&other.name.trim().toLowerCase()===item.name.trim().toLowerCase())))}
          </tbody>)}
        </table>
      </div>
    )}

    {listReady&&visible.length>displayCount&&<button type="button" className="package-load-more" onClick={()=>setDisplayCount(count=>count+30)}>Show more packages ({visible.length-displayCount} remaining)</button>}
    {listReady&&!visible.length&&<div className="package-empty"><strong>{!hasPackageScope?"Select a Store":allStoresSelected?"No Packages In Accessible Stores":"No Packages In This View"}</strong><span>{!hasPackageScope?"Package information will appear after you choose a store.":allStoresSelected?"Only packages from stores you have permission to access appear here.":"Choose another filter or create the first package."}</span></div>}

    {kitPreview&&<div className="package-modal" role="dialog" aria-modal="true" aria-labelledby="kit-export-title"><div className="package-form kit-export-dialog"><div className="package-form-head"><div><p className="kicker">ANCHANTO KIT PRODUCTS</p><h3 id="kit-export-title">Generate Fulfillment Sheet</h3><span>{kitStore?.name}</span></div><button type="button" onClick={()=>{setKitPreview(null);setKitError("");}} aria-label="Close" disabled={kitBusy}>×</button></div><p>{kitPreview.packageCount} selected package{kitPreview.packageCount===1?"":"s"} will generate <strong>{kitPreview.rowCount} {kitPreview.rowCount === 1 ? "row" : "rows"}</strong> in the Kit Products sheet. Price is 1 for every row.</p><p>Downloading marks the selected package versions as processed. The file is ready for you to upload to Anchanto.</p>{kitError&&<div className="package-message error" role="alert">{kitError}</div>}<div className="form-actions"><button type="button" className="secondary" onClick={()=>{setKitPreview(null);setKitError("");}} disabled={kitBusy}>Cancel</button><button type="button" onClick={downloadKitExport} disabled={kitBusy}>{kitBusy?"Generating…":"Download .xls"}</button></div></div></div>}

    {restoreDialog&&<PackageRestoreDialog item={restoreDialog.item} action={restoreDialog.action} busy={saving}
      onClose={()=>setRestoreDialog(null)} onSave={saveRestoredPackage}/>}
    {expiryNotice&&clientExpiry&&<DraftExpiryNotice count={expiryNotice.length}
      onCancel={()=>setExpiryNotice(null)} onConfirm={()=>void moveSelected(expiryNotice)}/>}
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
          savedVersion={editingPackageId && editingVersion && !editingDraft
            ? imageRetry ?? {packageId:editingPackageId,version:editingVersion} : undefined}
          onChange={(kind, file) => setPackageImages(current => ({ ...current, [kind]: file }))}
          onValidationChange={(kind, state) => {
            setImageValidation(current => ({ ...current, [kind]: state }));
            setImageUploadError("");
          }}
          mizino={imageProjectRequired} project={imageProject}
          onProjectChange={setImageProject} disabled={saving || Boolean(imageRetry)} />
        {editingPackageId && !editingDraft && <p><small>Saved images carry forward. Select a new image to replace it when you save.</small></p>}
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

      <section className="form-section pricing-section">
        <div className="package-selling-schedule">
          <div className="selling-toolbar">
            <h4>Selling Schedule</h4>
            <SellingScheduleTypeButtons value={form.longTerm?"long":form.nonCampaign.promotionType==="monthly"?"months":"custom"}
              monthlyDisabled={Boolean(normalStart&&(form.nonCampaign.promotionType!=="monthly"||form.longTerm))}
              onChange={setSellingScheduleType}/>
            {!form.longTerm&&form.nonCampaign.promotionType==="monthly"?
              <SellingScheduleMonthPicker selectedMonths={nonCampaignMonths} today={marketDate(marketFromPlatform(editingStore?.platform??storePlatform))}
                minMonth={normalStart?.slice(0,7)} lockedMonths={nonCampaignMonths.filter(lockedSellingMonth)} onToggle={toggleSellingMonth}/>
              :<div className="selling-toolbar-fields normal-schedule-dates">
                <label className="selling-toolbar-date"><span>Starts</span><input aria-label="Start Date" type="date" disabled={Boolean(normalStart)}
                  value={form.nonCampaign.effectiveFrom} onChange={event=>{
                    const start=event.currentTarget.value;
                    setForm(current=>({...current,nonCampaign:{...current.nonCampaign,effectiveFrom:start},
                      campaign:current.campaignLongTerm&&!campaignStart&&current.campaign.effectiveFrom===current.nonCampaign.effectiveFrom?
                        {...current.campaign,effectiveFrom:start}:current.campaign}));
                  }}/></label>
                {form.longTerm?<><span className="selling-until-ended">Until ended</span>{editingPackageId&&<button type="button" onClick={setNormalEndDate}>Set End Date</button>}</>
                 :<label className="selling-toolbar-date"><span>Ends</span><input aria-label="End Date" type="date" value={form.nonCampaign.effectiveTo}
                   min={form.nonCampaign.effectiveFrom} onChange={event=>setForm({...form,nonCampaign:{...form.nonCampaign,effectiveTo:event.target.value}})}/></label>}
              </div>}
            <SellingSchedulePriceButtons samePrice={form.samePricing} disabled={lockedOriginal&&originalRecurringCampaign.current} onChange={setSellingPriceMode}/>
          </div>
          {lockedOriginal&&originalRecurringCampaign.current&&
            <small className="selling-pricing-rule">This package has a saved recurring Campaign schedule.</small>}
          {!form.samePricing&&<>
            {(form.longTerm||form.campaignLongTerm)&&<div className="selling-recurring-control">
              {form.campaignLongTerm?
                <><strong>Monthly Campaigns</strong>
                  {!campaignStart&&!(lockedOriginal&&originalRecurringCampaign.current)&&
                    <button type="button" onClick={useFixedCampaignDates}>Use fixed Campaign dates</button>}</>:
                <button type="button" onClick={activateRecurringCampaign}>Repeat Campaigns Monthly</button>}
            </div>}
            {form.campaignLongTerm?recurringCampaignEditor():finiteCampaignEditor()}
          </>}
        </div>
        {renderPriceEditor()}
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

      {(calculatorSettings||editingPackageId&&(!changingOriginalPrice||calculatorSellingPriceEdited()))&&<label className="change-note">Price Change Reason<input value={priceAdjustmentReason} onChange={e=>setPriceAdjustmentReason(e.target.value)} placeholder="Required when changing a Calculator price"/></label>}
      {!changingOriginalPrice&&<label className="change-note">Change Note<input value={form.changeNote} onChange={event=>setForm({...form,changeNote:event.target.value})} placeholder="What changed and why?"/></label>}
      <div className={editingPackageId&&!editingDraft?"package-edit-footer":undefined}>
        {imageRejected && <p className="package-image-error">Replace or clear the rejected image to save.</p>}
        <div className="form-actions"><button className="secondary" onClick={closeCreate} disabled={saving}>Cancel</button>{!imageRetry&&(!editingPackageId||editingDraft)&&<button className="secondary" onClick={()=>save("draft")} disabled={saving||imageSelectionBlocked}>{saving?"Saving…":prefillQueue.length?`Save Draft & Next (${prefillQueue.length} More)`:"Save Draft"}</button>}{imageUploadsEnabled&&editingPackageId&&!editingDraft&&<span className="package-queued-images" role="status">
          {Object.values(imageValidation).includes("checking")?"Checking images…":`${queuedImageCount} ${queuedImageCount===1?"image":"images"} to upload`}
        </span>}<button onClick={()=>save("publish")} disabled={saving||imageSelectionBlocked}>{saving?"Saving…":imageRetry?imageRetryLabel:editingPackageId&&!editingDraft?"Save Changes":prefillQueue.length?`Create & Continue (${prefillQueue.length} More)`:"Create Package"}</button></div>
      </div>
    </div></div>}
  </div>;
}
