import { sql } from "drizzle-orm";
import { getDb } from "../../../../db";
import { getChatGPTUser } from "../../../chatgpt-auth";
import { activeListingRows, type ActiveListingPackage } from "../../../package-active-listings";
import { activeListingsWorkbook } from "../../../package-active-listings-workbook";
import { marketToday } from "../../../package-lifecycle";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  const user = await getChatGPTUser();
  if (!user) return Response.json({ error: "Sign in to export active listings." }, { status: 401, headers });

  const storeId = new URL(request.url).searchParams.get("storeId");
  if (!storeId || !/^[a-zA-Z0-9_:-]{1,160}$/.test(storeId)) {
    return Response.json({ error: "Select a store or All Stores to export." }, { status: 400, headers });
  }
  const allStores = storeId === "all";

  try {
    const db = await getDb();
    const [result] = await db.execute<{ allowed: boolean; storeAllowed: boolean; packages: ActiveListingPackage[] }>(sql`
      with viewer as (
        select m.id, m.tenant_id, public.permission_effective_stores(m.tenant_id, m.id) as store_ids
        from public.customer_users m
        join public.tenants t on t.id = m.tenant_id and t.active
        where lower(m.email) = ${user.email.toLowerCase()} and m.active and m.role = 'superadmin'
      ), published as (
        select p.id, p.store_id, coalesce(nullif(s.display_name, ''), s.name) as store,
          p.name, v.id as version_id, v.version, v.calculator_settings
        from viewer u
        join public.packages p on p.tenant_id = u.tenant_id and p.store_id = any(u.store_ids)
        join public.stores s on s.tenant_id = u.tenant_id and s.id = p.store_id
        cross join lateral (
          select calculator_settings from public.package_versions
          where package_id = p.id order by version desc limit 1
        ) latest
        cross join lateral (
          select id, version, calculator_settings from public.package_versions
          where package_id = p.id and sheet_sync_status = 'synced' order by version desc limit 1
        ) v
        where p.deleted_at is null and p.status in ('active','scheduled','expired')
          and latest.calculator_settings->'_packageEnded' is distinct from 'true'::jsonb
          and (${allStores} or p.store_id = ${storeId})
      )
      select exists(select 1 from viewer) as allowed,
        exists(select 1 from viewer u where ${allStores} or ${storeId} = any(u.store_ids)) as "storeAllowed",
        coalesce((select jsonb_agg(jsonb_build_object(
          'store', p.store, 'name', p.name, 'version', p.version, 'settings', p.calculator_settings,
          'prices', coalesce((select jsonb_agg(jsonb_build_object(
            'market', price.market, 'currency', price.currency, 'priceType', price.price_type, 'promotionType', price.promotion_type,
            'originalPrice', price.original_price, 'sellingPrice', price.selling_price,
            'effectiveFrom', price.effective_from, 'effectiveTo', price.effective_to
          ) order by price.created_at desc, price.id) from public.package_prices price
            where price.package_id = p.id and price.version_id = p.version_id), '[]'::jsonb),
          'listings', coalesce((select jsonb_agg(jsonb_build_object('platform', listing.platform, 'sku', listing.package_sku))
            from public.package_platform_skus listing where listing.package_id = p.id
              and listing.version_id = p.version_id and listing.store_id = p.store_id), '[]'::jsonb)
        )) from published p), '[]'::jsonb) as packages
    `);

    if (!result.allowed) return Response.json({ error: "Only Super Admin can export active listings." }, { status: 403, headers });
    if (!result.storeAllowed) return Response.json({ error: "Store access denied." }, { status: 403, headers });
    const now = new Date();
    const rows = activeListingRows(result.packages, now);
    const file = await activeListingsWorkbook(rows);
    return new Response(file, {
      headers: {
        ...headers,
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Length": String(file.byteLength),
        "X-Listing-Count": String(rows.length),
        "Content-Disposition": 'attachment; filename="active-listings-' + marketToday("MY", now) + '.xlsx"',
      },
    });
  } catch {
    return Response.json({ error: "The active listings export could not be prepared. Try again." }, { status: 503, headers });
  }
}
