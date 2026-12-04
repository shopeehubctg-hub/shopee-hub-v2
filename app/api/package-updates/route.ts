import { sql } from "drizzle-orm";
import { getDb } from "../../../db";
import { getChatGPTUser } from "../../chatgpt-auth";
import { PACKAGE_UPDATE_ROLES, type PackageUpdate, type PackageUpdateStore } from "../../package-updates-model";

export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "private, no-store" };
const pageSize = 20;

function reply(body: unknown, status = 200) {
  return Response.json(body, { status, headers });
}

function identifier(value: unknown): value is string {
  return typeof value === "string" && /^[a-zA-Z0-9_:-]{1,160}$/.test(value);
}

function scope(email: string, badges = false) {
  const overview = badges ? sql`` : sql`and 'overview' = any(public.permission_effective_modules(m.tenant_id, m.id))`;
  return sql`viewer as (
    select m.id, m.tenant_id
    from public.customer_users m
    join public.tenants t on t.id = m.tenant_id and t.active
    where lower(m.email) = ${email.toLowerCase()} and m.active
      and m.role in (${PACKAGE_UPDATE_ROLES[0]}, ${PACKAGE_UPDATE_ROLES[1]})
      and 'packages' = any(public.permission_effective_modules(m.tenant_id, m.id)) ${overview}
  ), allowed_packages as (
    select p.id, p.store_id, p.name, p.package_sku,
      coalesce(nullif(s.display_name, ''), s.name) as store_name, u.id as user_id, u.tenant_id
    from viewer u
    join public.packages p on p.tenant_id = u.tenant_id
    join public.stores s on s.id = p.store_id and s.tenant_id = u.tenant_id
    where p.store_id = any(public.permission_effective_stores(u.tenant_id, u.id))
      and p.deleted_at is null and p.status not in ('draft', 'review')
  )`;
}

function recentUpdateQuery(email: string, storeId: string | null, recent: boolean, packageIds?: string[]) {
  const storeFilter = storeId ? sql`where p.store_id = ${storeId}` : sql``;
  const packageFilter = packageIds
    ? sql`and p.id in (${sql.join(packageIds.map(id => sql`${id}`), sql`, `)})`
    : sql``;
  return sql`with ${scope(email, Boolean(packageIds))}, latest as (
    select v.id, v.version, v.created_at, p.store_id, p.store_name,
      case
        when not exists (select 1 from public.package_versions previous
          where previous.package_id = p.id and previous.version < v.version
            and previous.sheet_sync_status = 'synced') then 'new'
        when v.calculator_settings->'_packageEnded' = 'true'::jsonb then 'ended'
        else 'updated'
      end as kind,
      r.package_version_id is not null as is_read,
      p.id as package_id, p.name as package_name, p.package_sku as sku
    from allowed_packages p
    cross join lateral (
      select version.id, version.version, version.created_at, version.calculator_settings
      from public.package_versions version
      where version.package_id = p.id and version.sheet_sync_status = 'synced'
      order by version.version desc limit 1
    ) v
    left join public.package_update_reads r on r.tenant_id = p.tenant_id
      and r.user_id = p.user_id and r.package_version_id = v.id
    ${storeFilter} ${packageFilter}
  ), activity as (
    select *, jsonb_build_object('versionId', id, 'packageId', package_id, 'storeId', store_id,
      'packageName', package_name, 'storeName', store_name, 'sku', sku, 'kind', kind, 'version', version,
      'savedAt', to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), 'read', is_read) as entry
    from latest
    where created_at >= now() - interval '30 days' and (${recent} or not is_read)
  )`;
}

