import "server-only";
import {restStoreAccessIds} from "./store-access";

import { getChatGPTUser } from "./chatgpt-auth";
import { effectiveAccessIds, explicitVoucherPermission, OVERVIEW_VOUCHER_PERFORMANCE_PERMISSION, type PortalModuleId } from "./module-permissions";
import { deploymentTarget } from "./deployment-isolation";
import { supabaseRest } from "./supabase-rest";

// An explicit administrative capability, never a role default or client module.
export type PermissionMember = {
  id: number; email: string; display_name: string | null; tenant_id: string;
  role: "customer" | "manager" | "superadmin"; active: boolean;
  module_access_mode: "role_default" | "custom"; store_access_mode: "all" | "selected";
  created_at: string; can_manage_permissions: boolean; can_view_voucher_performance?: boolean; voucher_performance_override?: boolean|null;
};
export type PermissionContext = {
  member: PermissionMember; actor: string; isSuperAdmin: boolean;
  grantableModules: PortalModuleId[]; storeIds: string[];
  voucherPerformanceDefault: boolean;
};

export function samePermissionOrigin(request: Request) {
  return request.headers.get("sec-fetch-site") !== "cross-site"
    && request.headers.get("origin") === new URL(request.url).origin;
}

export function supportsVoucherPermissionSettings(member: PermissionMember) {
  return deploymentTarget() !== "local" && Object.hasOwn(member, "voucher_performance_override");
}

export function effectivePermissionModules(member: Pick<PermissionMember, "role" | "module_access_mode" | "can_view_voucher_performance" | "voucher_performance_override">,
  tenantRows: Array<{module_id: string; enabled: boolean}>, userRows: Array<{module_id: string; enabled: boolean; additive_grant?: boolean; exclude_inherited?: boolean}>,
  voucherPerformanceDefault = false) {
  const configured = new Map(tenantRows.map(row=>[row.module_id,row.enabled]));
  configured.set(OVERVIEW_VOUCHER_PERFORMANCE_PERMISSION.id,voucherPerformanceDefault);
  return effectiveAccessIds(member.role,member.module_access_mode,configured,new Set(userRows.filter(row=>row.enabled&&!row.additive_grant).map(row=>row.module_id)),new Set(userRows.filter(row=>row.enabled&&row.additive_grant).map(row=>row.module_id)),explicitVoucherPermission(member.can_view_voucher_performance,member.voucher_performance_override));
}

export async function permissionManagement(request?: Request): Promise<PermissionContext | {error: Response}> {
  if (request && !samePermissionOrigin(request)) return {error: Response.json({error: "Reload Permission Settings before saving"}, {status: 403})};
  const user = await getChatGPTUser();
  if (!user) return {error: Response.json({error: "Authentication required"}, {status: 401})};
  const actor = user.email.toLowerCase();
  const [member] = await supabaseRest<PermissionMember[]>(`customer_users?select=*&email=eq.${encodeURIComponent(actor)}&limit=1`);
  if (!member?.active) return {error: Response.json({error: "Permission Settings access required"}, {status: 403})};
  const [tenants, userRows, tenantRows, storeIds] = await Promise.all([
    supabaseRest<Array<{active: boolean; voucher_performance_default?: boolean}>>(`tenants?select=${supportsVoucherPermissionSettings(member) ? "active,voucher_performance_default" : "active"}&id=eq.${encodeURIComponent(member.tenant_id)}&limit=1`),
    supabaseRest<Array<{module_id: string; enabled: boolean; additive_grant:boolean;exclude_inherited:boolean}>>(`user_module_permissions?select=module_id,enabled,additive_grant,exclude_inherited&user_id=eq.${member.id}`),
    supabaseRest<Array<{module_id: string; enabled: boolean}>>(`tenant_module_permissions?select=module_id,enabled&tenant_id=eq.${encodeURIComponent(member.tenant_id)}`),
    restStoreAccessIds(member),
  ]);
  const isSuperAdmin = member.role === "superadmin";
  if (!tenants[0]?.active || !isSuperAdmin && member.can_manage_permissions !== true)
    return {error: Response.json({error: "Permission Settings access required"}, {status: 403})};

  const voucherPerformanceDefault=tenants[0].voucher_performance_default === true;
  return {member, actor, isSuperAdmin, storeIds:[...storeIds], voucherPerformanceDefault,
    grantableModules: effectivePermissionModules(member, tenantRows, userRows, voucherPerformanceDefault)} satisfies PermissionContext;
}

export function manageablePermissionUser(auth: PermissionContext, target: PermissionMember, targetStores: string[], delegated: boolean) {
  return auth.isSuperAdmin || target.role === "customer" && target.id !== auth.member.id && !delegated
    && (target.store_access_mode !== "all" || auth.member.store_access_mode === "all")
    && targetStores.every(id => auth.storeIds.includes(id));
}

export function permissionSaveError(error: unknown) {
  const message = error instanceof Error ? error.message : "";
  if(/STORE_SERVICE_INACTIVE|STORE_ACCESS_REGRANT_REQUIRED/.test(message))return Response.json({error:"This store is inactive or requires explicit access approval. Refresh the store selection."},{status:409});
  if (/PERMISSION_OVERVIEW_GRANT_FIRST/.test(message)) return Response.json({error:"Save Overview access first, then grant its sections."}, {status:400});
  if (/PERMISSION_NOTIFICATION_MANAGER_FIRST/.test(message)) return Response.json({error:"Save the Manager role first, then grant Notification Center."}, {status:400});
  if (/PERMISSION_OVERVIEW_REQUIRED/.test(message)) return Response.json({error:"Enable Overview before granting Store Health."}, {status:400});
  if (/PERMISSION_INHERITED_HEALTH/.test(message)) return Response.json({error:"Ask a Super Admin to edit this user’s inherited Store Health access."}, {status:403});
  if (/PERMISSION_ACCESS_DENIED|PERMISSION_SCOPE|PERMISSION_PROTECTED/.test(message)) return Response.json({error: "This change is outside your authorized access. Refresh Permission Settings."}, {status: 403});
  if (/PERMISSION_VERSION|PERMISSION_REQUEST_CONFLICT/.test(message)) return Response.json({error: "This user changed. Refresh Permission Settings before saving."}, {status: 409});
  if (/PERMISSION_INVALID|PERMISSION_SELF/.test(message)) return Response.json({error: "Check the user, modules and store selection."}, {status: 400});
  return Response.json({error: "Unable to save permissions. No partial permission changes were saved. Please try again."}, {status: 503});
}
