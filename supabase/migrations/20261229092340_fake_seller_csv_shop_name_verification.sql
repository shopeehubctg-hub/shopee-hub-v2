alter table public.fake_seller_case_item_details
  add column if not exists shop_name_source text check (shop_name_source in ('case_export_shop_id','shopee_public_shop')),
  add column if not exists shop_name_verified_at timestamptz;
