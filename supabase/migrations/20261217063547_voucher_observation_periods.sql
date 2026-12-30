alter table public.voucher_performance_observations
  add column claim_starts_at timestamptz,
  add column claim_ends_at timestamptz,
  add column use_starts_at timestamptz,
  add column use_ends_at timestamptz,
  add constraint voucher_claim_period_order check (claim_starts_at <= claim_ends_at),
  add constraint voucher_use_period_order check (use_starts_at <= use_ends_at);
