import {getChatGPTUser} from '../../chatgpt-auth';
import {samePermissionOrigin} from '../../permission-management';
import {ALL_PERMISSION_IDS,PORTAL_MODULES,OVERVIEW_LEADERBOARD_PERMISSION,OVERVIEW_STORE_SALES_PERMISSION,OVERVIEW_PAYMENT_GATEWAY_PERMISSION,OVERVIEW_VOUCHER_PERFORMANCE_PERMISSION} from '../../module-permissions';
import {deploymentTarget} from '../../deployment-isolation';
import {supabaseRest} from '../../supabase-rest';

export const dynamic='force-dynamic';
const labels=new Map<string,string>([...PORTAL_MODULES,OVERVIEW_LEADERBOARD_PERMISSION,OVERVIEW_STORE_SALES_PERMISSION,OVERVIEW_PAYMENT_GATEWAY_PERMISSION,OVERVIEW_VOUCHER_PERFORMANCE_PERMISSION].map(item=>[item.id,item.label]));
async function member(){const actor=await getChatGPTUser();if(!actor)return null;const [row]=await supabaseRest<Array<{id:number;tenant_id:string;active:boolean}>>(`customer_users?select=id,tenant_id,active&email=eq.${encodeURIComponent(actor.email.toLowerCase())}&limit=1`);if(!row?.active)return null;const [tenant]=await supabaseRest<Array<{active:boolean}>>(`tenants?select=active&id=eq.${encodeURIComponent(row.tenant_id)}&limit=1`);return tenant?.active?row:null;}
export async function GET(){
  const current=await member();
  if(!current)return Response.json({error:'Authentication required'},{status:401});
  const rows=await supabaseRest<Array<{id:number;module_id:string;granted_at:string}>>(`feature_grant_notifications?select=id,module_id,granted_at&tenant_id=eq.${encodeURIComponent(current.tenant_id)}&user_id=eq.${current.id}&acknowledged_at=is.null&order=granted_at.asc,id.asc&limit=20`);
  const voucherModule = OVERVIEW_VOUCHER_PERFORMANCE_PERMISSION.id;
  const scopedModules = new Set(['health', voucherModule]);
  const effective = rows.some(row=>scopedModules.has(row.module_id)) ?
    await supabaseRest<string[]>('rpc/permission_effective_modules',{
      method:'POST',body:JSON.stringify({p_tenant:current.tenant_id,p_user_id:current.id}),
    }) : [];
  return Response.json({features:rows.filter(row=>ALL_PERMISSION_IDS.includes(row.module_id as never)
    &&row.module_id!=='overview_leaderboard_all_stores'&&(!scopedModules.has(row.module_id)||effective.includes(row.module_id))
    &&(row.module_id!==voucherModule||deploymentTarget()==='staging'))
    .map(row=>({id:row.id,moduleId:row.module_id,label:labels.get(row.module_id)??row.module_id,grantedAt:row.granted_at}))},{headers:{'Cache-Control':'private, no-store'}});
}
export async function PATCH(request:Request){if(!samePermissionOrigin(request))return Response.json({error:'Reload the dashboard before continuing'},{status:403});const current=await member();if(!current)return Response.json({error:'Authentication required'},{status:401});const body=await request.json().catch(()=>null)as{ids?:unknown}|null;if(!Array.isArray(body?.ids)||body.ids.length<1||body.ids.length>20||!body.ids.every(id=>Number.isSafeInteger(id)&&Number(id)>0))return Response.json({error:'Choose valid notifications'},{status:400});const result=await supabaseRest<{acknowledged:number}>('rpc/ack_feature_grant_notifications',{method:'POST',body:JSON.stringify({p_tenant:current.tenant_id,p_user_id:current.id,p_ids:body.ids})});return Response.json(result,{headers:{'Cache-Control':'private, no-store'}});}
