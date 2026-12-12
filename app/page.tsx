"use client";
import {CalculatorCountryAvailability} from "./calculator-country-availability";
import {PortalSignOut} from "./portal-sign-out";
import {SidebarNavigation} from "./sidebar-navigation";

import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import type { FakeSellerCase } from "./fake-seller-report";
import {calculatorEntries,readBatchSession,writeBatchSession,type CalculatorBatch} from "./calculator-batch-entry";
import type { PackagePrefill } from "./calculator-types";
import { storeSnapshots } from "./store-snapshots";
import { buildAdvertisingFunds, buildTopUpAction, formatRinggit } from "./advertising-model.js";
import { aggregateSelectedAdRows, selectAdRows, selectedAdDateFor } from "./ad-performance.js";
import { hasCurrentTopUpInputs, malaysiaDate } from "./ad-balance-validation.js";
import type { ProjectProductProfile } from "./product-catalog";
import { LiveSalesMonitor } from "./live-sales-monitor";
import { useSalesCastAccess } from "./sales-cast-access";
import { PORTAL_MODULES, type PortalModuleId } from "./module-permissions";
import { DashboardLoading } from "./dashboard-loading";
import { projectDriveFolders } from "./project-drive-folders";
import { DashboardModuleBoundary, ModuleLoading } from "./dashboard-module-boundary";
import { FeatureAnnouncementDialog } from "./feature-announcement-dialog";
import { PackageUpdates } from "./package-updates";
import { canUsePackageUpdates, type PackageUpdate } from "./package-updates-model";
const PackageControl=lazy(()=>import("./package-control").then(module=>({default:module.PackageControl})));
const PriceCalculator=lazy(()=>import("./price-calculator").then(module=>({default:module.PriceCalculator})));
const DesignChecker=lazy(()=>import("./design-checker").then(module=>({default:module.DesignChecker})));
const FakeSellerReport=lazy(()=>import("./fake-seller-report").then(module=>({default:module.FakeSellerReport})));
const PermissionSettings=lazy(()=>import("./permission-settings").then(module=>({default:module.PermissionSettings})));
const LiveCalendar=lazy(()=>import("./live-calendar").then(module=>({default:module.LiveCalendar})));
const AccountPanel=lazy(()=>import("./account-panel").then(module=>({default:module.AccountPanel})));
const StoreHealth=lazy(()=>import("./store-health").then(module=>({default:module.StoreHealth})));
const OverviewStoreSales=lazy(()=>import("./overview-store-sales").then(module=>({default:module.OverviewStoreSales})));
const OverviewStoreHealth=lazy(()=>import("./overview-store-health").then(module=>({default:module.OverviewStoreHealth})));
const OverviewSales=lazy(()=>import("./overview-sales").then(module=>({default:module.OverviewSales})));
const LateShipmentOrders=lazy(()=>import("./late-shipment-orders").then(module=>({default:module.LateShipmentOrders})));
const PaymentGateway=lazy(()=>import("./payment-gateway").then(module=>({default:module.PaymentGateway})));
const VoucherPerformancePreview=lazy(()=>import("./voucher-performance-preview").then(module=>({default:module.VoucherPerformancePreview})));
const VOUCHER_PREVIEW_SECTION = "voucher_performance";
const SNAPSHOT_SECTIONS=new Set(["overview","advertising","actions","calculator","health","protection"]);

import {StoreProjectSelector} from "./store-project-selector";

type Store = { id: string; name: string; sourceName?: string; platform: string; contacts: { project: string; href: string; driveLink?: string }[]; storeGroupLink?: string | null; driveLink?: string | null };
type ManagementAction = { actionDate: string; category: string; title: string; detail: string };
type CoFundVoucher = { id:number; campaignName:string; campaignDate:string|null; campaignStartAt:string|null; campaignEndAt:string|null; voucherName:string; discountAmount:number; currency:string; quantity:number };
type DashboardResponse = { environment?:"staging"|"production"|"local"; stores: Store[]; selectedStoreId: string | null; snapshot: { payload: any; importedAt: string } | null; adBalance: { balance:number; balanceDate:string; sourceUpdatedAt:string|null; syncStatus:string; topUpOwner?:string | null } | null; adPerformance?:DailyAd[]; adPerformanceUpdatedAt?:string|null; adTopUpOverview?:AdTopUpOverview|null; actions?: ManagementAction[]; productProfile?:ProjectProductProfile|null; coFundVouchers?:CoFundVoucher[]; platformVoucher?:import("./platform-voucher").PlatformVoucherPreset|null; access?:{ role:string; enabledModules:PortalModuleId[]; clientEnabledModules:PortalModuleId[]; canManagePermissions:boolean } };
type ClientAction = { title: string; client: string; due: string; type: string; action: string; href?: string; message?: string; generated?: boolean };
type DailyAd = { date:string; store:string; storeIds?:string[]; spend:number; sales:number; roas:number; views:number; clicks:number; ctr:number; conversion:number; sold:number; acos:number };
type AdTopUpOverview = { totalStoreCount:number; assessedStoreCount:number; needsTopUp:{storeId:string;storeName:string;recommendedTopUp:number|null;actionLabel:string;ownerGroup:"shopee_hub"|"client";balance:number;runwayDays:number|null;reasons:string[];balanceDate:string;performanceDate:string}[]; needsAttention:{storeId:string;storeName:string;balance:number;balanceDate:string;performanceDate:string|null;ownerGroup:"shopee_hub"|"client"}[] };

