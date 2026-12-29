import { createHash } from "node:crypto";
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
    const rows = await db.execute<{key:string;number:string;mark:string;expiresOn:string|null;storeIds:string[];revision:string}>(sql`
      with latest as (
        select distinct on (trademark_id_key) trademark_id_key, trademark_id, trademark, expiry_date
        from private.trademark_registrations where tenant_id=${member.tenantId} and jurisdiction='MY'
        order by trademark_id_key, version desc
      )
      select r.trademark_id_key as key, r.trademark_id as number, r.trademark as mark, r.expiry_date::text as "expiresOn",
        coalesce((select array_agg(a.store_id order by a.store_id)
          from private.active_trademark_store_assignments a where a.tenant_id=${member.tenantId}
          and a.jurisdiction='MY' and a.trademark_id_key=r.trademark_id_key),'{}') as "storeIds",
        coalesce((select max(e.id) from private.trademark_store_assignment_events e where e.tenant_id=${member.tenantId}
          and e.jurisdiction='MY' and e.trademark_id_key=r.trademark_id_key),0)::text as revision
      from latest r order by r.trademark,r.trademark_id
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
    if (!input || typeof input !== "object" || !("registrationKey" in input) || !("changes" in input)
      || !("expectedRevision" in input) || !("requestId" in input)
      || typeof input.registrationKey !== "string" || !/^[A-Z0-9][A-Z0-9 -]{0,39}$/.test(input.registrationKey)
      || typeof input.expectedRevision !== "string" || !/^\d{1,19}$/.test(input.expectedRevision)
      || typeof input.requestId !== "string" || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(input.requestId)
      || !Array.isArray(input.changes) || !input.changes.length || input.changes.length>100
      || !input.changes.every((change: unknown) => change && typeof change==="object"
        && "storeId" in change && typeof change.storeId==="string" && change.storeId.length>0 && change.storeId.length<=200
        && "active" in change && typeof change.active==="boolean")) {
      return json({error:"Choose a registration and change at least one store."},400);
    }
    const {registrationKey,expectedRevision,requestId}=input;
    const changes = (input.changes as {storeId:string;active:boolean}[])
      .map(({storeId,active})=>({storeId,active})).sort((a,b)=>a.storeId.localeCompare(b.storeId));
    const ids = changes.map(change=>change.storeId);
    if(new Set(ids).size!==ids.length) return json({error:"Each store must appear once."},400);
    const allowed = new Set(eligible.map(store=>store.id));
    if (ids.some(id=>!allowed.has(id))) return json({error:"One or more stores are outside your access."},403);

    const requestHash = createHash("sha256").update(JSON.stringify([member.id,expectedRevision,changes])).digest("hex");
    const requested = sql.join(ids.map(id=>sql`${id}`),sql`, `);
    return await db.transaction(async tx=>{
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('trademark-store-assignments'),hashtext(${JSON.stringify([member.tenantId,registrationKey])}))`);
      const [actor] = await tx.execute<{id:number}>(sql`
        select u.id from public.customer_users u
        join public.tenants t on t.id=u.tenant_id and t.active
        where u.id=${member.id} and u.tenant_id=${member.tenantId} and u.active and u.role='superadmin'
          and u.permissions_version=${member.permissionsVersion}
          and 'protection'=any(public.permission_effective_modules(u.tenant_id,u.id))
        for share of u,t
      `);
      if(!actor) return json({error:"Trademark settings access changed. Reload and try again."},403);
      const targets = await tx.execute<{id:string}>(sql`
        select s.id from public.stores s where s.tenant_id=${member.tenantId}
          and s.id in (${requested}) and s.service_status='active' and s.platform in ('Shopee','Shopee MY')
          and s.id=any(public.permission_effective_stores(${member.tenantId},${member.id}))
        order by s.id for share of s
      `);
      if(targets.length!==ids.length) return json({error:"Store access changed. Reload and try again."},409);
      const scoped = sql`tenant_id=${member.tenantId} and jurisdiction='MY' and trademark_id_key=${registrationKey}`;
      const [prior] = await tx.execute<{request_hash:string}>(sql`
        select request_hash from private.trademark_store_assignment_events
        where ${scoped} and request_id=${requestId}::uuid limit 1
      `);
      if(prior) return prior.request_hash===requestHash ? json({saved:true})
        : json({error:"This request was already used for different changes."},409);
      const [registration] = await tx.execute<{version:number}>(sql`
        select version from private.trademark_registrations where ${scoped} order by version desc limit 1
      `);
      if(!registration) return json({error:"Registration not found."},404);
      const [current] = await tx.execute<{revision:string}>(sql`
        select coalesce(max(id),0)::text as revision from private.trademark_store_assignment_events where ${scoped}
      `);
      if(current?.revision!==expectedRevision) return json({error:"Mappings changed. Reopen Settings and try again."},409);
      const existing = new Set((await tx.execute<{store_id:string}>(sql`
        select store_id from private.trademark_store_assignments where ${scoped} and store_id in (${requested})
      `)).map(edge=>edge.store_id));
      if(changes.some(change=>!change.active&&!existing.has(change.storeId))) {
        return json({error:"One or more stores are no longer mapped. Reopen Settings."},409);
      }
      const newEdges = changes.filter(change=>change.active&&!existing.has(change.storeId));
      if(newEdges.length) await tx.execute(sql`
        insert into private.trademark_store_assignments
          (tenant_id,jurisdiction,trademark_id_key,registration_version,store_id,assigned_by)
        values ${sql.join(newEdges.map(change=>sql`(${member.tenantId},'MY',${registrationKey},${registration.version},${change.storeId},${member.id})`),sql`, `)}
      `);
      await tx.execute(sql`
        insert into private.trademark_store_assignment_events
          (tenant_id,jurisdiction,trademark_id_key,registration_version,store_id,active,actor_id,request_id,request_hash)
        values ${sql.join(changes.map(change=>sql`(${member.tenantId},'MY',${registrationKey},${registration.version},${change.storeId},${change.active},${member.id},${requestId}::uuid,${requestHash})`),sql`, `)}
      `);
      return json({saved:true});
    });
  } catch {
    return json({error:"Trademark assignment could not be saved."},503);
  }
}
