create table public.voucher_performance_observations (
  tenant_id text not null,
  store_id text not null,
  cohort_month date not null check (extract(day from cohort_month) = 1),
  voucher_code text not null check (voucher_code ~ '^[A-Z0-9_-]+$'),
  observed_at timestamptz not null,
  voucher_id text,
  voucher_name text not null,
  face_value text,
  fixed_amount_cents integer check (fixed_amount_cents > 0),
  issued integer check (issued >= 0),
  used integer check (used >= 0),
  source_tab text not null,
  source_row integer not null check (source_row > 0),
  primary key (tenant_id, store_id, cohort_month, voucher_code, observed_at),
  foreign key (tenant_id, store_id) references public.stores (tenant_id, id)
);

create table public.voucher_performance_coverage (
  tenant_id text not null,
  store_id text not null,
  cohort_month date not null check (extract(day from cohort_month) = 1),
  observed_at timestamptz not null,
  coverage text not null check (coverage in ('complete', 'partial', 'unavailable', 'pending')),
  source_tab text not null,
  source_row integer not null check (source_row > 0),
  primary key (tenant_id, store_id, cohort_month, observed_at),
  foreign key (tenant_id, store_id) references public.stores (tenant_id, id)
);

alter table public.voucher_performance_observations enable row level security;
alter table public.voucher_performance_coverage enable row level security;
revoke all on public.voucher_performance_observations, public.voucher_performance_coverage from public, anon, authenticated, service_role;
grant select on public.voucher_performance_observations, public.voucher_performance_coverage to service_role;

comment on table public.voucher_performance_observations is
  'Shopee Malaysia Co-Fund voucher observations in MYR from workbook 1dQrFhDwUgoNN3r_gFt9bl8p98GG0S4t2xciFDkhvwSE.';
comment on table public.voucher_performance_coverage is
  'Store and month verification from the Shopee Malaysia Co-Fund source workbook.';
