import { and, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "../../../db";
import { customerUsers, stores, tenants } from "../../../db/schema";
import { getChatGPTUser } from "../../chatgpt-auth";
import { deploymentTarget } from "../../deployment-isolation";
import { canAccessModule } from "../../module-access";
import { dbStoreAccessIds } from "../../store-access";

export const dynamic = "force-dynamic";
const json = (body: unknown, status = 200) => Response.json(body,{status,headers:{"Cache-Control":"private, no-store"}});

async function context() {
  if (deploymentTarget() !== "staging") return json({error:"Settings unavailable."},404);
  const actor = await getChatGPTUser();
  if (!actor) return json({error:"Authentication required."},401);
  const db = await getDb();
  const [member] = await db.select({
    id:customerUsers.id, tenantId:customerUsers.tenantId, role:customerUsers.role,
    active:customerUsers.active, moduleAccessMode:customerUsers.moduleAccessMode, permissionsVersion:customerUsers.permissionsVersion,
  }).from(customerUsers)
    .innerJoin(tenants,and(eq(tenants.id,customerUsers.tenantId),eq(tenants.active,true)))
    .where(and(eq(customerUsers.email,actor.email.toLowerCase()),eq(customerUsers.active,true))).limit(1);
  if (member?.role !== "superadmin" || !await canAccessModule(db,member,"protection")) return json({error:"Trademark settings access denied."},403);
  const [granted, shopRows] = await Promise.all([
    dbStoreAccessIds(db,member),
    db.select({id:stores.id,name:stores.name,displayName:stores.displayName}).from(stores).where(and(
      eq(stores.tenantId,member.tenantId),eq(stores.serviceStatus,"active"),inArray(stores.platform,["Shopee","Shopee MY"]),
    )).orderBy(stores.name),
  ]);
  const eligible = shopRows.filter(shop=>granted.has(shop.id)).map(shop=>({id:shop.id,name:shop.displayName ?? shop.name}));
  return {db,member,eligible};
}

export async function GET() {
  try {
    const access = await context();
    if (access instanceof Response) return access;
    const {db,member,eligible} = access;
    const rows = await db.execute<{key:string;number:string;mark:string;expiresOn:string|null;storeIds:string[]}>(sql`
      with latest as (
        select distinct on (trademark_id_key) trademark_id_key, trademark_id, trademark, expiry_date
        from private.trademark_registrations where tenant_id=${member.tenantId} and jurisdiction='MY'
        order by trademark_id_key, version desc
      )
      select r.trademark_id_key as key, r.trademark_id as number, r.trademark as mark, r.expiry_date::text as "expiresOn",
        coalesce(array_agg(a.store_id order by a.store_id) filter(where a.store_id is not null),'{}') as "storeIds"
      from latest r left join private.trademark_store_assignments a
        on a.tenant_id=${member.tenantId} and a.jurisdiction='MY' and a.trademark_id_key=r.trademark_id_key
      group by r.trademark_id_key,r.trademark_id,r.trademark,r.expiry_date order by r.trademark,r.trademark_id
    `);
    const allowed = new Set(eligible.map(store=>store.id));
    return json({trademarks:Array.from(rows,row=>({...row,storeIds:row.storeIds.filter(id=>allowed.has(id))})),stores:eligible});
  } catch {
    return json({error:"Trademark settings could not load."},503);
  }
}

export async function POST(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin) return json({error:"Invalid request origin."},403);
  try {
    const access = await context();
    if (access instanceof Response) return access;
    const {db,member,eligible} = access;
    const input: unknown = await request.json().catch(()=>null);
    if (!input || typeof input !== "object" || !("registrationKey" in input) || !("storeIds" in input)
      || typeof input.registrationKey !== "string" || !/^[A-Z0-9][A-Z0-9 -]{0,39}$/.test(input.registrationKey)
      || !Array.isArray(input.storeIds) || !input.storeIds.length || input.storeIds.length>100
      || !input.storeIds.every((id: unknown)=>typeof id==="string" && id.length>0 && id.length<=200)) {
      return json({error:"Choose a registration and at least one store."},400);
    }
    const ids = [...new Set<string>(input.storeIds)].sort();
    const allowed = new Set(eligible.map(store=>store.id));
    if (ids.some(id=>!allowed.has(id))) return json({error:"One or more stores are outside your access."},403);

    const requested = sql.join(ids.map(id=>sql`${id}`),sql`, `);
    const [result] = await db.execute<{actor_allowed:boolean;registration_found:boolean;eligible_count:number}>(sql`
      with actor as materialized (
        select u.id,u.tenant_id from public.customer_users u
        join public.tenants t on t.id=u.tenant_id and t.active
        where u.id=${member.id} and u.tenant_id=${member.tenantId} and u.active and u.role='superadmin'
          and u.permissions_version=${member.permissionsVersion}
          and 'protection'=any(public.permission_effective_modules(u.tenant_id,u.id))
        for share of u,t
      ), registration as (
        select tenant_id,jurisdiction,trademark_id_key,version
        from private.trademark_registrations where tenant_id=${member.tenantId} and jurisdiction='MY'
          and trademark_id_key=${input.registrationKey}
        order by version desc limit 1
      ), targets as (
        select s.id from public.stores s join actor a on a.tenant_id=s.tenant_id
        where s.id in (${requested}) and s.service_status='active' and s.platform in ('Shopee','Shopee MY')
          and s.id = any(public.permission_effective_stores(a.tenant_id,a.id))
      ), saved as (
        insert into private.trademark_store_assignments
          (tenant_id,jurisdiction,trademark_id_key,registration_version,store_id,assigned_by)
        select r.tenant_id,r.jurisdiction,r.trademark_id_key,r.version,t.id,a.id
        from registration r join actor a on a.tenant_id=r.tenant_id cross join targets t
        where (select count(*) from targets)=${ids.length}
        order by t.id on conflict (tenant_id,jurisdiction,trademark_id_key,store_id) do nothing
      )
      select exists(select 1 from actor) as actor_allowed,
        exists(select 1 from registration) as registration_found,(select count(*)::int from targets) as eligible_count
    `);
    if (!result?.actor_allowed) return json({error:"Trademark settings access changed. Reload and try again."},403);
    if (!result.registration_found) return json({error:"Registration not found."},404);
    if (result.eligible_count!==ids.length) return json({error:"Store access changed. Reload and try again."},409);
    return json({saved:true});
  } catch {
    return json({error:"Trademark assignment could not be saved."},503);
  }
}
