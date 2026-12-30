import { CLIENT_DEFAULT_MODULE_IDS, OVERVIEW_SECTION_MODULES, OVERVIEW_VOUCHER_PERFORMANCE_PERMISSION, explicitVoucherPermission, isClientDefaultEnabled } from "../../../module-permissions";
import { canonicalStoreId } from "../../../live-calendar-model";
import { supabaseRest } from "../../../supabase-rest";
import { supabaseConfig } from "../../../supabase-rest";
import { randomBytes } from "node:crypto";
import { permissionManagement, permissionSaveError, manageablePermissionUser, effectivePermissionModules, supportsVoucherPermissionSettings, type PermissionContext, type PermissionMember } from "../../../permission-management";
import { storeDetails, storeDirectory } from "../../../store-directory";
import { malaysiaDate } from "../../../account-ledger";
import { accountAccessGranted } from "../../../account-security-server";

export const dynamic="force-dynamic";
type Role="customer"|"manager"|"superadmin";
type Member=PermissionMember & { permissions_version: number; can_open_dashboard_upload?: boolean; can_view_notification_center?: boolean };
const headers={"Cache-Control":"private, no-store"};

// PostgREST caps each response. Advance by the primary key until the source is exhausted.
async function readAllRows<Row extends { id: string | number }>(path: string): Promise<Row[]> {
  const rows: Row[] = [];
  let cursor: Row["id"] | undefined;
  while (true) {
    const page = await supabaseRest<Row[]>(
      `${path}&order=id.asc&limit=500${cursor === undefined ? "" : `&id=gt.${encodeURIComponent(cursor)}`}`,
    );
    if (!page.length) return rows;
    const next = page[page.length - 1].id;
    if (next === undefined || next === cursor) throw new Error("Permission list pagination did not advance");
    rows.push(...page);
    cursor = next;
  }
}

async function readUserAccessRows<Row extends { id: string }>(path: string, ids: number[]): Promise<Row[]> {
  const rows: Row[] = [];
  for (let start = 0; start < ids.length; start += 100) {
    const batch = ids.slice(start, start + 100);
    rows.push(...await readAllRows<Row>(`${path}&user_id=in.(${batch.join(",")})`));
  }
  return rows;
}