const overviewFallback = [
  ["Valid Order Sales", "RM 18,711.82", "+21.4%"], ["Valid Orders", "654", "+20.7%"],
  ["Customers", "527", "+14.2%"], ["Sales per Customer", "RM 35.51", "+6.3%"],
];
const unavailableAdvertising = { balance:null, averageDailySpend30d:null, syncStatus:"delayed", spend:"—", sales:"—", roas:"—", views:"—", clicks:"—", conversion:"—", sold:"—", cpc:"—", costPerConversion:"—", acos:"—", ctr:"—", conversionRate:"—" };
const emptyAdMetrics = { spend:"—", sales:"—", roas:"—", views:"—", clicks:"—", conversion:"—", sold:"—", cpc:"—", costPerConversion:"—", acos:"—", ctr:"—", conversionRate:"—" };
const ordersFallback = [
  { id:"260717K3M8Q1", buyer:"mi***88", product:"Pizza Box 20 × 12 × 7cm", time:"09:18", value:"RM 86.40", expire:"16:30", left:"2h 14m", status:"Urgent" },
  { id:"260717F9A2J7", buyer:"jo***tan", product:"Corrugated Tray 60 × 35 × 10cm", time:"08:42", value:"RM 124.00", expire:"14:00", left:"Expired", status:"Expired" },
  { id:"260717P5X4B2", buyer:"nur***ah", product:"Pizza Box A4", time:"10:06", value:"RM 45.60", expire:"18:00", left:"3h 44m", status:"Urgent" },
];
const actionFallback = [
  { title:"待提供配套图片", client:"J Packaging", due:"Today", type:"Content", action:"Upload" },
  { title:"新配套价格更新 - Fulfilment Sheet", client:"J Packaging", due:"18 Jul", type:"Pricing", action:"Open Sheet", href:"https://docs.google.com/spreadsheets/d/1mpB7KVCGzP_9IXYVbhJZsLsndM4ladU3cJre5cfALAA/edit?usp=drive_link" },
  { title:"Join CoFund", client:"J Packaging", due:"Today", type:"Campaign", action:"Review" },
  { title:"待批准广告预算 RM 800", client:"J Packaging", due:"19 Jul", type:"Urgent", action:"Approve" },
];
function driveActionsForStore(store: Store | null | undefined,allowStaticFallback=true): ClientAction[] {
  if (!store) return [];
  const direct = store.contacts.filter(contact=>contact.driveLink).map(contact=>({
    title:`${contact.project} Drive`,client:store.name,due:"Available now",type:"Drive",action:"Open Drive",href:contact.driveLink,
  }));
  if (direct.length) return direct;
  if (store.driveLink) return [{title:"Store Drive",client:store.name,due:"Available now",type:"Drive",action:"Open Drive",href:store.driveLink}];
  if(!allowStaticFallback)return [];
  const folders = projectDriveFolders[store.sourceName ?? store.name];
  if (!folders) return [];
  return [
    {
      title:"Image Resources Folder",
      client:store.name,
      due:"Available now",
      type:"Drive",
      action:"Open Drive",
      href:folders.imageResources,
    },
    {
      title:"Product Details Folder",
      client:store.name,
      due:"Available now",
      type:"Drive",
      action:"Open Drive",
      href:folders.productDetails,
    },
  ];
}

function money(value: string) { return value; }
function formatMoney(value: number) {
  return `RM ${value.toLocaleString("en-MY", { minimumFractionDigits:2, maximumFractionDigits:2 })}`;
}

function formatAdDate(date:string) {
  return date ? new Date(`${date}T00:00:00Z`).toLocaleDateString("en-MY",{day:"numeric",month:"short",year:"numeric",timeZone:"UTC"}) : "No data";
}

function formatAdDateSpan(dates:(string|null)[]) {
  const sorted=[...new Set(dates.filter((date):date is string=>Boolean(date)))].sort();
  if (!sorted.length) return "Unavailable";
  if (sorted.length===1) return formatAdDate(sorted[0]);
  return `${formatAdDate(sorted[0])} – ${formatAdDate(sorted[sorted.length-1])}`;
}

function formatAdSyncTime(value:string|null|undefined) {
  if (!value || !Number.isFinite(Date.parse(value))) return "unavailable";
  return `${new Date(value).toLocaleString("en-MY",{day:"numeric",month:"short",year:"numeric",hour:"numeric",minute:"2-digit",hour12:true,timeZone:"Asia/Kuala_Lumpur"})} MYT`;
}

function managementActionToClientAction(action: ManagementAction, client: string): ClientAction {
  return {
    title: action.title,
    client,
    due: action.actionDate,
    type: action.category,
    action: "Review",
    message: action.detail,
  };
}

function startLoadTiming(requestKind:"bootstrap"|"module",section:string,storeId:string){
  if(new URLSearchParams(window.location.search).get("debugLoad")!=="1")return ()=>{};
  const startMs=performance.now();
  return (success:boolean,cancelled:boolean)=>{
    const endMs=performance.now();
    console.info(JSON.stringify({event:"dashboard.load",requestKind,section,storeId,startMs,endMs,durationMs:endMs-startMs,success:success&&!cancelled,cancelled}));
  };
}

