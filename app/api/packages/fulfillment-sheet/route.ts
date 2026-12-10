import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { getDb } from "../../../../db";
import { customerUsers, packagePlatformSkus, packages, packageVersions, stores } from "../../../../db/schema";
import { getChatGPTUser } from "../../../chatgpt-auth";
import { canAccessModule, canAccessStore } from "../../../module-access";
import { buildKitRows, KitExportError } from "../../../package-kit-export";
import { canUsePackageUpdates, PACKAGE_UPDATE_ROLES } from "../../../package-updates-model";

export const dynamic="force-dynamic";

function fail(error:string,status:number) {
  return Response.json({error},{status,headers:{"Cache-Control":"private, no-store"}});
}

export async function POST(request:Request) {
  const user=await getChatGPTUser();
  if (!user) return fail("Authentication required.",401);
  try {
    return await createFulfillmentSheet(request, user.email.toLowerCase());
  } catch {
    return fail("Could not generate the fulfillment sheet. Please try again.", 503);
  }
}

async function createFulfillmentSheet(request: Request, email: string) {
  const db=await getDb();
  const [membership]=await db.select({tenantId:customerUsers.tenantId,role:customerUsers.role,active:customerUsers.active,moduleAccessMode:customerUsers.moduleAccessMode,storeAccessMode:customerUsers.storeAccessMode,id:customerUsers.id})
    .from(customerUsers).where(eq(customerUsers.email,email)).limit(1);
  
  if (!membership||!membership.active||!canUsePackageUpdates(membership.role)||!await canAccessModule(db,membership,"packages")) return fail("Manager or Super Admin access is required.",403);
  let input:unknown;
  try { input=await request.json(); } catch { return fail("Invalid request.",400); }
  if (!input||typeof input!=="object") return fail("Invalid request.",400);
  const body=input as {storeId?:unknown;packageIds?:unknown;expectedSignature?:unknown};
  const storeId=body.storeId;
  const packageIds=body.packageIds;
  if (typeof storeId!=="string"||!storeId||storeId==="all"||!Array.isArray(packageIds)||!packageIds.length||packageIds.length>100||packageIds.some(id=>typeof id!=="string"||!id)||new Set(packageIds).size!==packageIds.length) {
    return fail("Choose one store and 1–100 packages from that store.",400);
  }
  if (body.expectedSignature !== undefined && (typeof body.expectedSignature !== "string" || !/^[0-9a-f]{64}$/.test(body.expectedSignature))) {
    return fail("Preview the fulfillment sheet again before downloading.", 400);
  }
  const [store]=await db.select({id:stores.id}).from(stores).where(and(eq(stores.id,storeId),eq(stores.tenantId,membership.tenantId))).limit(1);
  
  if (!store||!await canAccessStore(db,membership,storeId)) return fail("Store access denied.",403);
  const selected=await db.select({id:packages.id,name:packages.name,status:packages.status}).from(packages)
    .where(and(eq(packages.tenantId,membership.tenantId),eq(packages.storeId,storeId),isNull(packages.deletedAt),inArray(packages.id,packageIds)));
  if (selected.length!==packageIds.length) return fail("One or more packages are no longer available in this store. Refresh the page.",409);
  if (selected.some(item=>["draft","review"].includes(item.status))) return fail("Draft and Review packages cannot be exported.",409);
  const versions=await db.select().from(packageVersions).where(inArray(packageVersions.packageId,packageIds)).orderBy(desc(packageVersions.version));
  const latest=new Map<string,typeof versions[number]>();
  for (const version of versions) if (!latest.has(version.packageId)) latest.set(version.packageId,version);
  if (selected.some(item=>latest.get(item.id)?.sheetSyncStatus!=="synced")) return fail("All selected packages must have their latest version synced before export. Refresh the page and retry.",409);
  const versionIds=selected.map(item=>latest.get(item.id)!.id);
  const platformRows=await db.select({versionId:packagePlatformSkus.versionId,platform:packagePlatformSkus.platform,packageSku:packagePlatformSkus.packageSku})
    .from(packagePlatformSkus).where(inArray(packagePlatformSkus.versionId,versionIds));
  try {
    const byId=new Map(selected.map(item=>[item.id,item]));
    const kitPackages=packageIds.map(id=>{
      const item=byId.get(id)!;
      const version=latest.get(id)!;
      return {id,name:item.name,components:version.components,platforms:platformRows.filter(platform=>platform.versionId===version.id)};
    });
    const rows=buildKitRows(kitPackages);
    const manifest = packageIds.map(id => ({ packageId: id, versionId: latest.get(id)!.id, version: latest.get(id)!.version }));
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify({ manifest, rows })));
    const signature=Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,"0")).join("");
    const preview = { packageCount: selected.length, rowCount: rows.length, signature };
    const privateHeaders = { "Cache-Control": "private, no-store" };
    if (body.expectedSignature === undefined) return Response.json({ ...preview, rows }, { headers: privateHeaders });
    const changed = "Package data changed since the preview. Review the updated selection before downloading.";
    if (body.expectedSignature !== signature) {
      return Response.json({ error: changed, preview }, { status: 409, headers: privateHeaders });
    }

    const { makeKitWorkbook } = await import("../../../package-kit-workbook");
    const bytes = new Uint8Array(makeKitWorkbook(rows));

    // Record the exact versions in the generated workbook as one batch.
    const requested = sql.join(manifest.map(item => sql`(${item.packageId}::text, ${item.versionId}::text)`), sql`, `);
    const [result] = await db.execute<{ eligible: number }>(sql`
      with requested(package_id, version_id) as (values ${requested}), eligible as (
        select p.tenant_id, m.id as user_id, v.id as version_id
        from requested r
        join public.packages p on p.id = r.package_id and p.store_id = ${storeId}
        join public.stores s on s.id = p.store_id and s.tenant_id = p.tenant_id
        join public.tenants t on t.id = p.tenant_id and t.active
        join public.customer_users m on m.id = ${membership.id} and m.tenant_id = p.tenant_id
        join public.package_versions v on v.id = r.version_id and v.package_id = p.id
        where lower(m.email) = ${email} and m.active and m.role in (${PACKAGE_UPDATE_ROLES[0]}, ${PACKAGE_UPDATE_ROLES[1]})
          and 'packages' = any(public.permission_effective_modules(m.tenant_id, m.id))
          and p.store_id = any(public.permission_effective_stores(m.tenant_id, m.id))
          and p.deleted_at is null and p.status not in ('draft', 'review')
          and v.sheet_sync_status = 'synced'
          and not exists (select 1 from public.package_versions newer where newer.package_id = p.id and newer.version > v.version)
        order by p.id
        for share of p
      ), written as (
        insert into public.package_update_reads (tenant_id, user_id, package_version_id)
        select tenant_id, user_id, version_id from eligible
        where (select count(*) from eligible) = ${manifest.length}
        on conflict (tenant_id, user_id, package_version_id) do nothing
      )
      select count(*)::int as eligible from eligible
    `);
    if (result.eligible !== manifest.length) {
      return fail("Package data or access changed. Close the preview and generate it again.", 409);
    }

    const file = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes);
        controller.close();
      },
    });
    return new Response(file, { headers: { ...privateHeaders, "Content-Type": "application/vnd.ms-excel" } });
  } catch(error) {
    if (error instanceof KitExportError) return fail(error.message,409);
    throw error;
  }
}
