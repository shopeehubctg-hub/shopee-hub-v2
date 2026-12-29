-- Immutable, source-backed store components of an annual case observation.
-- The parent remains the sole tenant-wide aggregate. This does not change the
-- operational case log, CSV data, store grants, or existing case observations.
-- Import header, parents, and every component atomically; exact replay compares
-- values and uses INSERT ... ON CONFLICT DO NOTHING, never an UPDATE.

alter table private.brand_ip_annual_captures
  add column expected_store_observations integer not null default 0
    check (expected_store_observations >= 0);

create table private.brand_ip_annual_case_store_observations (
  tenant_id text not null,
  capture_id uuid not null,
  case_id text not null,
  store_id text not null,
  reported_count integer not null check (reported_count > 0),
  approved_count integer not null check (approved_count >= 0),
  rejected_count integer not null check (rejected_count >= 0),
  shop_ids text[] not null default '{}'::text[],
  shop_ids_complete boolean not null default false,
  primary key (tenant_id, capture_id, case_id, store_id),
  foreign key (tenant_id, capture_id, case_id)
    references private.brand_ip_annual_case_observations (tenant_id, capture_id, case_id),
  foreign key (tenant_id, store_id) references public.stores (tenant_id, id),
  check (approved_count::bigint + rejected_count::bigint <= reported_count::bigint),
  check (cardinality(shop_ids) <= reported_count),
  check (not shop_ids_complete or cardinality(shop_ids) > 0)
);

-- The primary key covers the parent FK. This index covers the canonical-store
-- FK and the tenant/store/capture projection without a duplicate prefix index.
create index brand_ip_annual_store_observations_store_idx
  on private.brand_ip_annual_case_store_observations
    (tenant_id, store_id, capture_id, case_id);

alter table private.brand_ip_annual_case_store_observations enable row level security;
revoke all on private.brand_ip_annual_case_store_observations
  from public, anon, authenticated, service_role;

create function private.brand_ip_annual_validate_store_observation()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  v_parent record;
begin
  select p.store_id, p.reported_count, p.shop_ids, c.expected_store_observations
  into v_parent
  from private.brand_ip_annual_case_observations p
  join private.brand_ip_annual_captures c
    on c.tenant_id = p.tenant_id and c.capture_id = p.capture_id
  where p.tenant_id = new.tenant_id and p.capture_id = new.capture_id
    and p.case_id = new.case_id;
  if not found then
    raise exception using errcode = '23503', message = 'BRAND_IP_ANNUAL_COMPONENT_PARENT_NOT_FOUND';
  end if;
  if v_parent.expected_store_observations = 0 then
    raise exception using errcode = '23514', message = 'BRAND_IP_ANNUAL_COMPONENTS_NOT_EXPECTED';
  end if;
  if v_parent.store_id is not null or v_parent.reported_count is null then
    raise exception using errcode = '23514', message = 'BRAND_IP_ANNUAL_COMPONENT_PARENT_INVALID';
  end if;
  if (cardinality(new.shop_ids) > 0 and
        (array_ndims(new.shop_ids) <> 1 or array_lower(new.shop_ids, 1) <> 1))
    or exists (select 1 from pg_catalog.unnest(new.shop_ids) as ids(id)
      where ids.id is null or ids.id !~ '^[1-9][0-9]{0,31}$')
    or cardinality(new.shop_ids) <> (select count(distinct ids.id)
      from pg_catalog.unnest(new.shop_ids) as ids(id))
    or not (new.shop_ids <@ v_parent.shop_ids) then
    raise exception using errcode = '23514', message = 'BRAND_IP_ANNUAL_COMPONENT_SHOP_IDS_INVALID';
  end if;
  return new;
end;
$$;

create function private.brand_ip_annual_assert_store_observation_counts()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  v_expected integer;
  v_actual bigint;
begin
  select c.expected_store_observations into v_expected
  from private.brand_ip_annual_captures c
  where c.tenant_id = new.tenant_id and c.capture_id = new.capture_id;
  select count(*) into v_actual
  from private.brand_ip_annual_case_store_observations s
  where s.tenant_id = new.tenant_id and s.capture_id = new.capture_id;
  if v_expected is null or v_actual <> v_expected then
    raise exception using errcode = '23514', message = 'BRAND_IP_ANNUAL_COMPONENT_COUNT_MISMATCH';
  end if;
  if exists (
    select 1
    from (
      select s.case_id, sum(s.reported_count::bigint) as reported,
        sum(s.approved_count::bigint) as approved,
        sum(s.rejected_count::bigint) as rejected,
        sum(s.reported_count::bigint - s.approved_count::bigint - s.rejected_count::bigint) as pending
      from private.brand_ip_annual_case_store_observations s
      where s.tenant_id = new.tenant_id and s.capture_id = new.capture_id
      group by s.case_id
    ) totals
    join private.brand_ip_annual_case_observations p
      on p.tenant_id = new.tenant_id and p.capture_id = new.capture_id and p.case_id = totals.case_id
    where p.store_id is not null or p.reported_count is null
      or totals.reported > p.reported_count::bigint
      or totals.approved > p.approved_count::bigint
      or totals.rejected > p.rejected_count::bigint
      or totals.pending > p.reported_count::bigint - p.approved_count::bigint - p.rejected_count::bigint
  ) then
    raise exception using errcode = '23514', message = 'BRAND_IP_ANNUAL_COMPONENT_TOTALS_EXCEED_PARENT';
  end if;
  return null;
end;
$$;

revoke all on function private.brand_ip_annual_validate_store_observation()
  from public, anon, authenticated, service_role;
revoke all on function private.brand_ip_annual_assert_store_observation_counts()
  from public, anon, authenticated, service_role;

create trigger brand_ip_annual_store_observation_validate
  before insert on private.brand_ip_annual_case_store_observations
  for each row execute function private.brand_ip_annual_validate_store_observation();

-- A sealed capture cannot later gain components: its expected count is immutable,
-- zero for old captures, and checked again after every component insertion.
create constraint trigger brand_ip_annual_capture_store_components_complete
  after insert on private.brand_ip_annual_captures
  deferrable initially deferred for each row
  execute function private.brand_ip_annual_assert_store_observation_counts();
create constraint trigger brand_ip_annual_store_components_complete
  after insert on private.brand_ip_annual_case_store_observations
  deferrable initially deferred for each row
  execute function private.brand_ip_annual_assert_store_observation_counts();

-- Prevention only; no destructive DML is performed by this migration.
create trigger brand_ip_annual_store_observations_immutable
  before update or delete or truncate on private.brand_ip_annual_case_store_observations
  for each statement execute function private.brand_ip_annual_reject_mutation();

comment on column private.brand_ip_annual_captures.expected_store_observations is
  'Exact component row count in this immutable capture, including verified single-store allocation with an unmapped residual. Zero preserves all earlier captures.';
comment on table private.brand_ip_annual_case_store_observations is
  'Verified disjoint listing allocations to canonical tenant stores for an unassigned annual case parent. The parent alone supplies Super Admin All Stores totals; scoped reads never fall back to parent when any components exist. Case status is derived in the application from scoped counts, not copied from another store.';
comment on column private.brand_ip_annual_case_store_observations.shop_ids is
  'Actual shop IDs belonging to this store component, a subset of parent evidence. One infringing shop may contain products from multiple stores; unique listing allocation must also be verified against the private source manifest during import.';
