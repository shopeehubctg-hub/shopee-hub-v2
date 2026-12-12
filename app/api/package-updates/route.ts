import { sql } from "drizzle-orm";
import { getDb } from "../../../db";
import { getChatGPTUser } from "../../chatgpt-auth";
import { samePermissionOrigin } from "../../permission-management";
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

function scope(email: string, badges: boolean, notifications: boolean) {
  const overview = badges ? sql`` : sql`and 'overview' = any(public.permission_effective_modules(m.tenant_id, m.id))`;
  return sql`viewer as (
    select m.id, m.tenant_id
    from public.customer_users m
    join public.tenants t on t.id = m.tenant_id and t.active
    where lower(m.email) = ${email.toLowerCase()} and m.active
      and m.role in (${PACKAGE_UPDATE_ROLES[0]}, ${PACKAGE_UPDATE_ROLES[1]})
      ${notifications ? sql`and (m.role='superadmin' or m.can_view_notification_center)` : sql``}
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

function recentUpdateQuery(email: string, storeId: string | null, recent: boolean, packageIds?: string[], notifications = false) {
  const storeFilter = storeId ? sql`where p.store_id = ${storeId}` : sql``;
  const packageFilter = packageIds
    ? sql`and p.id in (${sql.join(packageIds.map(id => sql`${id}`), sql`, `)})`
    : sql``;
  return sql`with ${scope(email, Boolean(packageIds), notifications)}, latest as (
    select v.id, v.version, v.created_at, p.store_id, p.store_name, p.tenant_id, p.user_id,
      ${notifications ? sql`n.package_version_id is not null` : sql`false`} as notification_read,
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
    ${notifications ? sql`left join public.package_notification_seen n on n.tenant_id=p.tenant_id
      and n.user_id=p.user_id and n.package_version_id=v.id` : sql``}
    ${storeFilter} ${packageFilter}
  ), activity as (
    select *, jsonb_build_object('versionId', id, 'packageId', package_id, 'storeId', store_id,
      'packageName', package_name, 'storeName', store_name, 'sku', sku, 'kind', kind, 'version', version,
      'savedAt', to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), 'read', is_read)
      ${notifications ? sql`|| jsonb_build_object('notificationRead',notification_read)` : sql``} as entry
    from latest
    -- Retain the rollout window without expiring pending versions as they age.
    where created_at >= timestamptz '2026-11-04 00:00:00+08' and (${recent} or not is_read)
  )`;
}

const unreadMeta = sql`unread_meta as (
  select count(*)::int as unread_count,
    encode(sha256(convert_to(coalesce(jsonb_agg(id order by id)::text,'[]'), 'UTF8')), 'hex') as read_token
  from activity where not notification_read
)`;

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
    const query = recentUpdateQuery(user.email, storeId, recent, packageIds, queue);
    if (storeId || queue) {
      const limit = queue && !before ? 5 : pageSize;
      const access = storeId
        ? sql`where ${storeId} = any(public.permission_effective_stores(u.tenant_id, u.id))`
        : sql``;
      const cursor = before ? sql`where (created_at, id) < (${before}::timestamptz, ${beforeId})` : sql``;
      const [result] = await db.execute<{ allowed: boolean; entries: PackageUpdate[]; unread_count?: number; read_token?: string }>(sql`
        ${query}
        ${queue ? sql`, ${unreadMeta}` : sql``}
        select exists (select 1 from viewer u ${access}) as allowed,
          ${queue ? sql`(select unread_count from unread_meta) as unread_count,
          (select read_token from unread_meta) as read_token,` : sql``}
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
      return reply({ entries, next, ...(queue ? { unreadCount: result.unread_count, readToken: result.read_token } : {}) });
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
  if (!samePermissionOrigin(request)) return reply({ error: "Reload notifications before continuing." }, 403);
  const user = await getChatGPTUser();
  if (!user) return reply({ error: "Sign in to view package updates." }, 401);
  const body = await request.json().catch(() => null) as { readToken?: unknown } | null;
  if (typeof body?.readToken !== "string" || !/^[a-f0-9]{64}$/.test(body.readToken)) {
    return reply({ error: "Refresh notifications and try again." }, 400);
  }
  const token = body.readToken;
  try {
    const db = await getDb();
    const result = await db.transaction(async transaction => {
      await transaction.execute(sql`select pg_advisory_xact_lock(hashtext(m.tenant_id), hashtext('user-access-write'))
        from public.customer_users m where lower(m.email)=${user.email.toLowerCase()} and m.active`);
      const [row] = await transaction.execute<{allowed: boolean; matched: boolean; marked: number}>(sql`
        ${recentUpdateQuery(user.email, null, false, undefined, true)}, ${unreadMeta},
        marked as (
          insert into public.package_notification_seen (tenant_id,user_id,package_version_id)
          select a.tenant_id,a.user_id,a.id from activity a cross join unread_meta u
          where not a.notification_read and u.read_token=${token}
          on conflict (tenant_id,user_id,package_version_id) do nothing
          returning package_version_id
        )
        select exists(select 1 from viewer) as allowed,
          exists(select 1 from unread_meta where read_token=${token}) as matched,
          (select count(*)::int from marked) as marked
      `);
      return row;
    });
    if (!result.allowed) return reply({ error: "Package updates access denied." }, 403);
    if (!result.matched) return reply({ error: "The notification list changed. Review the latest updates." }, 409);
    return reply({ marked: result.marked });
  } catch {
    return reply({ error: "Could not mark notifications as read. Please try again." }, 503);
  }
}