async function portalUsers(auth: PermissionContext){
  const tenantId=auth.member.tenant_id;
  const accountReadable=auth.isSuperAdmin&&await accountAccessGranted();
  const [users,tenantModules,tenantStoreRows,directory,accountStatus,storeSetupAvailable,registeredNamesAvailable,pendingBillingIds]=await Promise.all([
    readAllRows<Member>(`customer_users?select=*&tenant_id=eq.${encodeURIComponent(tenantId)}`),
    supabaseRest<Array<{module_id:string;enabled:boolean}>>(`tenant_module_permissions?select=module_id,enabled&tenant_id=eq.${encodeURIComponent(tenantId)}`),
    readAllRows<{id:string;name:string;display_name:string|null;platform:string;bigseller_name:string;service_status:"active"|"inactive"|"ended";service_status_version:string;project_id:string|null;store_projects:{version:string}|null}>(`stores?select=id,name,display_name,platform,bigseller_name,service_status,service_status_version::text,project_id,store_projects!stores_project_tenant_fk(version::text)&tenant_id=eq.${encodeURIComponent(tenantId)}`),
    storeDirectory(tenantId),
    (accountReadable?supabaseRest<Array<{roster_key:string;legal_entity:string;billing_registered_name?:string|null;change_action?:string;version:string;store_id:string|null;effective_month:string}>>(`account_billing_unit_versions?select=roster_key,legal_entity,billing_registered_name,change_action,version::text,store_id,effective_month&tenant_id=eq.${encodeURIComponent(tenantId)}&order=version.desc`):Promise.resolve([]))
      .catch(error=>{if(accountReadable&&error instanceof Error&&/"code":"(PGRST204|42703)"/.test(error.message))return supabaseRest<Array<{roster_key:string;legal_entity:string;billing_registered_name?:string|null;change_action?:string;version:string;store_id:string|null;effective_month:string}>>(`account_billing_unit_versions?select=roster_key,legal_entity,change_action,version::text,store_id,effective_month&tenant_id=eq.${encodeURIComponent(tenantId)}&order=version.desc`);throw error;})
      .then(rows=>({rows,available:true}))
      .catch(error=>{if(error instanceof Error&&/"code":"(PGRST205|42P01)"/.test(error.message))return {rows:[],available:false};throw error;}),
    (accountReadable?supabaseRest<boolean>("rpc/account_store_setup_v2_available",{method:"POST"}):Promise.resolve(false))
      .catch(error=>{if(error instanceof Error&&/"code":"(PGRST202|PGRST205|42883)"/.test(error.message))return false;throw error;}),
    (accountReadable?supabaseRest<boolean>("rpc/account_registered_names_available",{method:"POST"}):Promise.resolve(false))
      .catch(error=>{if(error instanceof Error&&/"code":"(PGRST202|PGRST205|42883)"/.test(error.message))return false;throw error;}),
    (auth.isSuperAdmin ? supabaseRest<string[]>("rpc/deferred_billing_store_ids", {method:"POST",body:JSON.stringify({p_tenant:tenantId,p_actor:auth.actor})}) : Promise.resolve([]))
      .catch(error=>{if(error instanceof Error&&/"code":"(PGRST202|42883)"/.test(error.message))return [];throw error;}),
  ]);
  const billingPending = new Set(pendingBillingIds);
  const accountVersions=accountStatus.rows;
  const latestByKey=new Map<string,typeof accountVersions[number]>();
  const currentByKey=new Map<string,typeof accountVersions[number]>();
  const currentMonth=malaysiaDate().slice(0,7);
  for(const version of accountVersions){
    const latest=latestByKey.get(version.roster_key);
    if(!latest||BigInt(version.version)>BigInt(latest.version))latestByKey.set(version.roster_key,version);
    if(version.effective_month.slice(0,7)<=currentMonth){
      const current=currentByKey.get(version.roster_key);
      if(!current||version.effective_month>current.effective_month||version.effective_month===current.effective_month&&BigInt(version.version)>BigInt(current.version))currentByKey.set(version.roster_key,version);
    }
  }
  const namesFor=(key:string,month:string,fallback:typeof accountVersions[number])=>{
    const names=accountVersions.filter(version=>version.roster_key===key&&version.effective_month.slice(0,7)<=month&&(version.change_action==='company'||version.change_action==='setup')).sort((a,b)=>a.effective_month.localeCompare(b.effective_month)||(BigInt(a.version)<BigInt(b.version)?-1:1));
    const platform=names.at(-1)?.legal_entity??fallback.legal_entity;
    const billing=names.filter(version=>typeof version.billing_registered_name==='string'&&version.billing_registered_name.trim()).at(-1)?.billing_registered_name??null;
    return {legalEntity:platform,billingEntity:billing};
  };
  const unitsByStore=new Map<string,Array<{rosterKey:string;legalEntity:string;billingEntity:string|null;latestVersion:string}>>();
  for(const [key,current] of currentByKey){
    if(!current.store_id)continue;
    const units=unitsByStore.get(current.store_id)??[];
    units.push({rosterKey:key,...namesFor(key,currentMonth,current),latestVersion:latestByKey.get(key)?.version??current.version});
    unitsByStore.set(current.store_id,units);
  }
  for(const [key,latest] of latestByKey){
    if(currentByKey.has(key)||!latest.store_id)continue;
    const units=unitsByStore.get(latest.store_id)??[];
    units.push({rosterKey:key,...namesFor(key,latest.effective_month.slice(0,7),latest),latestVersion:latest.version});
    unitsByStore.set(latest.store_id,units);
  }
  const tenantStores=tenantStoreRows.filter(store=>canonicalStoreId(store.id)===store.id).map(store=>{
    const units=unitsByStore.get(store.id)??[];
    const {project_id,store_projects,...identity}=store;
    return {...identity,projectId:project_id??null,projectVersion:store_projects?.version??"0",serviceStatus:store.service_status,serviceStatusVersion:store.service_status_version,name:store.display_name??store.name,...storeDetails(directory,store.id),...(billingPending.has(store.id)?{billingSetupPending:true}:{}),...(accountReadable?{accountUnit:units.length===1?units[0]:null,accountUnitCount:units.length}:{})};
  });
  users.sort((a, b) => a.email.localeCompare(b.email));
  tenantStores.sort((a, b) => a.name.localeCompare(b.name));
  const ids = users.map(user => user.id);
  const [moduleRows, storeRows] = await Promise.all([
    readUserAccessRows<{id:string;user_id:number;module_id:string;enabled:boolean;additive_grant:boolean;exclude_inherited:boolean}>(
      "user_module_permissions?select=id::text,user_id,module_id,enabled,additive_grant,exclude_inherited", ids,
    ),
    readUserAccessRows<{id:string;user_id:number;store_id:string}>(
      "user_store_access?select=id::text,user_id,store_id&enabled=eq.true", ids,
    ),
  ]);
  const configured = new Map(tenantModules.map(row => [row.module_id, row.enabled]));
  configured.set(OVERVIEW_VOUCHER_PERFORMANCE_PERMISSION.id,auth.voucherPerformanceDefault);
  const canConfigureVoucherPerformance = auth.isSuperAdmin && supportsVoucherPermissionSettings(auth.member);
  const defaultIds = canConfigureVoucherPerformance ? [...CLIENT_DEFAULT_MODULE_IDS, OVERVIEW_VOUCHER_PERFORMANCE_PERMISSION.id] : CLIENT_DEFAULT_MODULE_IDS;
  const clientDefaults = defaultIds.filter(id => isClientDefaultEnabled(id, configured));
  const allowedStores=tenantStores.filter(store=>auth.storeIds.includes(store.id));
  const exposedUsers=users.flatMap(user=>{
    const rows=moduleRows.filter(row=>row.user_id===user.id);
    const delegated=user.can_manage_permissions===true;
    const storeIds=user.store_access_mode==="selected"?[...new Set(storeRows.filter(row=>row.user_id===user.id).map(row=>canonicalStoreId(row.store_id)))].filter(id=>tenantStores.some(store=>store.id===id)):tenantStores.map(store=>store.id);
    const enabledModules=effectivePermissionModules(user,tenantModules,rows,auth.voucherPerformanceDefault);
    const editable=manageablePermissionUser(auth,user,storeIds,delegated)
      && (auth.isSuperAdmin||enabledModules.every(id=>auth.grantableModules.includes(id)));
    if(!auth.isSuperAdmin&&!editable)return [];
    return [{id:user.id,email:user.email,displayName:user.display_name??"",role:user.role,active:user.active,
      moduleAccessMode:user.module_access_mode,storeAccessMode:user.store_access_mode,createdAt:user.created_at,
      enabledModules,storeIds,canManagePermissions:user.role==="superadmin"||delegated,editable,
      hasExplicitStoreHealth:rows.some(row=>row.module_id==="health"&&row.enabled&&row.additive_grant),
      canOpenDashboardUpload:user.role==="manager"&&user.can_open_dashboard_upload===true,
      canViewNotificationCenter:user.can_view_notification_center,
      ...(canConfigureVoucherPerformance ? {voucherPerformanceOverride:explicitVoucherPermission(user.can_view_voucher_performance,user.voucher_performance_override)} : {}),
      permissionsVersion:user.permissions_version}];
  });
  return{stores:allowedStores,accountRegisteredNamesAvailable:accountReadable&&registeredNamesAvailable===true,accountSettingsAvailable:accountReadable&&accountStatus.available&&storeSetupAvailable===true,
    clientDefaults,users:exposedUsers,access:{isSuperAdmin:auth.isSuperAdmin,canManageStores:true,
      canRegisterStorefronts:auth.isSuperAdmin||auth.member.role==="manager",canManageDefaults:auth.isSuperAdmin,grantableModules:auth.grantableModules,
      canConfigureVoucherPerformance}};
}

