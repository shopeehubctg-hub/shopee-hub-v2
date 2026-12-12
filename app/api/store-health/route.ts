import {getChatGPTUser} from '../../chatgpt-auth';
import {supabaseRest} from '../../supabase-rest';
import {assertDeploymentIsolation} from '../../deployment-isolation';
import {restStoreAccessIds} from '../../store-access';
import owner from '../../account-roster-data.json';
import {canonicalStoreId} from '../../live-calendar-model';
import {sourceStoreResolver,type SourceStore} from '../../source-store-mapping';
import {buildStoreHealth,type HealthSourceRow} from '../../store-health-model';
import {detailStoreHealth,summarizeStoreHealth} from '../../overview-store-health-model';
import {malaysiaDate} from '../../account-ledger';
export const dynamic='force-dynamic';
const headers={'Cache-Control':'private, no-store'};
async function bounded<T>(path:string,max:number){const rows:T[]=[];for(let offset=0;offset<max;offset+=500){const page=await supabaseRest<T[]>(`${path}&limit=500&offset=${offset}`);rows.push(...page);if(page.length<500)return rows;}throw Error('Source read limit reached');}
export async function GET(request:Request){
 try{
  // Fail closed when the deployment target and Supabase project do not match.
  // Both isolated Staging and Production are valid read environments.
  assertDeploymentIsolation();
  const actor=await getChatGPTUser();if(!actor)return Response.json({error:'Authentication required'},{status:401,headers});
  const [member]=await supabaseRest<Array<{id:number;tenant_id:string;role:string;active:boolean}>>(`customer_users?select=id,tenant_id,role,active&email=eq.${encodeURIComponent(actor.email.toLowerCase())}&limit=1`);
  if(!member?.active||member.tenant_id!==owner.tenantId)return Response.json({error:'Store Health access is unavailable.'},{status:403,headers});
  const [tenant]=await supabaseRest<Array<{active:boolean}>>(`tenants?select=active&id=eq.${encodeURIComponent(member.tenant_id)}&limit=1`);if(!tenant?.active)return Response.json({error:'Active tenant access required'},{status:403,headers});
  const params = new URL(request.url).searchParams;
  const overview = params.get('view') === 'overview';
  const details = overview && params.get('details') === '1';
  const userId = member.id;
  if (member.role !== 'superadmin') {
    const modules = await supabaseRest<string[]>('rpc/permission_effective_modules', {
      method:'POST',body:JSON.stringify({p_tenant:member.tenant_id,p_user_id:userId}),
    });
    if (!modules.includes('health') || (overview && !details && !modules.includes('overview'))) {
      return Response.json({error:'Store Health access is unavailable.'},{status:403,headers});
    }
  }
  const allowed = await restStoreAccessIds(member);
  const selectedStoreId=canonicalStoreId(params.get('storeId')??'all');
  if(selectedStoreId!=='all'&&!allowed.has(selectedStoreId))return Response.json({error:'Store access denied'},{status:403,headers});
  const today=malaysiaDate();
  const empty = {stores:[],selectedStoreId,latestCheckDate:null};
  if (!allowed.size && !overview) return Response.json(empty,{headers});
  if (!allowed.size) {
    const summary=summarizeStoreHealth(empty,allowed,today);
    return Response.json(details?detailStoreHealth(summary,empty,new Map()):summary,{headers});
  }
  const registry=await bounded<SourceStore&{service_status?:string}>(`stores?select=id,tenant_id,name,display_name,bigseller_name,platform${overview?',service_status':''}&order=id.asc`,5000);
  const eligible = new Map(overview ? registry.filter(store =>
    store.tenant_id === member.tenant_id && store.service_status === 'active'
    && canonicalStoreId(store.id) === store.id && /^Shopee(?:\s|$)/i.test(store.platform)
    && allowed.has(store.id) && (selectedStoreId === 'all' || selectedStoreId === store.id)
  ).map(store=>[store.id,store.display_name??store.name]) : []);
  const scoped = overview ? new Set(eligible.keys()) : allowed;
  function report(health: ReturnType<typeof buildStoreHealth>) {
    if (!overview) return Response.json(health,{headers});
    const summary=summarizeStoreHealth(health,scoped,today);
    return Response.json(details?detailStoreHealth(summary,health,eligible):summary,{headers});
  }
  if (overview && !scoped.size) return report(empty);
  const [latest]=await supabaseRest<Array<{check_date:string}>>(`store_health_snapshots?select=check_date&platform=eq.Shopee&check_date=lte.${today}&order=check_date.desc&limit=1`);
  if(!latest)return report(empty);
  if(!/^20\d{2}-\d{2}-\d{2}$/.test(latest.check_date))throw Error('Invalid check date');
  const directory=await bounded<{store_id:string;store_name:string;tenant_id:string}>(`link_directory_stores?select=store_id,store_name,tenant_id&order=store_id.asc`,5000);
  // Show one current daily snapshot, never silently revive an older missing store check.
  const rows=await bounded<HealthSourceRow>(`store_health_snapshots?select=check_date,store_name,platform,penalty_points,nfr,lsr,fhr,response_rate,rating,failing,created_at&platform=eq.Shopee&check_date=eq.${latest.check_date}&order=created_at.desc,id.asc`,5000);
  return report(buildStoreHealth(rows,sourceStoreResolver(member.tenant_id,registry,directory),scoped,today,selectedStoreId));
 }catch{return Response.json({error:'Unable to load Store Health. Please try again.'},{status:503,headers});}
}