export default function Home() {
  const [requestedSection, setRequestedSection] = useState("overview");
  const [stagingPreview,setStagingPreview] = useState(false);
  const [sidebarCollapsed,setSidebarCollapsed] = useState(false);
  const [shellData, setShellData] = useState<(DashboardResponse & { user: { email:string } }) | null>(null);
  const [dataRevision,setDataRevision]=useState(0);
  const revisionCounter=useRef(0);
  const forceModuleRefresh=useRef<{revision:number;scope?:string}|null>(null);
  const [moduleRetry,setModuleRetry]=useState(0);
  const [moduleResult,setModuleResult]=useState<{key:string;data?:DashboardResponse;error?:string}|null>(null);
  const bootstrapController=useRef<AbortController|null>(null);
  const moduleSequence=useRef(0);
  const [loadError, setLoadError] = useState("");
  const loadSequence = useRef(0);
  const castEnvironment = shellData?.environment === "staging" || shellData?.environment === "production";
  const canWatchCast = useSalesCastAccess(
    castEnvironment ? shellData?.user.email : undefined,
    shellData?.access?.role === "superadmin",
    requestedSection === "live_sales_monitor",
  );
  const allowedSections = shellData?.access?.enabledModules ?? [];
  const canViewVoucherPreview = shellData?.environment === "staging" && Boolean(shellData.access);
  const canViewRequestedSection = requestedSection === VOUCHER_PREVIEW_SECTION ? canViewVoucherPreview
    : requestedSection === "live_sales_monitor" ? castEnvironment
    : requestedSection === "account" ? shellData?.access?.role === "superadmin"
    : requestedSection === "permissions" ? shellData?.access?.canManagePermissions
    : allowedSections.includes(requestedSection as PortalModuleId);
  const section = canViewRequestedSection
    ? requestedSection : allowedSections[0] ?? (shellData?.access?.canManagePermissions ? "permissions" : "");
  const [storeId, setStoreId] = useState("");
  const [storeSelectionMade,setStoreSelectionMade] = useState(false);
  const [loading, setLoading] = useState(false);
  const [adPeriodMode, setAdPeriodMode] = useState<"mtd"|"month"|"date"|"range">("mtd");
  const [adDate, setAdDate] = useState("");
  const [adMonth, setAdMonth] = useState("");
  const [supportsMonthInput, setSupportsMonthInput] = useState(false);

  useEffect(() => {
    const input = document.createElement("input");
    input.type = "month";
    setSupportsMonthInput(input.type === "month");
  }, []);
  const [adRangeStart, setAdRangeStart] = useState("");
  const [adRangeEnd, setAdRangeEnd] = useState("");
  const [highlightedPackageIds,setHighlightedPackageIds]=useState<string[]>([]);
  const [packageActivityId, setPackageActivityId] = useState<string>();
  const returnToOverviewStore = useRef<string | null>(null);
  useEffect(()=>{setHighlightedPackageIds([]);},[storeId]);
  function finishPriceUpdate(ids:string[]){setHighlightedPackageIds(ids);setStandalonePackageCreate(false);setPackagePrefills([]);setSection("packages");window.scrollTo({top:0});}
  const [packagePrefills, setPackagePrefills] = useState<PackagePrefill[]>([]);
  const [calculatorBatch,setCalculatorBatch]=useState<CalculatorBatch|null>(null);
  const [packageDraftKey, setPackageDraftKey] = useState("");
  const [standalonePackageCreate, setStandalonePackageCreate] = useState(false);

  useEffect(()=>{
    if (standalonePackageCreate && requestedSection === "packages") window.scrollTo({top:0});
  },[standalonePackageCreate,requestedSection]);

  const moduleKey=`${section}:${storeId}:${dataRevision}:${moduleRetry}`;
  const salesOverview=section==="overview";
  const canTrackPackageUpdates = canUsePackageUpdates(shellData?.access?.role);
  const needsModuleData=SNAPSHOT_SECTIONS.has(section)&&!salesOverview&&section!=="health";
  const currentModule=moduleResult?.key===moduleKey?moduleResult:null;
  const moduleReady=!needsModuleData||Boolean(currentModule?.data);
  const data=shellData?(currentModule?.data?{...shellData,...currentModule.data}:shellData):null;

  async function load(id?: string,refresh=false) {
    bootstrapController.current?.abort();
    const controller=new AbortController();
    bootstrapController.current=controller;
    const sequence = ++loadSequence.current;
    const finishTiming=startLoadTiming("bootstrap","bootstrap",id??"default");
    let success=false;
    setLoading(true);
    setLoadError("");
    try {
      let response = await fetch(`/api/dashboard?section=bootstrap${id ? `&storeId=${encodeURIComponent(id)}` : ""}`, { cache:"no-store",signal:controller.signal });
      if (sequence !== loadSequence.current) return;
      if(response.status===403&&id&&id!=='all'){
        setModuleResult(null);setShellData(null);setStoreSelectionMade(false);
        response=await fetch('/api/dashboard?section=bootstrap',{cache:'no-store',signal:controller.signal});
        if(sequence!==loadSequence.current)return;
      }
      if (response.status === 401) { window.location.replace("/login"); return; }
      if (!response.ok) throw new Error(response.status === 403 ? "Your account does not have access to this dashboard or store." : "Unable to load your dashboard. Please try again.");
      const next = await response.json();
      if (sequence !== loadSequence.current) return;
      if (!next.access || !Array.isArray(next.access.enabledModules) || !next.user?.email || !Array.isArray(next.stores)) throw new Error("Unable to verify your dashboard access. Please try again.");
      if(window.location.hostname==="shopee-hub-v2-260731-git-cod-e05b8d-shopeehubctg-5199s-projects.vercel.app"&&next.environment!=="staging")throw new Error("Unable to verify the Staging environment. Please try again.");
      const nextRevision=++revisionCounter.current;
      forceModuleRefresh.current=refresh?{revision:nextRevision}:null;
      setShellData(next); setStoreId(next.selectedStoreId ?? next.stores?.[0]?.id ?? "");setDataRevision(nextRevision);
      success=true;
    } catch (error) {
      if (sequence !== loadSequence.current||controller.signal.aborted) return;
      setShellData(null);
      setLoadError(error instanceof Error ? error.message : "Unable to load your dashboard. Please try again.");
    } finally {
      finishTiming(success,controller.signal.aborted||sequence!==loadSequence.current);
      if (sequence === loadSequence.current) setLoading(false);
    }
  }
  useEffect(() => {
    setStagingPreview(window.location.hostname==="shopee-hub-v2-260731-git-cod-e05b8d-shopeehubctg-5199s-projects.vercel.app");
    const params = new URLSearchParams(window.location.search);
    const initialSection=params.get("section")==="payment_gateway" ? "overview" : params.get("section");
    if(initialSection&&(PORTAL_MODULES.some(module=>module.id===initialSection)||["account","permissions","live_sales_monitor",VOUCHER_PREVIEW_SECTION].includes(initialSection)))setSection(initialSection);
    const draftKey = params.get("packageDraft");
    if (params.get("section") === "packages") setSection("packages");
    const batchId=params.get("calculatorBatch");
    if (initialSection==="packages" && batchId) {
      const saved=readBatchSession<CalculatorBatch>("calculator-batch:"+batchId);
      if (saved?.id===batchId && saved.storeId && saved.entries?.length) {
        setCalculatorBatch(saved);
        setStoreSelectionMade(true);
        void load(saved.storeId);
        return ()=>{bootstrapController.current?.abort();++loadSequence.current;};
      }
    }
    if (draftKey) {
      try {
        const saved = window.localStorage.getItem(`package-draft:${draftKey}`);
        if (saved) {
          const draft = JSON.parse(saved) as { prefills:PackagePrefill[]; storeId?:string };
          setPackagePrefills(draft.prefills ?? []);
          setPackageDraftKey(draftKey);
          setStandalonePackageCreate(true);
          setStoreSelectionMade(true);
          load(draft.storeId && draft.storeId !== "all" ? draft.storeId : undefined);
          return ()=>{bootstrapController.current?.abort();++loadSequence.current;};
        }
      } catch {
        // Fall back to the regular Packages page if the transferred draft is unavailable.
      }
    }
    void load();
    return ()=>{bootstrapController.current?.abort();++loadSequence.current;};
  }, []);

  useEffect(()=>{
    if(!shellData||!section||!needsModuleData||!storeId)return;
    const expectedEnvironment=shellData.environment;
    const refreshIntent=forceModuleRefresh.current;
    const refreshScope=`${section}:${storeId}`;
    const forceRefresh=Boolean(refreshIntent?.revision===dataRevision&&(!refreshIntent.scope||refreshIntent.scope===refreshScope));
    if(forceRefresh&&refreshIntent)refreshIntent.scope=refreshScope;
    const controller=new AbortController();
    const sequence=++moduleSequence.current;
    async function loadModule(){
      const finishTiming=startLoadTiming("module",section,storeId);
      let success=false;
      try{
        const response=await fetch(`/api/dashboard?section=${encodeURIComponent(section)}&storeId=${encodeURIComponent(storeId)}${forceRefresh?"&refresh=1":""}`,{cache:"no-store",signal:controller.signal});
        if(controller.signal.aborted||sequence!==moduleSequence.current)return;
        if(response.status===401){window.location.replace("/login");return;}
        if(response.status===403){setModuleResult(null);setShellData(null);setStoreSelectionMade(false);void load(undefined,true);return;}
        if(!response.ok)throw Error(response.status===403?"Your account does not have access to this module or store.":"Unable to load this module. Please try again.");
        const next=await response.json();
        if(controller.signal.aborted||sequence!==moduleSequence.current)return;
        if(!next.access||!Array.isArray(next.access.enabledModules)||!next.user?.email||!Array.isArray(next.stores)||next.selectedStoreId!==storeId||(expectedEnvironment&&next.environment!==expectedEnvironment))throw Error("Unable to verify this module's store data. Please try again.");
        setModuleResult({key:moduleKey,data:next});
        success=true;
      }catch(error){
        if(!controller.signal.aborted&&sequence===moduleSequence.current)setModuleResult({key:moduleKey,error:error instanceof Error?error.message:"Unable to load this module."});
      }finally{
        finishTiming(success,controller.signal.aborted||sequence!==moduleSequence.current);
        if(forceRefresh&&!controller.signal.aborted&&forceModuleRefresh.current===refreshIntent)forceModuleRefresh.current=null;
      }
    }
    void loadModule();
    return ()=>controller.abort();
  },[shellData,section,storeId,needsModuleData,moduleKey,dataRevision]);

  function permitBatchLeave(){return window.dispatchEvent(new Event("package-batch-leave",{cancelable:true}));}
  function setSection(id:string){
    if(id!==requestedSection){
      if(!permitBatchLeave())return;
      if(calculatorBatch && requestedSection==="packages")closeCalculatorBatch(id);
    }
    if (id !== "packages") {
      const previousStore = returnToOverviewStore.current;
      returnToOverviewStore.current = null;
      setPackageActivityId(undefined);
      if (id === "overview" && previousStore && previousStore !== storeId) applyStoreSelection(previousStore);
    }
    setRequestedSection(id);
  }
  function applyStoreSelection(id:string) {
    bootstrapController.current?.abort();++loadSequence.current;setLoading(false);
    setPackageActivityId(undefined);
    setStoreSelectionMade(true);setStoreId(id);
  }
  function selectStore(id:string){
    if(id!==storeId){
      if(!permitBatchLeave())return false;
      if(calculatorBatch)closeCalculatorBatch();
      returnToOverviewStore.current = null;
    }
    applyStoreSelection(id);
    return true;
  }

  function openPackageUpdate(entry: PackageUpdate) {
    if (!canTrackPackageUpdates || !allowedSections.includes("packages") || !permitBatchLeave()) return;
    returnToOverviewStore.current = storeId;
    applyStoreSelection(entry.storeId);
    setPackageActivityId(entry.packageId);
    setRequestedSection("packages");
    window.scrollTo({ top: 0 });
  }

  function openPackageDraft(prefills:PackagePrefill[]) {
    if (!storeId || storeId==="all") throw Error("Select a store before creating packages.");
    if (!shellData?.user.email || !allowedSections.includes("packages")) throw Error("Your account needs access to Packages & Pricing.");
    const batch:CalculatorBatch={id:crypto.randomUUID(),storeId,owner:shellData.user.email,market:"MY",entries:calculatorEntries(prefills)};
    writeBatchSession("calculator-batch:"+batch.id,batch);
    window.history.replaceState(window.history.state,"","?section=packages&calculatorBatch="+batch.id);
    setCalculatorBatch(batch);
    setPackagePrefills([]);
    setPackageDraftKey("");
    setStandalonePackageCreate(false);
    setStoreSelectionMade(true);
    setSection("packages");
    window.scrollTo({top:0});
  }
  function closeCalculatorBatch(nextSection="packages") {
    if(calculatorBatch){
      for(const prefix of ["calculator-batch:","calculator-grid:","calculator-review:"])writeBatchSession(prefix+calculatorBatch.id,null);
    }
    setCalculatorBatch(null);
    window.history.replaceState(window.history.state,"","?section="+encodeURIComponent(nextSection));
  }
  const allStoresSelected = storeId === "all";
  const store = allStoresSelected ? null : (data?.stores.find(s => s.id === storeId) ?? data?.stores[0]);
  const isStaging=stagingPreview||shellData?.environment==="staging";
  const staticSnapshot = !isStaging&&store ? storeSnapshots[store.sourceName ?? store.name] : null;
  const live = data?.snapshot?.payload ?? staticSnapshot ?? {};
  const noSample = isStaging||Boolean(live.noSample);
  const stagingSnapshotUnavailable=section!=="health"&&!salesOverview&&isStaging&&((!data?.snapshot&&["overview","health","protection"].includes(section))||(section==="protection"&&(!Array.isArray(live.fakeSellerCases)||!live.fakeSellerCases.length)));
  const overview = Array.isArray(live.overview) ? live.overview : isStaging?overviewFallback.map(([label])=>[label,"暂无数据",""]):overviewFallback;
  const adsBase = data?.adPerformance?.length ? { ...unavailableAdvertising, ...(live.advertising ?? {}) } : unavailableAdvertising;
  const relevantDailyAds = data?.adPerformance ?? [];
  const availableAdDates = [...new Set(relevantDailyAds.map(row=>row.date))].sort((a,b)=>b.localeCompare(a));
  const availableAdMonths = [...new Set(availableAdDates.map(date=>date.slice(0,7)))].sort((a,b)=>b.localeCompare(a));
  const latestAdDate = availableAdDates[0] ?? "";
  const selectedAdDate = selectedAdDateFor(adDate,availableAdDates);
  const selectedAdMonth = adMonth && availableAdMonths.includes(adMonth) ? adMonth : (availableAdMonths[0] ?? "");
  const earliestAdDate = availableAdDates[availableAdDates.length-1] ?? "";
  const selectedRangeStart = adRangeStart || earliestAdDate;
  const selectedRangeEnd = adRangeEnd || (availableAdDates[0] ?? "");
  const selectedDailyAds = selectAdRows(relevantDailyAds,adPeriodMode,{month:selectedAdMonth,date:selectedAdDate,rangeStart:selectedRangeStart,rangeEnd:selectedRangeEnd,latestDate:latestAdDate});
  const dailyAd = aggregateSelectedAdRows(selectedDailyAds);
  const coveredAdStores = new Set(selectedDailyAds.flatMap((row:DailyAd)=>row.storeIds ?? [])).size;
  const selectedPeriodLabel = adPeriodMode === "mtd" ? (latestAdDate ? `${formatAdDate(`${latestAdDate.slice(0,7)}-01`)} – ${formatAdDate(latestAdDate)}` : "No data")
    : adPeriodMode === "month" ? selectedAdMonth || "No data"
    : adPeriodMode === "range" ? `${formatAdDate(selectedRangeStart)} – ${formatAdDate(selectedRangeEnd)}`
    : formatAdDate(selectedAdDate);
  const periodSpendLabel = adPeriodMode === "date" ? "Daily Spend" : "Ad Spend";
  const topUpToday = malaysiaDate();
  const topUpWindowStart = new Date(`${topUpToday}T00:00:00Z`);
  topUpWindowStart.setUTCDate(topUpWindowStart.getUTCDate()-29);
  const recentDailyAds = relevantDailyAds.filter(row=>row.date>=topUpWindowStart.toISOString().slice(0,10) && row.date<=topUpToday);
  const averageDailySpend = recentDailyAds.length
    ? recentDailyAds.reduce((total,row)=>total+row.spend,0) / Math.max(1, new Set(recentDailyAds.map(row=>row.date)).size)
    : null;
  const effectiveBalance = data?.adBalance;
  const freshSpendForTopUp = hasCurrentTopUpInputs(effectiveBalance?.balanceDate, latestAdDate);
  const balanceAds = effectiveBalance && !allStoresSelected
    ? { ...adsBase, balance:effectiveBalance.balance, averageDailySpend30d:averageDailySpend, sourceUpdatedAt:effectiveBalance.sourceUpdatedAt, syncStatus:freshSpendForTopUp ? effectiveBalance.syncStatus : "delayed", topUpOwner:effectiveBalance.topUpOwner ?? adsBase.topUpOwner }
    : { ...adsBase, balance:null, sourceUpdatedAt:null, syncStatus:"delayed" };
  const ads = dailyAd ? {
    ...balanceAds,
    averageDailySpend30d:averageDailySpend,
    spend:formatMoney(dailyAd.spend), sales:formatMoney(dailyAd.sales), roas:`${dailyAd.roas.toFixed(2)}×`,
    views:dailyAd.views.toLocaleString("en-MY"), clicks:dailyAd.clicks.toLocaleString("en-MY"),
    ctr:`${(dailyAd.ctr * 100).toFixed(2)}%`, conversion:String(dailyAd.conversion), sold:String(dailyAd.sold),
    acos:`${(dailyAd.acos * 100).toFixed(2)}%`,
    cpc:dailyAd.cpc == null ? "—" : formatMoney(dailyAd.cpc),
    costPerConversion:dailyAd.costPerConversion == null ? "—" : formatMoney(dailyAd.costPerConversion),
    conversionRate:`${(dailyAd.conversionRate * 100).toFixed(2)}%`,
  } : { ...balanceAds, ...emptyAdMetrics };
  const adTotalMetrics = [["Ad Spend",ads.spend],["Ad Sales",ads.sales],["ROAS",ads.roas],["ACOS",ads.acos],["Views",ads.views],["Clicks",ads.clicks],["CTR",ads.ctr],["Conversions",ads.conversion],["Sold",ads.sold],["CPC",ads.cpc],["Conversion Rate",ads.conversionRate],["Cost Per Conversion",ads.costPerConversion]];
  const topUpRows = [...(data?.adTopUpOverview?.needsTopUp ?? []),...(data?.adTopUpOverview?.needsAttention ?? [])];
  const topUpBalanceDates = formatAdDateSpan(topUpRows.map(item=>item.balanceDate));
  const topUpPerformanceDates = formatAdDateSpan(topUpRows.map(item=>item.performanceDate));
  const orders = Array.isArray(live.orders) ? live.orders : (noSample ? [] : ordersFallback);
  const driveActions = driveActionsForStore(store,!isStaging);
  const importedClientActions = data?.actions?.map(action=>managementActionToClientAction(action, store?.name ?? "Selected store")) ?? [];
  const clientActions = Array.isArray(live.clientActions) ? live.clientActions : importedClientActions;
  const adFunds = buildAdvertisingFunds(ads);
  const generatedTopUpAction = buildTopUpAction(adFunds, store?.name ?? "Selected store", { projectGroupHref:store?.contacts[0]?.href });
  const visibleClientActionsBase = [...driveActions, ...clientActions];
  const visibleClientActions = generatedTopUpAction ? [generatedTopUpAction, ...visibleClientActionsBase.filter((action:ClientAction)=>action.type !== "Top-up" || !action.generated)] : visibleClientActionsBase;
  const warningOrders = orders.filter((order:any) => order.status === "Expired" || order.status === "Urgent");
  const importantWarningCount = warningOrders.length + (adFunds.needsTopUp ? 1 : 0);
  const target = live.target;
  const losses = live.losses;
  const fakeSellerCases = Array.isArray(live.fakeSellerCases) ? live.fakeSellerCases as FakeSellerCase[] : isStaging?[]:undefined;
  const overviewHealth = salesOverview && allowedSections.includes("health")
    ? <Suspense fallback={null}><OverviewStoreHealth key={storeId} storeId={allStoresSelected ? "all" : storeId} refreshKey={dataRevision} onOpen={() => setSection("health")}/></Suspense>
    : undefined;
  const nav = useMemo(() => {
    const allowed = new Set(data?.access?.enabledModules ?? []);
    const items: (readonly [string, string])[] = PORTAL_MODULES.filter(({ id }) => allowed.has(id)).map(({ id, label }) => [id, id === "packages" ? "Packages & Pricing" : label] as const);
    if (canWatchCast) items.push(["live_sales_monitor", "Live Sales Monitor"] as const);
    if (canViewVoucherPreview) items.push([VOUCHER_PREVIEW_SECTION, "Voucher Performance"] as const);
    if (data?.access?.role === "superadmin") items.push(["account", "Account"] as const);
    if (data?.access?.canManagePermissions) items.push(["permissions", "Permission Settings"] as const);
    return items;
  }, [data?.access, canWatchCast, canViewVoucherPreview]);
  if (!data && !loadError) return <DashboardLoading />;
  if (!data || !section || loadError) return <main className="login-shell"><section className="login-card" aria-busy={false}>
    <img src="/shopee-hub-logo-transparent.png" alt="ShopeeHub"/>
    <h1>{loadError ? "Dashboard unavailable" : !data ? "Loading your dashboard…" : "No modules assigned"}</h1>
    <p role={loadError ? "alert" : "status"}>{loadError || (!data ? "Preparing your account and workspace." : "Please contact your administrator to request access.")}</p>
    {loadError && <button onClick={()=>load()} disabled={loading}>Try again</button>}
    {(loadError || data) && <a href="/login">Back to sign in</a>}
    {shellData?.environment === "staging" && <PortalSignOut />}
  </section></main>;
  return <main className={`app-shell${sidebarCollapsed?" sidebar-collapsed":""}${section==="advertising"&&allStoresSelected?" advertising-all-shell":""}`}>
    <FeatureAnnouncementDialog />
    <aside className="side">
      <div className="logo"><img src="/shopee-hub-logo-transparent.png" alt="ShopeeHub"/><small>STORE COMMAND CENTER</small></div>
      <button className="sidebar-toggle" onClick={()=>setSidebarCollapsed(current=>!current)} aria-label={sidebarCollapsed?"Expand sidebar":"Collapse sidebar"} title={sidebarCollapsed?"Expand sidebar":"Collapse sidebar"}>{sidebarCollapsed?"›":"‹"}</button>
      <SidebarNavigation items={nav} section={section} onSelect={setSection} userKey={data.user.email} collapsed={sidebarCollapsed}/>
      <div className="fleet contact-card"><p>Contact Shopee Hub Specialist</p><strong>{allStoresSelected ? "Select a project" : (store?.contacts.length ? store.name : "Link unavailable")}</strong><div>{!allStoresSelected && store?.contacts.map(contact=><a key={contact.href} href={contact.href} target="_blank" rel="noopener noreferrer" title={contact.project}>{store.contacts.length > 1 ? contact.project : "Contact"} →</a>)}{!allStoresSelected && store?.storeGroupLink && <a href={store.storeGroupLink} target="_blank" rel="noopener noreferrer">Store group →</a>}</div></div>
      <p className="access">{data.access?.role === "superadmin" ? "Super Admin access" : "Private access"}<br/><b>{data.user.email}</b></p>
      {shellData?.environment === "staging" && <PortalSignOut />}
    </aside>

    <section className="workspace">
      {section!=="permissions"&&section!==VOUCHER_PREVIEW_SECTION&&<header className="header">
        <div><p className="kicker">{section==="account"?"SHOPEE HUB":"SHOPEE HUB PERFORMANCE"}{isStaging&&<span data-environment="staging"> · STAGING</span>}</p><h1>{section==="account"?"Account":section==="packages"&&!storeSelectionMade?"No Store Selected":allStoresSelected ? "All Stores" : (store?.name ?? (isStaging?"Selected Store":"J Packaging"))}</h1></div>
        {section!=="account"&&<div className="toolbar">
          <StoreProjectSelector stores={data?.stores??[]} storeId={storeId} onSelect={selectStore} revision={dataRevision} projectEndpoint="/api/store-projects" placeholder={section==="packages"&&!storeSelectionMade}/>
          <button onClick={()=>load(storeId,true)} disabled={loading}>{loading?"Updating…":"Update data"}</button>
        </div>}
      </header>}

      <DashboardModuleBoundary key={section}><Suspense fallback={<ModuleLoading/>}>
      {section === VOUCHER_PREVIEW_SECTION && canViewVoucherPreview && <VoucherPerformancePreview refreshKey={dataRevision} />}
      {needsModuleData&&!storeId?<div className="card" role="status">No stores are available. Select or add a store to view this module.</div>:!moduleReady?(currentModule?.error?<div className="card" role="alert"><p>{currentModule.error}</p><button type="button" onClick={()=>setModuleRetry(value=>value+1)}>Retry module</button></div>:<ModuleLoading/>):stagingSnapshotUnavailable?<div className="card" role="status"><h2>No data</h2><p>No Staging snapshot is available for this store.</p></div>:<>
      {salesOverview && canTrackPackageUpdates && allowedSections.includes("packages") && <PackageUpdates refreshKey={dataRevision} onOpen={openPackageUpdate} />}
      {salesOverview && (allStoresSelected ? <OverviewSales healthSummary={overviewHealth} refreshKey={dataRevision} canView={shellData?.access?.role==="superadmin"||shellData?.access?.enabledModules.includes("overview_store_sales")} canViewLeaderboard={shellData?.access?.role==="superadmin"||shellData?.access?.enabledModules.includes("overview_leaderboard")}/> : <OverviewStoreSales healthSummary={overviewHealth} key={storeId} storeId={storeId} refreshKey={dataRevision} canView={shellData?.access?.role==="superadmin"||shellData?.access?.enabledModules.includes("overview_store_sales")}/>)}
      {salesOverview && allowedSections.includes("overview_payment_gateway") &&
        <PaymentGateway key={`payment-gateway:${storeId}`} storeId={storeId} storePlatform={store?.platform} refreshKey={dataRevision}/>}
      {section==="overview" && !salesOverview && <div className="page">
        <div className="page-title"><div><p className="kicker">OVERVIEW</p><h2>Business Pulse</h2></div><div className="warning-pill">{importantWarningCount} important warnings</div></div>
        <section className="owner-brief"><div><span>今日重点</span><strong>{adFunds.needsTopUp ? `Ad Balance ${formatRinggit(adFunds.balance)} · Top-up ${formatRinggit(adFunds.recommendedTopUp)}` : `${warningOrders.length} orders need attention`}</strong><small>{adFunds.syncStatus === "delayed" ? "Advertising data delayed" : (adFunds.needsTopUp ? (adFunds.topUpOwner === "shopee_hub" ? "Managed by Shopee Hub" : "Action required") : "Ads healthy")}</small></div><button onClick={()=>setSection(adFunds.needsTopUp?"advertising":"orders")}>View →</button></section>
        <section className="metric-grid">{overview.map((m:any)=><article className="metric" key={m[0]}><span>{m[0]}</span><strong>{m[1]}</strong><em>{m[2]}</em></article>)}</section>
        <section className="overview-grid">
          <article className="card target"><div className="card-head"><div><p className="kicker">MONTHLY TARGET</p><h3>{target?.goal ?? (noSample?"暂无数据":"RM 120,000")}</h3></div><strong>{target?.rate == null && noSample ? "暂无数据" : `${target?.rate ?? 68.4}%`}</strong></div><div className="progress"><i style={{width:`${target?.rate ?? (noSample ? 0 : 68.4)}%`}}/></div><div className="split"><span>Achieved <b>{target?.achieved ?? (noSample ? "暂无数据" : "RM 82,080")}</b></span><span>Projected month end <b>{target?.projected ?? (noSample ? "暂无数据" : "RM 126,430")}</b></span></div></article>
          <article className="card losses"><p className="kicker">ORDER LOSSES</p><div><span>Cancelled orders<b>{losses?.cancelledOrders ?? (noSample ? "暂无数据" : 28)}</b><small>{losses?.cancelledAmount ?? (noSample ? "暂无数据" : "RM 1,486.20")}</small></span><span>Refund orders<b>{losses?.refundOrders ?? (noSample ? "暂无数据" : 9)}</b><small>{losses?.refundAmount ?? (noSample ? "暂无数据" : "RM 422.60")}</small></span></div></article>
          <article className="card alerts detailed-alerts"><div className="card-head"><div><p className="kicker">IMPORTANT WARNINGS</p><h3>Requires immediate attention</h3></div><b>{warningOrders.length}</b></div><div className="warning-metrics"><span><b>{orders.filter((o:any)=>o.status==="Expired").length}</b> Expired orders</span><span><b>{orders.filter((o:any)=>o.status==="Urgent").length}</b> Urgent orders</span><span><b>{isStaging?"暂无数据":0}</b> Penalty points</span></div><div className="warning-orders">{warningOrders.map((o:any)=><div className="warning-order" key={o.id}><span className={`badge ${o.status.toLowerCase()}`}>{o.status}</span><div><b>{o.id}</b><small>{o.buyer} · {o.product}</small></div><div><b>{o.value}</b><small>Order {o.time}</small></div><div><b>{o.expire}</b><small>{o.status==="Expired"?"Expired":"Time left: "+o.left}</small></div></div>)}</div></article>
          <article className="card action-summary"><div className="card-head"><div><p className="kicker">CLIENT ACTION CENTER</p><h3>Waiting on client</h3></div><b>{visibleClientActions.length}</b></div><div className="chips"><span>{generatedTopUpAction ? `Top-up ${formatRinggit(adFunds.recommendedTopUp)}` : "Ads healthy"}</span><span>{adFunds.topUpOwner === "shopee_hub" ? "Managed by Shopee Hub" : "Client action"}</span></div><button onClick={()=>setSection("actions")}>Open action center →</button></article>
        </section>
      </div>}

      {section==="packages" && <div className="page"><PackageControl canTrackPackageUpdates={canTrackPackageUpdates} canExportActiveListings={shellData?.access?.role === "superadmin"} key={packageActivityId ?? "packages"} initialHistoryId={packageActivityId} draftOwner={shellData?.user.email} calculatorBatch={calculatorBatch?.owner===shellData?.user.email && calculatorBatch?.storeId===storeId ? calculatorBatch : null} onCalculatorExit={closeCalculatorBatch} highlightedIds={highlightedPackageIds} staging={isStaging} storePlatform={store?.platform} allowSamplePreview={data.access?.role==="superadmin"} storeId={storeSelectionMade?storeId:""} storeName={!storeSelectionMade?"No Store Selected":allStoresSelected?"All Accessible Stores":(store?.name ?? "Selected Store")} prefills={packagePrefills} standaloneCreate={standalonePackageCreate} draftStorageKey={packageDraftKey ? `package-draft:${packageDraftKey}` : undefined} onPrefillsAccepted={()=>setPackagePrefills([])} /></div>}
      {section==="calculator" && <div className="page" aria-label="Price Calculator"><CalculatorCountryAvailability platform={allStoresSelected?undefined:store?.platform} onOpenPackages={allowedSections.includes("packages")?()=>setSection("packages"):undefined}><PriceCalculator onPricesUpdated={finishPriceUpdate} staging={isStaging} storeId={allStoresSelected?"":store?.id??""} storeName={allStoresSelected?"":(store?.name??"")} productProfile={allStoresSelected?null:data?.productProfile} platformVoucher={allStoresSelected?null:data?.platformVoucher??null} coFundVouchers={allStoresSelected?[]:data?.coFundVouchers} onCreatePackages={openPackageDraft} /></CalculatorCountryAvailability></div>}
      {section==="design" && <div className="page"><DesignChecker key={storeId} storeId={storeId}/></div>}
      {section==="protection" && <div className="page"><FakeSellerReport storeName={store?.name ?? "Selected store"} allStores={allStoresSelected} cases={fakeSellerCases}/></div>}
      {section==="permissions" && data?.access?.canManagePermissions && <div className="page"><PermissionSettings staging={isStaging} accountSetupPreview initialEnabledModules={data.access.clientEnabledModules} onStoreChanged={()=>load(storeId && storeId!=="all" ? storeId : undefined,true)}/></div>}
      {section==="account" && data?.access?.role==="superadmin" && <div className="page"><AccountPanel /></div>}
      {section==="live_sales_monitor" && (canWatchCast
        ? <LiveSalesMonitor canCast={data.access?.role==="superadmin"} staging={shellData?.environment==="staging"}/>
        : <section className="page">
            <header className="page-title"><h2>Live Sales Monitor</h2></header>
            <div className="card" role="status">{canWatchCast === null ? "Checking viewer access…" : "Waiting for the host to start casting and grant access. This page updates automatically."}</div>
          </section>)}
      {section==="live_calendar" && <div className="page"><LiveCalendar key={storeId} initialStoreId={storeId} initialView={data.access?.role==="superadmin"?"month":"list"}/></div>}

      {section==="advertising" && <div className="page"><div className="page-title ad-page-title"><div><h2>Advertising</h2></div><div className="ad-period-controls"><label><span>View by</span><select aria-label="Advertising period type" value={adPeriodMode} onChange={event=>setAdPeriodMode(event.target.value as "mtd"|"month"|"date"|"range")}><option value="mtd">Month to date</option><option value="month">Month</option><option value="date">Date</option><option value="range">Custom range</option></select></label>{adPeriodMode === "month" && <label><span>Month</span>{supportsMonthInput ? (
          <input
            aria-label="Advertising month"
            type="month"
            value={selectedAdMonth}
            min={availableAdMonths.at(-1)}
            max={availableAdMonths[0]}
            disabled={!availableAdMonths.length}
            onChange={event => setAdMonth(event.target.value)}
          />
        ) : (
          <select
            aria-label="Advertising month"
            value={selectedAdMonth}
            disabled={!availableAdMonths.length}
            onChange={event => setAdMonth(event.target.value)}
          >
            {availableAdMonths.length
              ? availableAdMonths.map(month => <option key={month} value={month}>{month}</option>)
              : <option value="">No months available</option>}
          </select>
        )}</label>}{adPeriodMode === "date" && <label><span>Date</span><input aria-label="Advertising date" type="date" value={selectedAdDate} min={earliestAdDate} max={availableAdDates[0]} onChange={event=>setAdDate(event.target.value)} disabled={!availableAdDates.length}/></label>}{adPeriodMode === "range" && <><label><span>From</span><input aria-label="Advertising range start" type="date" value={selectedRangeStart} min={earliestAdDate} max={selectedRangeEnd} onChange={event=>setAdRangeStart(event.target.value)}/></label><label><span>To</span><input aria-label="Advertising range end" type="date" value={selectedRangeEnd} min={selectedRangeStart} max={availableAdDates[0]} onChange={event=>setAdRangeEnd(event.target.value)}/></label></>}</div></div>
        {allStoresSelected && <section className="ad-total-overview" aria-label="All Stores advertising overview">
          <div className="ad-total-heading">
            <div>
              <h3 className="sr-only">Performance</h3>
              <p className="ad-total-period">{selectedPeriodLabel}</p>
            </div>
            <div className="ad-total-context">
              <span className="ad-coverage"><strong>{coveredAdStores}/{data.stores.length}</strong> stores reporting</span>
              <time>Updated {formatAdSyncTime(data.adPerformanceUpdatedAt)}</time>
            </div>
          </div>
          <div className="ad-total-key-grid">{adTotalMetrics.slice(0,4).map(([label,value])=><article className="ad-key-metric" key={label}><span>{label}</span><strong>{value}</strong></article>)}</div>
          <details className="ad-more-metrics">
            <summary>More metrics</summary>
            <div className="ad-total-extra-grid">{adTotalMetrics.slice(4).map(([label,value])=><div className="ad-extra-metric" key={label}><span>{label}</span><strong>{value}</strong></div>)}</div>
          </details>
        </section>}
        {allStoresSelected && (data.access?.role==="superadmin" || data.stores.length>1) && data.adTopUpOverview && <section className="ad-topup-overview" aria-label="All Stores advertising top-ups">
          <div className="ad-topup-heading">
            <div><h3>Ads Credit Running Low</h3></div>
            <span>{data.adTopUpOverview.assessedStoreCount}/{data.adTopUpOverview.totalStoreCount} stores assessed</span>
          </div>
          <div className="ad-topup-meta">
            <span>Balance: {topUpBalanceDates}</span>
            <span>Ad performance: {topUpPerformanceDates}</span>
            <details><summary>How suggestions work</summary><p>30 days of recent spend, a 10% buffer, rounded up to RM50. Active stores below RM50 balance have a minimum RM50 suggestion.</p></details>
          </div>
          {(["shopee_hub","client"] as const).map(ownerGroup=>{
            const topUps=data.adTopUpOverview!.needsTopUp.filter(item=>item.ownerGroup===ownerGroup);
            const pending=data.adTopUpOverview!.needsAttention.filter(item=>item.ownerGroup===ownerGroup);
            if (!topUps.length && !pending.length) return null;
            return <div className="ad-topup-owner-group" key={ownerGroup}>
              <h4>{ownerGroup==="shopee_hub"?"Shopee Hub":"Client"} <span>{topUps.length+pending.length}</span></h4>
              <div className="ad-topup-table" role="table" aria-label={`${ownerGroup==="shopee_hub"?"Shopee Hub":"Client"} top-ups`}>
                <div className="ad-topup-table-head" role="row"><span role="columnheader">Store</span><span role="columnheader">Current balance</span><span role="columnheader">Runway</span><span role="columnheader">Suggested top-up</span></div>
                {topUps.map(item=><div className="ad-topup-row" role="row" key={item.storeId}>
                  <div className="ad-topup-store" role="cell"><strong>{item.storeName}</strong><div className="ad-topup-tags">{item.reasons.map(reason=><span key={reason}>{reason==="Balance below RM50"?"Low balance":reason==="Runway under 3 days"?"Short runway":reason}</span>)}</div></div>
                  <span role="cell" data-label="Balance">{formatRinggit(item.balance,2)}</span>
                  <span role="cell" data-label="Runway">{item.runwayDays===null?"—":`${item.runwayDays.toFixed(1)} days`}</span>
                  <strong className="ad-topup-amount" role="cell" data-label="Top-up">{formatRinggit(item.recommendedTopUp)}</strong>
                </div>)}
                {pending.map(item=><div className="ad-topup-row pending" role="row" key={item.storeId}>
                  <div className="ad-topup-store" role="cell"><strong>{item.storeName}</strong><div className="ad-topup-tags"><span>Low balance</span><span>Estimate pending</span></div></div>
                  <span role="cell" data-label="Balance">{formatRinggit(item.balance,2)}</span>
                  <span role="cell" data-label="Runway">—</span>
                  <strong className="ad-topup-pending" role="cell" data-label="Top-up">Pending</strong>
                </div>)}
              </div>
            </div>;
          })}
          {!data.adTopUpOverview.needsTopUp.length && !data.adTopUpOverview.needsAttention.length && <div className="card ad-topup-empty" role="status">{data.adTopUpOverview.assessedStoreCount ? "No top-ups identified among assessed stores." : "Top-up needs cannot be calculated until recent balances and daily ad data are available."}</div>}
        </section>}
        {!allStoresSelected && <div className="advertising-summary-stack">
        <section className={`ad-funds-card ${adFunds.balanceStatus}`}><div className="ad-funds-status"><div><span>{adFunds.syncStatus === "delayed" ? "Data delayed" : (adFunds.needsTopUp ? `Top-up ${formatRinggit(adFunds.recommendedTopUp)} required` : "Ads healthy")}</span><small>{adFunds.topUpOwner === "shopee_hub" ? "Managed by Shopee Hub" : (adFunds.approvalRequired ? "Approval needed" : "Client action")}</small></div><time>{effectiveBalance?.balanceDate ? `Balance as of ${formatAdDate(effectiveBalance.balanceDate)}` : "Balance update unavailable"}{latestAdDate ? ` · Ad data through ${formatAdDate(latestAdDate)}` : ""}</time></div><div className="fund-metric"><span>Ad Balance</span><strong>{formatRinggit(adFunds.balance, 2)}</strong></div><div className="fund-metric"><span>{periodSpendLabel}</span><strong>{ads.spend ?? "—"}</strong></div><div className="fund-metric"><span>Runway</span><strong>{adFunds.runwayDays == null ? "—" : `${Math.floor(adFunds.runwayDays)} days`}</strong></div><div className="fund-metric topup"><span>Top-up</span><strong>{formatRinggit(adFunds.recommendedTopUp)}</strong></div></section>
        <section className="metric-grid ads ad-primary-grid">{[["Ad Sales",ads.sales,"sales"],["ROAS",ads.roas,"roas"],["ACOS",ads.acos,"acos"],["Cost Per Conversion",ads.costPerConversion,"cost"]].map(m=><article className={`metric ad-metric ${m[2]}`} key={m[0]}><span>{m[0]}</span><strong>{money(m[1])}</strong></article>)}</section>
        <section className="metric-grid ads ad-secondary-grid">{[["Views",ads.views,"reach",null],["Clicks",ads.clicks,"reach",null],["CTR",ads.ctr,"rate",parseFloat(ads.ctr)<2],["Conversion Rate",ads.conversionRate,"rate",parseFloat(ads.conversionRate)<2]].map(m=><article className={`metric ad-metric ${m[2]} ${m[3]===true?"danger":""}`} key={m[0] as string}><span>{m[0]}</span><strong>{money(m[1] as string)}</strong>{m[3]!==null&&<em>{m[3]?"Warning":"Normal"}</em>}</article>)}</section></div>}
        {!allStoresSelected && <section className="campaign-section" aria-label="Individual Ads"><div className="campaign-heading"><div><h3>Individual ads</h3></div></div><div className="card individual-ads-empty" role="status"><p>Individual ad data is temporarily unavailable.</p></div></section>}
      </div>}

      {section==="orders" && <LateShipmentOrders key={`${storeId}:${dataRevision}`} storeId={storeId} canPreview={stagingPreview&&shellData?.environment==="staging"&&shellData?.access?.role==="superadmin"}/>}

      {section==="health" && <StoreHealth key={storeId} storeId={storeId} refreshKey={dataRevision} canView={shellData?.access?.enabledModules.includes("health") === true}/>}

      {section==="actions" && <div className="page"><div className="page-title"><div><p className="kicker">CLIENT ACTION CENTER</p><h2>What we need from the client</h2></div><span className="warning-pill">{visibleClientActions.length} open items</span></div>{adFunds.topUpOwner === "shopee_hub" && adFunds.needsTopUp && <div className="managed-note">Top-up {formatRinggit(adFunds.recommendedTopUp)} · Managed by Shopee Hub</div>}{visibleClientActions.length ? <div className="action-list">{visibleClientActions.map((a:any)=><article className="card action" key={a.title}><div className={`type ${a.type.toLowerCase()}`}>{a.type.slice(0,1)}</div><div><span className="category">{a.type}</span><h3>{a.title}</h3><p>{a.client} · Due {a.due}</p>{a.message&&<p className="action-message">{a.message}</p>}</div>{a.href?<a className="action-link" href={a.href} target="_blank" rel="noopener noreferrer">{a.action}</a>:<button>{a.action}</button>}</article>)}</div> : <article className="card empty-actions"><h3>No client action needed</h3><p>当前没有需要客户处理的事项。</p></article>}</div>}
      </>}
      </Suspense></DashboardModuleBoundary>
      <footer>Shopee Hub · Private command center</footer>
    </section>
  </main>;
}
