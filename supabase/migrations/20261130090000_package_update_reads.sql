create table public.package_update_reads (
  tenant_id text not null,
  user_id bigint not null,
  package_version_id text not null references public.package_versions(id),
  read_at timestamptz not null default now(),
  primary key (tenant_id, user_id, package_version_id),
  foreign key (tenant_id, user_id) references public.customer_users(tenant_id, id)
);

alter table public.package_update_reads enable row level security;
revoke all on table public.package_update_reads from public, anon, authenticated, service_role;
