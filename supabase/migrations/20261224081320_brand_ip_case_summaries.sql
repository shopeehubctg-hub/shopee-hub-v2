create table private.brand_ip_case_summaries (
  tenant_id text not null,
  case_id text not null check (case_id ~ '^[0-9]{1,32}$'),
  store_id text not null,
  brand text not null check (char_length(btrim(brand)) between 1 and 100),
  project text not null check (char_length(btrim(project)) between 1 and 100),
  registration_no text not null check (registration_no ~ '^[A-Z0-9][A-Z0-9 -]{0,39}$'),
  created_at timestamptz not null,
  source_updated_at timestamptz not null check (source_updated_at >= created_at),
  status text not null check (status in ('Approved','Partially Approved','Rejected','Under Review','Withdrawn')),
  seller_count integer not null,
  listing_count integer not null check (listing_count between 1 and 1000),
  approved_listings integer not null,
  rejected_listings integer not null,
  primary key (tenant_id, case_id),
  foreign key (tenant_id, store_id) references public.stores (tenant_id, id),
  check (seller_count between 1 and listing_count),
  check (approved_listings between 0 and listing_count and rejected_listings between 0 and listing_count
    and approved_listings + rejected_listings <= listing_count)
);

create index brand_ip_case_summaries_store_idx
  on private.brand_ip_case_summaries (tenant_id, store_id, created_at desc);

alter table private.brand_ip_case_summaries enable row level security;
revoke all on private.brand_ip_case_summaries from public, anon, authenticated, service_role;
