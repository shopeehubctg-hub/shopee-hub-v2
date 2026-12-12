import { randomUUID } from "node:crypto";
import { permissionManagement, permissionSaveError } from "../../../permission-management";
import { CLIENT_DEFAULT_MODULE_IDS, isClientDefaultEnabled, type PortalModuleId } from "../../../module-permissions";
import { supabaseRest } from "../../../supabase-rest";

export const dynamic="force-dynamic";
async function requireSuperAdmin(request?:Request){const auth=await permissionManagement(request);if("error"in auth)return auth;if(!auth.isSuperAdmin)return{error:Response.json({error:"Super Admin access required"},{status:403})};return{membership:auth.member,user:{email:auth.actor}};}

export async function GET(){const auth=await requireSuperAdmin();if("error"in auth)return auth.error;const rows=await supabaseRest<Array<{module_id:string;enabled:boolean}>>(`tenant_module_permissions?select=module_id,enabled&tenant_id=eq.${encodeURIComponent(auth.membership.tenant_id)}`);const configured=new Map(rows.map(row=>[row.module_id,row.enabled]));return Response.json({enabledModules:CLIENT_DEFAULT_MODULE_IDS.filter(id=>isClientDefaultEnabled(id, configured))});}

export async function PATCH(request: Request) {
  try {
    const auth = await requireSuperAdmin(request);
    if ("error" in auth) return auth.error;
    const body = await request.json().catch(() => null) as {enabledModules?:unknown[];requestId?:unknown}|null;
    if (!body || !Array.isArray(body.enabledModules) || !body.enabledModules.every(id => CLIENT_DEFAULT_MODULE_IDS.includes(id as PortalModuleId)) ||
        (body.requestId !== undefined && (typeof body.requestId !== "string" ||
          !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(body.requestId)))) {
      return Response.json({error:"Choose valid client defaults."}, {status:400});
    }
    const ids = new Set(body.enabledModules);
    const result = await supabaseRest<{enabledModules:string[]}>("rpc/save_client_module_defaults", {
      method: "POST",
      body: JSON.stringify({
        p_tenant: auth.membership.tenant_id,
        p_actor: auth.user.email,
        p_enabled: CLIENT_DEFAULT_MODULE_IDS.filter(id => ids.has(id)),
        p_request_id: body.requestId ?? randomUUID(),
      }),
    });
    return Response.json(result);
  } catch (error) {
    return permissionSaveError(error);
  }
}
