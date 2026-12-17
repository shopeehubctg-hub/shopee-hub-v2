create table private.trademark_store_assignments (
  tenant_id text not null,
  jurisdiction text not null,
  trademark_id_key text not null,
  registration_version integer not null,
  store_id text not null,
  assigned_by bigint not null,
  assigned_at timestamptz not null default now(),
  primary key (tenant_id, jurisdiction, trademark_id_key, store_id),
  foreign key (tenant_id, jurisdiction, trademark_id_key, registration_version)
    references private.trademark_registrations (tenant_id, jurisdiction, trademark_id_key, version),
  foreign key (tenant_id, store_id) references public.stores (tenant_id, id)
);
create index trademark_store_assignments_store_idx
  on private.trademark_store_assignments (tenant_id, store_id);
alter table private.trademark_store_assignments enable row level security;
revoke all on private.trademark_store_assignments from public, anon, authenticated, service_role;
comment on table private.trademark_store_assignments is
  'Append-only assignment of existing tenant trademark registrations to canonical stores. Does not grant store access.';
