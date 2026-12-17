import { and, eq, ne, sql } from "drizzle-orm";
import { getDb } from "../../../db";
import { customerUsers, stores, tenants } from "../../../db/schema";
import { getChatGPTUser } from "../../chatgpt-auth";
import { deploymentTarget } from "../../deployment-isolation";
import { fakeSellerBrandKey, fakeSellerHistoryScope, fakeSellerHistoryTenant, fakeSellerOwnerIndex, safeFakeSellerLink,
  type FakeSellerHistoryCase, type FakeSellerOwnership, type FakeSellerRegistration } from "../../fake-seller-history";
import { canAccessModule } from "../../module-access";
import { dbStoreAccessIds } from "../../store-access";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };
const maxHistoryRows = 5_000;

type HistoryRow = {
  case_id: string;
  brand_name: string;
  case_creation_date: string | null;
  case_status: string | null;
  status_observed_on: string | null;
  listing_url: string;
  reported_date: string | null;
  evidence_status: string;
  review_status: string | null;
  listing_status: string | null;
  portal_brand: string | null;
  shop_name: string | null;
  shop_id: string | null;
  product_id: string | null;
};

const markKey = (name: string) => name.trim().toLowerCase().replace(/\s*\((word|figurative) mark\)$/, "").replace(/[^a-z0-9]/g, "");

