import { and, eq, ne, sql } from "drizzle-orm";
import { getDb } from "../../../db";
import { customerUsers, stores, tenants } from "../../../db/schema";
import { getChatGPTUser } from "../../chatgpt-auth";
import { deploymentTarget } from "../../deployment-isolation";
import { fakeSellerHistoryScope, safeFakeSellerLink, type FakeSellerHistoryCase } from "../../fake-seller-history";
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
  brand_ip_id: string | null;
};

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

    const [grantedIds, registry] = await Promise.all([
      dbStoreAccessIds(db, member),
      db.select({ id: stores.id, name: stores.name, displayName: stores.displayName }).from(stores)
        .where(and(eq(stores.tenantId, member.tenantId), ne(stores.serviceStatus, "ended"))),
    ]);
    const allowed = new Map(registry.filter(store => grantedIds.has(store.id))
      .map(store => [store.id, store.displayName ?? store.name]));
    if (requestedStore !== "all" && !allowed.has(requestedStore)) {
      return Response.json({ error: "Store access denied" }, { status: 403, headers });
    }

    const scope = fakeSellerHistoryScope(member.tenantId, member.role, requestedStore, allowed);
    if (!scope.size) return Response.json({ cases: [] }, { headers });

    const brands = sql.join([...scope.keys()].map(brand => sql`${brand}`), sql`, `);
    const rows = await db.execute<HistoryRow>(sql`
      select l.case_id, l.brand_name, c.case_creation_date::text, c.case_status,
        c.status_observed_on::text, l.listing_url, l.reported_date::text, l.evidence_status,
        d.review_status, d.listing_status, d.brand_ip_id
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
      where l.brand_name in (${brands})
      order by c.case_creation_date desc nulls last, l.case_id desc, l.brand_name,
        l.reported_date desc nulls last, l.listing_url
      limit ${maxHistoryRows + 1}
    `);
    if (rows.length > maxHistoryRows) {
      return Response.json({ error: "Too many records. Select an individual store." }, { status: 422, headers });
    }
    const cases = new Map<string, FakeSellerHistoryCase>();
    for (const row of rows) {
      const storeName = scope.get(row.brand_name);
      const url = safeFakeSellerLink(row.listing_url);
      if (storeName === undefined || !url) continue;
      const key = JSON.stringify([row.case_id, row.brand_name]);
      const item = cases.get(key) ?? {
        caseId: row.case_id, brand: row.brand_name, storeName, createdOn: row.case_creation_date,
        status: row.case_status, observedOn: row.status_observed_on, links: [],
      };
      item.links.push({
        url, reportedOn: row.reported_date, pendingDetails: row.evidence_status === "submitted_file_pending_case_detail",
        reviewStatus: row.review_status, listingStatus: row.listing_status, portalIpId: row.brand_ip_id,
      });
      cases.set(key, item);
    }
    return Response.json({ cases: Array.from(cases.values()) }, { headers });
  } catch (error) {
    console.error("Fake Seller history unavailable", error instanceof Error ? error.name : "Unknown error");
    return Response.json({ error: "Fake Seller Reports are temporarily unavailable" }, { status: 503, headers });
  }
}
