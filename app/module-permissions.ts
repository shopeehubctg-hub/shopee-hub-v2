export const PORTAL_MODULES = [
  { id: "overview", label: "Overview", description: "Business pulse, sales and warning summary" },
  { id: "design", label: "Design Checker", description: "Creative compliance review and uploads" },
  { id: "calculator", label: "Price Calculator", description: "Product pricing and commission calculator" },
  { id: "packages", label: "Packages & Pricing", description: "Package setup, schedules and pricing" },
  { id: "advertising", label: "Advertising", description: "Ad balance and campaign performance" },
  { id: "orders", label: "Orders & Inventory", description: "Orders, deadlines and inventory status" },
  { id: "health", label: "Store Health", description: "Ratings, service quality and violations" },
  { id: "protection", label: "Fake Seller Reports", description: "Brand protection cases and outcomes" },
  { id: "live_calendar", label: "Live Calendar", description: "Upcoming livestream sessions for assigned stores" },
  { id: "actions", label: "Client Action Center", description: "Items that require client attention" },
] as const;

export type PortalModuleId = (typeof PORTAL_MODULES)[number]["id"] | "overview_leaderboard" | "overview_leaderboard_all_stores" | "overview_store_sales" | "overview_payment_gateway" | "overview_voucher_performance";

export const CLIENT_DEFAULT_MODULES = PORTAL_MODULES.filter(module => module.id !== "health");
export const CLIENT_DEFAULT_MODULE_IDS: PortalModuleId[] = CLIENT_DEFAULT_MODULES.map(module => module.id);

export const ALL_PORTAL_MODULE_IDS:PortalModuleId[] = PORTAL_MODULES.map((module) => module.id);

export function isPortalModuleId(value: unknown): value is PortalModuleId {
  return typeof value === "string" && ALL_PORTAL_MODULE_IDS.includes(value as PortalModuleId);
}

export const OVERVIEW_LEADERBOARD_PERMISSION = {id:"overview_leaderboard",label:"Leaderboard",description:"Overview leaderboard section"} as const;
export const OVERVIEW_STORE_SALES_PERMISSION = {id:"overview_store_sales",label:"Store Daily Sales",description:"Selected-store daily and monthly sales"} as const;
export const OVERVIEW_PAYMENT_GATEWAY_PERMISSION = {id:"overview_payment_gateway",label:"Payment Insights",description:"Shopee Malaysia customer payment methods, SPayLater instalments and Excel downloads in Overview"} as const;
export const OVERVIEW_VOUCHER_PERFORMANCE_PERMISSION = {id:"overview_voucher_performance",label:"Voucher Performance",description:"Monthly voucher savings and usage in Overview and the full report"} as const;
export const OVERVIEW_SECTION_MODULES = [
  OVERVIEW_STORE_SALES_PERMISSION, OVERVIEW_LEADERBOARD_PERMISSION,
  OVERVIEW_PAYMENT_GATEWAY_PERMISSION,
] as const;
export type OverviewSectionId = (typeof OVERVIEW_SECTION_MODULES)[number]["id"];
export type VoucherPermissionChoice = boolean | "default";
export type OverviewSectionChanges = Partial<Record<OverviewSectionId | "notificationCenter", boolean>> & {voucherPerformance?: VoucherPermissionChoice};
export const ALL_PERMISSION_IDS:PortalModuleId[] = [...ALL_PORTAL_MODULE_IDS,"overview_leaderboard","overview_leaderboard_all_stores","overview_store_sales",OVERVIEW_PAYMENT_GATEWAY_PERMISSION.id,OVERVIEW_VOUCHER_PERFORMANCE_PERMISSION.id];
// The all-store leaderboard scope is also intentionally never a tenant-wide release.
export const RELEASABLE_PERMISSION_IDS:PortalModuleId[] = ALL_PERMISSION_IDS.filter(id=>id!=="overview_leaderboard_all_stores"&&id!=="health"&&id!==OVERVIEW_PAYMENT_GATEWAY_PERMISSION.id);
export function isReleasablePermissionId(value:unknown):value is PortalModuleId{return typeof value==="string"&&RELEASABLE_PERMISSION_IDS.includes(value as PortalModuleId);}
export const SELECTED_PERMISSION_IDS: PortalModuleId[] = ALL_PERMISSION_IDS;
export function isSelectedPermissionId(value: unknown): value is PortalModuleId {
  return typeof value === "string" && SELECTED_PERMISSION_IDS.includes(value as PortalModuleId);
}
export function isClientDefaultEnabled(id: PortalModuleId, tenant: Map<string, boolean>): boolean {
 if (id === "health") return false;
 return id === "live_calendar" || id === OVERVIEW_VOUCHER_PERFORMANCE_PERMISSION.id ? tenant.get(id) === true : tenant.get(id) !== false;
}

export function explicitVoucherPermission(legacy?: boolean, override?: boolean | null) {
 return override ?? (legacy === true ? true : null);
}

export function effectiveAccessIds(role:string,mode:string,tenant:Map<string,boolean>,custom:Set<string>,additive:Set<string>=new Set(),voucherPerformance:boolean|null=null):PortalModuleId[]{
 if(role==="superadmin")return [...ALL_PERMISSION_IDS];
 const granted=(id:string)=>additive.has(id)||(mode==="custom"&&custom.has(id));
 const modules:PortalModuleId[]=CLIENT_DEFAULT_MODULE_IDS.filter(id=>additive.has(id) ||
  (mode==="custom" ? custom.has(id) : isClientDefaultEnabled(id, tenant)));
 if(modules.includes("overview")&&additive.has("health"))modules.push("health");
 if(modules.includes("overview")&&granted("overview_leaderboard"))modules.push("overview_leaderboard");
 if(modules.includes("overview_leaderboard")&&mode==="custom"&&custom.has("overview_leaderboard_all_stores"))modules.push("overview_leaderboard_all_stores");
 if(modules.includes("overview")&&granted("overview_store_sales"))modules.push("overview_store_sales");
 if(modules.includes("overview")&&granted(OVERVIEW_PAYMENT_GATEWAY_PERMISSION.id))modules.push(OVERVIEW_PAYMENT_GATEWAY_PERMISSION.id);
 if(modules.includes("overview")&&(voucherPerformance ?? (mode==="role_default"&&isClientDefaultEnabled(OVERVIEW_VOUCHER_PERFORMANCE_PERMISSION.id,tenant))))modules.push(OVERVIEW_VOUCHER_PERFORMANCE_PERMISSION.id);
 return modules;
}