export async function GET(request: Request) {
  const user = await getChatGPTUser();
  if (!user) return Response.json({ error: "Authentication required" }, { status: 401, headers });
  if (deploymentTarget() !== "staging") return Response.json({ error: "Report unavailable" }, { status: 404, headers });

  const requestedStore = new URL(request.url).searchParams.get("storeId");
  if (!requestedStore) return Response.json({ error: "Select a store" }, { status: 400, headers });

  try {
    const db = await getDb();
    const [member] = await db.select({
      id: customerUsers.id, tenantId: customerUsers.tenantId, role: customerUsers.role,
      active: customerUsers.active, moduleAccessMode: customerUsers.moduleAccessMode,
    })
      .from(customerUsers)
      .innerJoin(tenants, and(eq(tenants.id, customerUsers.tenantId), eq(tenants.active, true)))
      .where(and(eq(customerUsers.email, user.email.toLowerCase()), eq(customerUsers.active, true)))
      .limit(1);
    if (!member || !await canAccessModule(db, member, "protection")) {
      return Response.json({ error: "Module access denied" }, { status: 403, headers });
    }

    if (member.tenantId !== fakeSellerHistoryTenant) return Response.json({ cases: [] }, { headers });

    const [grantedIds, registry, ownership, trademarks] = await Promise.all([
      dbStoreAccessIds(db, member),
      db.select({ id: stores.id, name: stores.name, displayName: stores.displayName }).from(stores)
        .where(and(eq(stores.tenantId, member.tenantId), ne(stores.serviceStatus, "ended"))),
      db.execute<FakeSellerOwnership>(sql`
        select b.brand_name, b.store_id, null::text as canonical_url
        from public.fake_seller_brands b
        join public.stores s on s.id=b.store_id and s.tenant_id=b.tenant_id
        where b.tenant_id=${member.tenantId}
        union all
        select b.brand_name, l.store_id, l.canonical_url
        from public.fake_seller_report_links l
        join public.fake_seller_report_batches b on b.id=l.batch_id and b.tenant_id=l.tenant_id and b.store_id=l.store_id
        join public.stores s on s.id=l.store_id and s.tenant_id=l.tenant_id
        where l.tenant_id=${member.tenantId}
      `),
      db.execute<{trademark: string; trademark_id: string; expiry_date: string | null}>(sql`
        select distinct on (trademark_id_key) trademark, trademark_id, expiry_date::text
        from private.trademark_registrations where tenant_id=${member.tenantId} and jurisdiction='MY'
        order by trademark_id_key, version desc
      `),
    ]);
    const allowed = new Map(registry.filter(store => grantedIds.has(store.id))
      .map(store => [store.id, store.displayName ?? store.name]));
    if (requestedStore !== "all" && !allowed.has(requestedStore)) {
      return Response.json({ error: "Store access denied" }, { status: 403, headers });
    }
    const requestedIds = requestedStore === "all" ? [...allowed.keys()] : [requestedStore];
    const storeIds = sql.join(requestedIds.map(id=>sql`${id}`),sql`, `);
    const assignedRegistrations = requestedIds.length ? Array.from(await db.execute<FakeSellerRegistration>(sql`
      select distinct r.trademark_id as number,r.trademark as mark,r.expiry_date::text as "expiresOn"
      from private.trademark_store_assignments a
      join lateral (
        select trademark_id,trademark,expiry_date from private.trademark_registrations r
        where r.tenant_id=a.tenant_id and r.jurisdiction=a.jurisdiction and r.trademark_id_key=a.trademark_id_key
        order by r.version desc limit 1
      ) r on true
      where a.tenant_id=${member.tenantId} and a.jurisdiction='MY' and a.store_id in (${storeIds})
    `)) : [];

    const scope = fakeSellerHistoryScope(member.tenantId, member.role, requestedStore, allowed);
    const ownerFor = fakeSellerOwnerIndex([...ownership]);
    const candidateBrands = new Set([...scope.keys()].map(fakeSellerBrandKey));
    for (const owner of ownership) if (allowed.has(owner.store_id) && (requestedStore === "all" || requestedStore === owner.store_id))
      candidateBrands.add(fakeSellerBrandKey(owner.brand_name));
    if (!candidateBrands.size) return Response.json({ cases: [], assignedRegistrations }, { headers });

    const brands = sql.join([...candidateBrands].map(brand => sql`${brand}`), sql`, `);
    const rows = await db.execute<HistoryRow>(sql`
      select l.case_id, l.brand_name, c.case_creation_date::text, c.case_status,
        c.status_observed_on::text, l.listing_url, l.reported_date::text, l.evidence_status,
        d.review_status, d.listing_status, d.portal_brand, nullif(btrim(d.shop_name),'') as shop_name,
        listing.ids[1] as shop_id, listing.ids[2] as product_id
      from public.fake_seller_reported_links_history l
      join public.fake_seller_case_history c on c.case_id = l.case_id
      left join lateral (
        select coalesce(
          regexp_match(split_part(split_part(l.listing_url, '?', 1), '#', 1),
            '^https://shopee[.]com[.]my/product/([0-9]+)/([0-9]+)/?$'),
          regexp_match(split_part(split_part(l.listing_url, '?', 1), '#', 1),
            '^https://shopee[.]com[.]my/[^/]+-i[.]([0-9]+)[.]([0-9]+)/?$')
        ) as ids
      ) listing on true
      left join public.fake_seller_case_item_details d on d.case_id = l.case_id
        and d.shop_id = listing.ids[1] and d.product_id = listing.ids[2]
        and d.region = 'MY' and d.source = 'shopee_case_export'
        and l.evidence_status = 'portal_export_verified'
      where lower(btrim(l.brand_name)) in (${brands})
      order by c.case_creation_date desc nulls last, l.case_id desc, l.brand_name,
        l.reported_date desc nulls last, l.listing_url
      limit ${maxHistoryRows + 1}
    `);
    if (rows.length > maxHistoryRows) {
      return Response.json({ error: "Too many records. Select an individual store." }, { status: 422, headers });
    }
    const registrationsByMark = new Map<string, FakeSellerRegistration[]>();
    for (const entry of trademarks) {
      const mark=markKey(entry.trademark);
      registrationsByMark.set(mark,[...(registrationsByMark.get(mark)??[]),
        {mark:entry.trademark,number:entry.trademark_id,expiresOn:entry.expiry_date}]);
    }
    const auditedAliases = new Set(["drsmilewhitening:drsmile"]);
    const cases = new Map<string, FakeSellerHistoryCase>();
    for (const row of rows) {
      const url = safeFakeSellerLink(row.listing_url);
      if (!url) continue;
      const owner = ownerFor(row.brand_name,url);
      if (owner === null || (owner && requestedStore !== "all" && requestedStore !== owner)) continue;
      const storeName = owner ? allowed.get(owner) : scope.get(row.brand_name);
      if (storeName === undefined) continue;
      const key = JSON.stringify([row.case_id, row.brand_name, storeName]);
      const item = cases.get(key) ?? {
        caseId: row.case_id, brand: row.brand_name, storeName, createdOn: row.case_creation_date,
        status: row.case_status, observedOn: row.status_observed_on, links: [], registrations: [],
      };
      const portalMark = row.portal_brand && markKey(row.portal_brand);
      const caseMark = markKey(row.brand_name);
      const knownMark = portalMark && auditedAliases.has(`${portalMark}:${caseMark}`) ? caseMark : portalMark;
      for (const registration of knownMark ? registrationsByMark.get(knownMark) ?? [] : [])
        if (!item.registrations.some(entry => entry.number === registration.number)) item.registrations.push(registration);
      item.links.push({
        url, reportedOn: row.reported_date, pendingDetails: row.evidence_status === "submitted_file_pending_case_detail",
        reviewStatus: row.review_status, listingStatus: row.listing_status,
        shopName:row.shop_name, shopId:row.shop_id, productId:row.product_id,
      });
      cases.set(key, item);
    }
    return Response.json({ cases: Array.from(cases.values()), assignedRegistrations }, { headers });
  } catch (error) {
    console.error("Fake Seller history unavailable", error instanceof Error ? error.name : "Unknown error");
    return Response.json({ error: "Fake Seller Reports are temporarily unavailable" }, { status: 503, headers });
  }
}