export async function GET(){
  try{const auth=await permissionManagement();if("error"in auth)return auth.error;return Response.json(await portalUsers(auth),{headers});}
  catch(error){return permissionSaveError(error);}
}

export async function POST(request:Request){
  try{
    const auth=await permissionManagement(request);if("error"in auth)return auth.error;
    const body=await request.json().catch(()=>null)as{email?:string;displayName?:string;role?:Role}|null;
    const email=typeof body?.email==="string"?body.email.trim().toLowerCase():"";
    const role=body?.role??"customer";
    if(!email||email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return Response.json({error:"Enter a valid email address"},{status:400});
    if(!["customer","manager","superadmin"].includes(role)||!auth.isSuperAdmin&&role!=="customer")return Response.json({error:"Role is outside your authorized access"},{status:403});
    if(body?.displayName!==undefined&&(typeof body.displayName!=="string"||body.displayName.length>120))return Response.json({error:"Enter a display name of up to 120 characters"},{status:400});
    const existing=await supabaseRest<Member[]>(`customer_users?select=*&email=eq.${encodeURIComponent(email)}&limit=1`);
    if(existing.length)return Response.json({error:"This email already has portal access. Manage its existing account."},{status:409});
    // Create login first. An auth failure must never delete a portal or business record.
    const{url,secret}=supabaseConfig();
    const authResponse=await fetch(`${url}/auth/v1/admin/users`,{method:"POST",headers:{apikey:secret,Authorization:`Bearer ${secret}`,"Content-Type":"application/json"},body:JSON.stringify({email,password:randomBytes(32).toString("base64url"),email_confirm:true}),cache:"no-store"});
    if(!authResponse.ok&&authResponse.status!==422)return Response.json({error:"Unable to create login account. Please try again."},{status:502});
    await supabaseRest("customer_users",{method:"POST",headers:{Prefer:"return=minimal"},body:JSON.stringify({email,display_name:body?.displayName?.trim()||null,tenant_id:auth.member.tenant_id,role,active:true,...(!auth.isSuperAdmin?{module_access_mode:"custom",store_access_mode:"selected"}:{})})});
    return Response.json(await portalUsers(auth),{status:201,headers});
  }catch(error){return permissionSaveError(error);}
}

export async function PATCH(request:Request){
  try{
    const auth=await permissionManagement(request);if("error"in auth)return auth.error;
    const raw=await request.text();if(raw.length>40000)return Response.json({error:"Permission update is too large"},{status:400});
    let body:Record<string,unknown>;try{body=JSON.parse(raw);}catch{return Response.json({error:"Invalid permission update"},{status:400});}
    if(!body||typeof body!=="object"||Array.isArray(body)||!Number.isSafeInteger(body.id)||Number(body.id)<1)return Response.json({error:"User ID is required"},{status:400});
    const changesOverview = "overviewSections" in body;
    if (changesOverview) {
      if (!auth.isSuperAdmin) return Response.json({error:"Super Admin access required"},{status:403,headers});
      const sections = body.overviewSections;
      const sectionIds: string[] = [...OVERVIEW_SECTION_MODULES.map(section => section.id), "notificationCenter"];
      if (supportsVoucherPermissionSettings(auth.member)) sectionIds.push("voucherPerformance");
      if (!sections || typeof sections !== "object" || Array.isArray(sections) || !Object.keys(sections).length ||
        Object.entries(sections).some(([id,enabled]) => !sectionIds.includes(id) ||
          (typeof enabled !== "boolean" && !(id === "voucherPerformance" && enabled === "default")))) {
        return Response.json({error:"Select valid Overview sections"},{status:400,headers});
      }
    }
    const changesShortcut="canOpenDashboardUpload" in body;
    if (changesShortcut&&!auth.isSuperAdmin) return Response.json({error:"Super Admin access required"},{status:403});
    if (changesShortcut&&(typeof body.canOpenDashboardUpload!=="boolean"||body.role!=="manager"))
      return Response.json({error:"Dashboard Upload access can only be assigned to a Manager"},{status:400});
    if ("storeHealthAccess" in body) {
      if (!auth.isSuperAdmin) return Response.json({error:"Super Admin access required"},{status:403});
      if (typeof body.storeHealthAccess !== "boolean" || body.role === "superadmin")
        return Response.json({error:"Store Health access requires a valid user and selection"},{status:400});
    }
    const allowed=["displayName","role","active","moduleAccessMode","enabledModules","storeAccessMode","storeIds","canManagePermissions","expectedVersion","requestId","storeHealthAccess"];
    const payload=Object.fromEntries(allowed.filter(key=>key in body).map(key=>[key,body[key]]));
    if(!auth.isSuperAdmin){payload.role??="customer";payload.canManagePermissions??=false;}
    if(payload.role==="customer"&&payload.moduleAccessMode==="custom"&&Array.isArray(payload.enabledModules)&&payload.enabledModules.includes("live_calendar")&&(payload.storeAccessMode!=="selected"||!Array.isArray(payload.storeIds)||payload.storeIds.length===0))
      return Response.json({error:"Select the customer's authorized stores before enabling Live Calendar"},{status:400});
    const rpc=changesOverview ? "rpc/save_user_access_with_overview_sections"
      : changesShortcut ? "rpc/save_user_access_with_dashboard_upload" : "rpc/save_user_access";
    await supabaseRest(rpc,{method:"POST",body:JSON.stringify({
      p_tenant:auth.member.tenant_id,p_actor:auth.actor,p_target_id:body.id,p_payload:payload,
      ...(changesOverview ? {p_sections:body.overviewSections,p_dashboard_upload:changesShortcut ? body.canOpenDashboardUpload : null}
        : changesShortcut ? {p_enabled:body.canOpenDashboardUpload} : {}),
    })});
    return Response.json(await portalUsers(auth),{headers});
  }catch(error){return permissionSaveError(error);}
}