export async function GET(request: Request) {
  const user = await getChatGPTUser();
  if (!user) return reply({ error: "Sign in to view package updates." }, 401);
  const params = new URL(request.url).searchParams;
  const badges = params.get("view") === "badges";
  const queue = params.get("view") === "queue";
  const recent = params.get("view") === "recent" || badges;
  const packageIds = badges ? [...new Set(params.getAll("packageId"))] : undefined;
  const storeId = params.get("storeId");
  const before = params.get("before");
  const beforeId = params.get("beforeId");
  if (packageIds && (!identifier(storeId) || !packageIds.length || packageIds.length > 30 || !packageIds.every(identifier) || before || beforeId)) {
    return reply({ error: "Invalid package badge filter." }, 400);
  }
  if ((storeId !== null && !identifier(storeId)) || Boolean(before) !== Boolean(beforeId) ||
    (before && ((!storeId && !queue) || !identifier(beforeId) || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(before) ||
      !Number.isFinite(Date.parse(before))))) {
    return reply({ error: "Invalid package updates filter." }, 400);
  }
  try {
    const db = await getDb();
    const query = recentUpdateQuery(user.email, storeId, recent, packageIds);
    if (storeId || queue) {
      const limit = queue && !before ? 5 : pageSize;
      const access = storeId
        ? sql`where ${storeId} = any(public.permission_effective_stores(u.tenant_id, u.id))`
        : sql``;
      const cursor = before ? sql`where (created_at, id) < (${before}::timestamptz, ${beforeId})` : sql``;
      const [result] = await db.execute<{ allowed: boolean; entries: PackageUpdate[] }>(sql`
        ${query}
        select exists (select 1 from viewer u ${access}) as allowed,
          coalesce((select jsonb_agg(entry order by created_at desc, id desc) from (
            select entry, created_at, id from activity ${cursor}
            order by created_at desc, id desc limit ${packageIds?.length ?? limit + 1}
          ) page), '[]'::jsonb) as entries
      `);
      if (!result.allowed) return reply({ error: storeId ? "Store access denied." : "Package updates access denied." }, 403);
      if (badges) return reply({ entries: result.entries });
      const entries = result.entries.slice(0, limit);
      const last = entries.at(-1);
      const next = result.entries.length > limit && last ? { before: last.savedAt, beforeId: last.versionId } : null;
      return reply({ entries, next });
    }

    const [result] = await db.execute<{ allowed: boolean; stores: PackageUpdateStore[] }>(sql`
      ${query}, counts as (
        select store_id, store_name, count(*) filter (where kind = 'new')::int as new_count,
          count(*) filter (where kind <> 'new')::int as updated_count
        from activity group by store_id, store_name
      ), newest as (
        select distinct on (store_id) store_id, entry, created_at
        from activity order by store_id, created_at desc, id desc
      )
      select exists(select 1 from viewer) as allowed,
        coalesce((select jsonb_agg(jsonb_build_object('storeId', c.store_id, 'storeName', c.store_name,
          'newCount', c.new_count, 'updatedCount', c.updated_count, 'latest', n.entry)
          order by n.created_at desc, c.store_id) from counts c join newest n using (store_id)), '[]'::jsonb) as stores
    `);
    return result.allowed ? reply({ stores: result.stores }) : reply({ error: "Package updates access denied." }, 403);
  } catch {
    return reply({ error: "Package updates could not load. Please try again." }, 503);
  }
}

export async function POST(request: Request) {
  const user = await getChatGPTUser();
  if (!user) return reply({ error: "Sign in to mark package updates as read." }, 401);
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") ?? "")) {
    return reply({ error: "Choose a package update to mark as read." }, 400);
  }
  const raw = await request.text();
  if (raw.length > 500) return reply({ error: "Invalid package update." }, 400);
  const selection = (() => {
    try { return JSON.parse(raw) as { versionId?: unknown; surface?: unknown; storeId?: unknown } | null; }
    catch { return null; }
  })();
  if (!identifier(selection?.versionId)) return reply({ error: "Invalid package update." }, 400);
  const fromPackages = selection.surface === "packages";
  if ((selection.surface !== undefined && !fromPackages) || (fromPackages && !identifier(selection.storeId))) {
    return reply({ error: "Invalid package update surface." }, 400);
  }
  const selectedStore = fromPackages ? sql`and p.store_id = ${selection.storeId}` : sql``;

  try {
    const db = await getDb();
    const [result] = await db.execute<{ authorized: boolean; allowed: boolean }>(sql`
      with ${scope(user.email, fromPackages)}, selected as (
        select p.tenant_id, p.user_id, v.id
        from allowed_packages p join public.package_versions v on v.package_id = p.id
        where v.id = ${selection.versionId} ${selectedStore} and v.sheet_sync_status = 'synced'
          and v.created_at >= now() - interval '30 days'
      ), marked as (
        insert into public.package_update_reads (tenant_id, user_id, package_version_id)
        select tenant_id, user_id, id from selected
        on conflict (tenant_id, user_id, package_version_id) do nothing
        returning package_version_id
      )
      select exists(select 1 from viewer) as authorized,
        exists(select 1 from selected) as allowed
    `);
    if (!result.authorized) return reply({ error: "Package updates access denied." }, 403);
    return result.allowed ? reply({ ok: true }) : reply({ error: "This package update is no longer available." }, 404);
  } catch {
    return reply({ error: "Could not mark this update as read. Please try again." }, 503);
  }
}
