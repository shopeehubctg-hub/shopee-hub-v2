-- Append-only evidence of a complete Seller Centre check. Each snapshot is a
-- store-wide list, including available and confirmed exhausted vouchers.
CREATE TABLE public.cofund_audit_snapshots (
  id bigserial PRIMARY KEY,
  tenant_id text NOT NULL REFERENCES public.tenants(id),
  store_id text NOT NULL REFERENCES public.stores(id),
  observed_at timestamptz NOT NULL,
  vouchers jsonb NOT NULL CHECK (jsonb_typeof(vouchers) = 'array'),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX cofund_audit_snapshots_identity_idx
  ON public.cofund_audit_snapshots (tenant_id, store_id, observed_at);
CREATE INDEX cofund_audit_snapshots_store_latest_idx
  ON public.cofund_audit_snapshots (tenant_id, store_id, observed_at, id);
ALTER TABLE public.cofund_audit_snapshots ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cofund_audit_snapshots FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON SEQUENCE public.cofund_audit_snapshots_id_seq FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.cofund_audit_snapshots TO service_role;
