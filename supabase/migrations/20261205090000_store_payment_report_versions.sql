create table public.store_payment_report_versions (
  tenant_id text not null,
  store_id text not null,
  report_month date not null check (extract(day from report_month) = 1),
  version integer not null check (version >= 1),
  source_hash text not null check (source_hash ~ '^[a-f0-9]{64}$'),
  source_updated_at timestamptz not null,
  report jsonb not null,
  workbook_id text check (workbook_id ~ '^[A-Za-z0-9_-]{10,120}$'),
  workbook_sheet_gid integer check (workbook_sheet_gid >= 0),
  published_at timestamptz not null default now(),
  primary key (tenant_id, store_id, report_month, version),
  unique (tenant_id, store_id, report_month, source_hash),
  foreign key (tenant_id, store_id) references public.stores(tenant_id, id),
  check ((workbook_id is null) = (workbook_sheet_gid is null)),
  check (jsonb_typeof(report) = 'object')
);

alter table public.store_payment_report_versions enable row level security;
revoke all on public.store_payment_report_versions from public, anon, authenticated, service_role;
grant select, insert on public.store_payment_report_versions to service_role;

create table public.payment_gateway_month_leases (
  tenant_id text not null references public.tenants(id),
  report_month date not null check (extract(day from report_month) = 1),
  owner_id uuid not null,
  expires_at timestamptz not null,
  primary key (tenant_id, report_month)
);

alter table public.payment_gateway_month_leases enable row level security;
revoke all on public.payment_gateway_month_leases from public, anon, authenticated, service_role;
grant select, insert, update on public.payment_gateway_month_leases to service_role;

create function public.payment_gateway_month_lease(
  p_tenant text, p_month date, p_owner uuid, p_action text
) returns boolean
language plpgsql security invoker set search_path = ''
as $$
begin
  if p_tenant is null or p_month is null or p_owner is null
    or p_action is null or p_action not in ('acquire','renew','release')
  then
    return false;
  end if;
  if p_action = 'acquire' then
    insert into public.payment_gateway_month_leases as l (tenant_id,report_month,owner_id,expires_at)
      values (p_tenant,p_month,p_owner,clock_timestamp() + interval '12 minutes')
    on conflict (tenant_id,report_month) do update set owner_id = excluded.owner_id, expires_at = excluded.expires_at
      where l.expires_at <= clock_timestamp() or l.owner_id = excluded.owner_id;
  elsif p_action = 'renew' then
    update public.payment_gateway_month_leases
      set expires_at = clock_timestamp() + interval '12 minutes'
      where tenant_id = p_tenant and report_month = p_month and owner_id = p_owner and expires_at > clock_timestamp();
  else
    update public.payment_gateway_month_leases set expires_at = clock_timestamp()
      where tenant_id = p_tenant and report_month = p_month and owner_id = p_owner;
  end if;
  return found;
end;
$$;

create function public.store_payment_report_months(p_tenant text, p_store text)
returns table (report_month date)
language sql stable security invoker set search_path = ''
as $$
  select distinct v.report_month
  from public.store_payment_report_versions v
  where v.tenant_id = p_tenant and v.store_id = p_store
  order by v.report_month desc
  limit 120;
$$;

create function public.publish_store_payment_report(
  p_tenant text, p_store text, p_month date, p_hash text, p_updated timestamptz,
  p_expected integer, p_report jsonb, p_workbook text, p_gid integer, p_owner uuid
) returns table (outcome text, current_version integer)
language plpgsql security invoker set search_path = ''
as $$
declare
  latest public.store_payment_report_versions%rowtype;
  next_version integer;
begin
  if p_tenant is null or p_store is null or p_month is null or p_hash is null
    or p_updated is null or p_expected is null or p_expected < 0 or p_owner is null
    or p_report->>'month' is distinct from to_char(p_month, 'YYYY-MM')
    or jsonb_typeof(p_report->'methods') is distinct from 'array'
    or jsonb_typeof(p_report->'installments') is distinct from 'array'
    or p_month >= date_trunc('month', now() at time zone 'Asia/Kuala_Lumpur')::date
  then
    raise exception 'INVALID_PAYMENT_REPORT';
  end if;

  perform 1 from public.payment_gateway_month_leases
    where tenant_id = p_tenant and report_month = p_month and owner_id = p_owner and expires_at > clock_timestamp()
    for share;
  if not found then
    raise exception 'PAYMENT_MONTH_LEASE_REQUIRED';
  end if;

  if not exists (
    select 1 from public.stores s join public.tenants t on t.id = s.tenant_id
    where s.id = p_store and s.tenant_id = p_tenant and s.platform in ('Shopee MY','Shopee')
      and s.service_status = 'active' and t.active
  ) then
    raise exception 'PAYMENT_STORE_UNAVAILABLE';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(jsonb_build_array(p_tenant,p_store,p_month)::text, 0));
  select * into latest from public.store_payment_report_versions v
  where v.tenant_id = p_tenant and v.store_id = p_store and v.report_month = p_month
  order by v.version desc limit 1;

  if latest.source_hash = p_hash then
    if latest.report <> p_report or latest.workbook_id is distinct from p_workbook
      or latest.workbook_sheet_gid is distinct from p_gid then
      return query select 'conflict'::text, latest.version;
    else
      return query select 'unchanged'::text, latest.version;
    end if;
    return;
  end if;
  if coalesce(latest.version, 0) <> p_expected
    or (latest.source_updated_at is not null and p_updated <= latest.source_updated_at)
    or exists (
      select 1 from public.store_payment_report_versions v
      where v.tenant_id = p_tenant and v.store_id = p_store and v.report_month = p_month and v.source_hash = p_hash
    )
  then
    return query select 'conflict'::text, coalesce(latest.version, 0);
    return;
  end if;

  next_version := coalesce(latest.version, 0) + 1;
  insert into public.store_payment_report_versions
    (tenant_id, store_id, report_month, version, source_hash, source_updated_at, report, workbook_id, workbook_sheet_gid)
  values (p_tenant, p_store, p_month, next_version, p_hash, p_updated, p_report, p_workbook, p_gid);
  return query select 'published'::text, next_version;
end;
$$;

revoke all on function public.store_payment_report_months(text,text) from public, anon, authenticated;
revoke all on function public.payment_gateway_month_lease(text,date,uuid,text) from public, anon, authenticated;
revoke all on function public.publish_store_payment_report(text,text,date,text,timestamptz,integer,jsonb,text,integer,uuid) from public, anon, authenticated;
grant execute on function public.store_payment_report_months(text,text) to service_role;
grant execute on function public.payment_gateway_month_lease(text,date,uuid,text) to service_role;
grant execute on function public.publish_store_payment_report(text,text,date,text,timestamptz,integer,jsonb,text,integer,uuid) to service_role;
