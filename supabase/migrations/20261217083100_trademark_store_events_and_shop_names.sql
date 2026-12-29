create table private.trademark_store_assignment_events (
  id bigint generated always as identity primary key,
  tenant_id text not null,
  jurisdiction text not null,
  trademark_id_key text not null,
  registration_version integer not null,
  store_id text not null,
  active boolean not null,
  actor_id bigint not null,
  request_id uuid not null,
  request_hash text not null,
  recorded_at timestamptz not null default now(),
  unique (tenant_id, jurisdiction, trademark_id_key, request_id, store_id),
  foreign key (tenant_id, jurisdiction, trademark_id_key, store_id)
    references private.trademark_store_assignments (tenant_id, jurisdiction, trademark_id_key, store_id),
  foreign key (tenant_id, jurisdiction, trademark_id_key, registration_version)
    references private.trademark_registrations (tenant_id, jurisdiction, trademark_id_key, version)
);

create index trademark_assignment_events_store_idx
  on private.trademark_store_assignment_events (tenant_id, jurisdiction, trademark_id_key, store_id, id desc);
create index trademark_assignment_events_revision_idx
  on private.trademark_store_assignment_events (tenant_id, jurisdiction, trademark_id_key, id desc);
create index trademark_assignment_events_registration_idx
  on private.trademark_store_assignment_events (tenant_id, jurisdiction, trademark_id_key, registration_version);

alter table private.trademark_store_assignment_events enable row level security;
revoke all on private.trademark_store_assignment_events from public, anon, authenticated, service_role;
revoke all on sequence private.trademark_store_assignment_events_id_seq from public, anon, authenticated, service_role;

create view private.active_trademark_store_assignments with (security_invoker = true) as
select a.*
from private.trademark_store_assignments a
left join lateral (
  select e.active
  from private.trademark_store_assignment_events e
  where e.tenant_id=a.tenant_id and e.jurisdiction=a.jurisdiction
    and e.trademark_id_key=a.trademark_id_key and e.store_id=a.store_id
  order by e.id desc limit 1
) state on true
where coalesce(state.active,true);

revoke all on private.active_trademark_store_assignments from public, anon, authenticated, service_role;

alter table public.fake_seller_case_item_details
  add column shop_name_source text check (shop_name_source in ('case_export_shop_id','shopee_public_shop')),
  add column shop_name_verified_at timestamptz;
