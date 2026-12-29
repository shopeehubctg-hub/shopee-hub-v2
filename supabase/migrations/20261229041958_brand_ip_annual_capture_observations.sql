-- Analytics-only source captures. Existing case history, current summaries,
-- Cases Reported, CSV exports, grants and tenant defaults are unchanged.
-- Import a capture and all its observations in one trusted transaction. Exact
-- replay must compare the existing rows; corrections append a new capture.

create table private.brand_ip_annual_captures (
  tenant_id text not null references public.tenants (id),
  capture_id uuid not null,
  report_year integer not null check (report_year between 1900 and 9999),
  source_from date not null,
  source_through date not null,
  observed_at timestamptz not null,
  expected_cases integer not null check (expected_cases >= 0),
  source_fingerprint text not null check (source_fingerprint ~ '^[0-9a-f]{64}$'),
  primary key (tenant_id, capture_id),
  unique (tenant_id, report_year, source_fingerprint),
  check (source_from <= source_through),
  check (extract(year from source_from) = report_year
    and extract(year from source_through) = report_year),
  check (isfinite(observed_at))
);

create index brand_ip_annual_captures_latest_idx
  on private.brand_ip_annual_captures
    (tenant_id, report_year, observed_at desc, capture_id desc);

create table private.brand_ip_annual_case_observations (
  tenant_id text not null,
  capture_id uuid not null,
  case_id text not null check (case_id ~ '^[0-9]{1,32}$'),
  store_id text,
  created_on date not null,
  case_status text not null check (case_status in
    ('Approved', 'Partially Approved', 'Rejected', 'Under Review', 'Withdrawn')),
  reported_count integer,
  approved_count integer,
  rejected_count integer,
  shop_ids text[] not null default '{}'::text[],
  shop_ids_complete boolean not null default false,
  source_brand text check (source_brand is null or
    (source_brand = btrim(source_brand) and char_length(source_brand) between 1 and 200
      and source_brand !~ '[[:cntrl:]]')),
  primary key (tenant_id, capture_id, case_id),
  foreign key (tenant_id, capture_id)
    references private.brand_ip_annual_captures (tenant_id, capture_id),
  foreign key (tenant_id, store_id) references public.stores (tenant_id, id),
  check (
    (reported_count is null and approved_count is null and rejected_count is null)
    or (reported_count is not null and approved_count is not null and rejected_count is not null
      and reported_count >= 0 and approved_count >= 0 and rejected_count >= 0
      and approved_count::bigint + rejected_count::bigint <= reported_count::bigint)
  ),
  check (not shop_ids_complete or reported_count is not null),
  check (reported_count is null or cardinality(shop_ids) <= reported_count),
  check (not shop_ids_complete or reported_count = 0 or cardinality(shop_ids) > 0)
);

-- Also covers the composite canonical-store FK. The primary key already covers
-- capture lookup and the capture FK; no equivalent second index is needed.
create index brand_ip_annual_observations_store_idx
  on private.brand_ip_annual_case_observations
    (tenant_id, store_id, capture_id, created_on);

alter table private.brand_ip_annual_captures enable row level security;
alter table private.brand_ip_annual_case_observations enable row level security;
revoke all on private.brand_ip_annual_captures
  from public, anon, authenticated, service_role;
revoke all on private.brand_ip_annual_case_observations
  from public, anon, authenticated, service_role;

create function private.brand_ip_annual_validate_observation()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  v_from date;
  v_through date;
begin
  select c.source_from, c.source_through into v_from, v_through
  from private.brand_ip_annual_captures c
  where c.tenant_id = new.tenant_id and c.capture_id = new.capture_id;
  if not found then
    raise exception using errcode = '23503', message = 'BRAND_IP_ANNUAL_CAPTURE_NOT_FOUND';
  end if;
  if new.created_on < v_from or new.created_on > v_through then
    raise exception using errcode = '23514', message = 'BRAND_IP_ANNUAL_DATE_OUTSIDE_CAPTURE';
  end if;
  if (cardinality(new.shop_ids) > 0 and
        (array_ndims(new.shop_ids) <> 1 or array_lower(new.shop_ids, 1) <> 1))
    or exists (select 1 from pg_catalog.unnest(new.shop_ids) as ids(id)
      where ids.id is null or ids.id !~ '^[1-9][0-9]{0,31}$')
    or cardinality(new.shop_ids) <> (select count(distinct ids.id)
      from pg_catalog.unnest(new.shop_ids) as ids(id)) then
    raise exception using errcode = '23514', message = 'BRAND_IP_ANNUAL_SHOP_IDS_INVALID';
  end if;
  return new;
end;
$$;

create function private.brand_ip_annual_assert_capture_count()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  v_expected integer;
  v_actual bigint;
begin
  select c.expected_cases into v_expected
  from private.brand_ip_annual_captures c
  where c.tenant_id = new.tenant_id and c.capture_id = new.capture_id;
  select count(*) into v_actual
  from private.brand_ip_annual_case_observations o
  where o.tenant_id = new.tenant_id and o.capture_id = new.capture_id;
  if v_expected is null or v_actual <> v_expected then
    raise exception using errcode = '23514', message = 'BRAND_IP_ANNUAL_CAPTURE_COUNT_MISMATCH';
  end if;
  return null;
end;
$$;

create function private.brand_ip_annual_reject_mutation()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  raise exception using errcode = '55000', message = 'BRAND_IP_ANNUAL_IMMUTABLE';
end;
$$;

revoke all on function private.brand_ip_annual_validate_observation()
  from public, anon, authenticated, service_role;
revoke all on function private.brand_ip_annual_assert_capture_count()
  from public, anon, authenticated, service_role;
revoke all on function private.brand_ip_annual_reject_mutation()
  from public, anon, authenticated, service_role;

create trigger brand_ip_annual_observation_validate
  before insert on private.brand_ip_annual_case_observations
  for each row execute function private.brand_ip_annual_validate_observation();

-- Deferred checks allow header-then-observations insertion but reject a partially
-- imported capture at transaction end, including a later append to a sealed one.
create constraint trigger brand_ip_annual_capture_complete
  after insert on private.brand_ip_annual_captures
  deferrable initially deferred for each row
  execute function private.brand_ip_annual_assert_capture_count();
create constraint trigger brand_ip_annual_observations_complete
  after insert on private.brand_ip_annual_case_observations
  deferrable initially deferred for each row
  execute function private.brand_ip_annual_assert_capture_count();

-- These triggers prevent changes; this migration performs no destructive DML.
create trigger brand_ip_annual_captures_immutable
  before update or delete or truncate on private.brand_ip_annual_captures
  for each statement execute function private.brand_ip_annual_reject_mutation();
create trigger brand_ip_annual_observations_immutable
  before update or delete or truncate on private.brand_ip_annual_case_observations
  for each statement execute function private.brand_ip_annual_reject_mutation();

comment on table private.brand_ip_annual_captures is
  'Immutable MY Shopee Brand IP annual analytics source captures. Not operational case-log imports. Source completeness beyond expected-case equality requires verified Portal pagination/range evidence.';
comment on table private.brand_ip_annual_case_observations is
  'Private source observations for one annual capture. Nullable store means unresolved ownership; never expands ordinary-user store scope. Does not feed Cases Reported or CSV.';
comment on column private.brand_ip_annual_case_observations.source_brand is
  'Optional original Portal brand label for provenance and manual ownership review; not a canonical store key.';
comment on column private.brand_ip_annual_case_observations.shop_ids_complete is
  'True only when the source supplies all actual shop IDs for this case. Summed per-case seller counts are not unique sellers.';
