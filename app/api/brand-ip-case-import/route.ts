import { sql } from "drizzle-orm";
import { getDb } from "../../../db";
import { parseBrandIpCaseBatch } from "../../brand-ip-case-import";
import { deploymentTarget } from "../../deployment-isolation";
import { permissionManagement } from "../../permission-management";
import { fakeSellerHistoryTenant } from "../../fake-seller-history";

export const dynamic = "force-dynamic";
const json = (body: unknown, status = 200) => Response.json(body, {
  status, headers: { "Cache-Control": "private, no-store" },
});

export async function POST(request: Request) {
  try {
    if (deploymentTarget() !== "staging") return json({ error: "Import unavailable." }, 404);
    const access = await permissionManagement(request);
    if ("error" in access) return access.error;
    if (!access.isSuperAdmin || access.member.tenant_id !== fakeSellerHistoryTenant || !access.grantableModules.includes("protection"))
      return json({ error: "Brand IP import access denied." }, 403);
    const text = await request.text();
    const batch = text.length <= 180000 ? parseBrandIpCaseBatch(JSON.parse(text || "null")) : null;
    if (!batch) return json({ error: "Choose a valid case status file with unique Case IDs." }, 400);
    if (batch.some(row => Date.parse(row.updatedAt) > Date.now() + 300000))
      return json({ error: "A case update time is in the future." }, 400);
    const targetIds = [...new Set(batch.map(row => row.storeId))].sort();
    if (targetIds.some(id => !access.storeIds.includes(id))) return json({ error: "Store access denied." }, 403);

    const tenantId = access.member.tenant_id;
    const db = await getDb();
    return await db.transaction(async tx => {
      // Serializes source timestamp comparisons for overlapping imports within one tenant.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('brand-ip-case-summaries'), hashtext(${tenantId}))`);
      const [actor] = await tx.execute(sql`
        select u.id from public.customer_users u join public.tenants t on t.id=u.tenant_id and t.active
        where u.id=${access.member.id} and u.tenant_id=${tenantId} and u.active and u.role='superadmin'
          and 'protection'=any(public.permission_effective_modules(u.tenant_id,u.id))
        for share of u,t
      `);
      if (!actor) return json({ error: "Brand IP import access changed." }, 403);
      const stores = await tx.execute(sql`
        select s.id from public.stores s where s.tenant_id=${tenantId} and s.service_status='active'
          and s.platform in ('Shopee','Shopee MY') and s.id in (${sql.join(targetIds.map(id => sql`${id}`), sql`, `)})
          and s.id=any(public.permission_effective_stores(${tenantId},${access.member.id}))
        order by s.id for share of s
      `);
      if (stores.length !== targetIds.length) return json({ error: "Store access changed or a store is inactive." }, 403);

      const [result] = await tx.execute<{ conflicts: number; saved: number }>(sql`
        with incoming as materialized (
          select * from jsonb_to_recordset(${JSON.stringify(batch)}::jsonb) as x(
            "caseId" text, "storeId" text, brand text, project text, "registrationNo" text,
            "createdAt" timestamptz, "updatedAt" timestamptz, status text,
            "sellerCount" integer, "listingCount" integer, "approvedListings" integer, "rejectedListings" integer
          )
        ), conflicts as (
          select x."caseId" from incoming x join private.brand_ip_case_summaries old
            on old.tenant_id=${tenantId} and old.case_id=x."caseId"
          where old.store_id<>x."storeId" or (
            old.source_updated_at=x."updatedAt" and
            (old.brand,old.project,old.registration_no,old.created_at,old.status,old.seller_count,
              old.listing_count,old.approved_listings,old.rejected_listings)
            is distinct from
            (x.brand,x.project,x."registrationNo",x."createdAt",x.status,x."sellerCount",
              x."listingCount",x."approvedListings",x."rejectedListings")
          )
        ), written as (
          insert into private.brand_ip_case_summaries as current_case
            (tenant_id,case_id,store_id,brand,project,registration_no,created_at,source_updated_at,
              status,seller_count,listing_count,approved_listings,rejected_listings)
          select ${tenantId}, "caseId", "storeId", brand, project, "registrationNo", "createdAt", "updatedAt",
            status, "sellerCount", "listingCount", "approvedListings", "rejectedListings"
          from incoming where not exists (select 1 from conflicts) order by "caseId"
          on conflict (tenant_id,case_id) do update set brand=excluded.brand,project=excluded.project,
            registration_no=excluded.registration_no,created_at=excluded.created_at,
            source_updated_at=excluded.source_updated_at,status=excluded.status,seller_count=excluded.seller_count,
            listing_count=excluded.listing_count,approved_listings=excluded.approved_listings,
            rejected_listings=excluded.rejected_listings
          where current_case.source_updated_at<excluded.source_updated_at
          returning case_id
        )
        select (select count(*)::integer from conflicts) as conflicts,
          (select count(*)::integer from written) as saved
      `);
      if (result.conflicts) return json({ error: "A Case ID is assigned to another store or has conflicting data at the same update time." }, 409);
      return json({ saved: result.saved, unchanged: batch.length - result.saved });
    });
  } catch (error) {
    if (error instanceof SyntaxError) return json({ error: "The case status file is not valid JSON." }, 400);
    return json({ error: "Brand IP cases could not be imported." }, 503);
  }
}
