import "server-only";
import { getChatGPTUser } from "./chatgpt-auth";
import { deploymentTarget } from "./deployment-isolation";
import { OVERVIEW_PAYMENT_GATEWAY_PERMISSION } from "./module-permissions";
import type { PermissionMember } from "./permission-management";
import { restStoreAccessIds } from "./store-access";
import { supabaseRest } from "./supabase-rest";
import { normalizePaymentReport } from "./payment-gateway-model.mjs";
import { accountSelectorCandidates } from "./account-selector";
import { canonicalStoreId } from "./live-calendar-model";
import auditedRoster from "./account-roster-data.json";

type Store = { id: string; name: string; display_name: string | null; platform: string; service_status_version: string };
type PaymentMember = Pick<PermissionMember, "id" | "tenant_id" | "role" | "active" | "store_access_mode">;
export type Version = {
  report_month: string; version: number; source_hash: string; source_updated_at: string;
  report: unknown; workbook_id: string | null; workbook_sheet_gid: number | null; published_at: string;
};
const fixedStaging = "shopee-hub-v2-260731-git-cod-e05b8d-shopeehubctg-5199s-projects.vercel.app";
// Acc & Finance seller usernames verified against the Staging Store IDs on 5 December 2026.
const verifiedSellerIds = new Map([
  ["supu.com.my", "shopee-supu"],
  ["jeeroul_my", "shopee-jeeroul-by-ctg4u"],
  ["humeal_my", "shopee-naturelish-humeal-by-ctg4u"],
]);
export const paymentResponse = (value: unknown, status = 200) =>
  Response.json(value, { status, headers: { "Cache-Control": "private, no-store" } });

export function resolvePaymentUsername<T extends Pick<Store, "id" | "name"> & { tenant_id: string }>(
  tenant: string, username: string, stores: T[],
) {
  if (tenant !== auditedRoster.tenantId) return null;
  const byId = new Map(stores.filter(store => store.tenant_id === tenant && canonicalStoreId(store.id) === store.id)
    .map(store => [store.id, store]));
  const names = new Map([...byId].map(([id, store]) => [id, store.name]));
  const key = username.toLowerCase();
  const ids = new Set<string>();
  const verified = verifiedSellerIds.get(key);
  if (verified) ids.add(verified);
  for (const row of auditedRoster.rows) {
    if (row.market !== "MY" && row.market !== "SG") continue;
    for (const candidate of accountSelectorCandidates(row.candidates, row.market, names)) {
      if (candidate.username.toLowerCase() === key && candidate.storeId) ids.add(candidate.storeId);
    }
  }
  return ids.size === 1 ? byId.get([...ids][0]) ?? null : null;
}

export function paymentStoreMarket(tenant: string, store: Pick<Store, "id" | "platform">) {
  const explicit = /^Shopee (MY|SG|TH|PH)$/.exec(store.platform);
  if (explicit) return explicit[1];
  if (store.platform !== "Shopee" || tenant !== auditedRoster.tenantId) return null;
  const markets = new Set(auditedRoster.rows.flatMap((row) =>
    (row.market === "MY" || row.market === "SG")
      && accountSelectorCandidates(row.candidates, row.market, new Map([[store.id, store.id]])).some(candidate => candidate.storeId === store.id)
      ? [row.market] : [],
  ));
  return markets.size === 1 ? [...markets][0] : null;
}

export async function authorizePaymentStore(storeId: string) {
  const actor = await getChatGPTUser();
  if (!actor) return { error: paymentResponse({ error: "Authentication required." }, 401) };
  const [member] = await supabaseRest<PaymentMember[]>(
    `customer_users?select=id,tenant_id,role,active,store_access_mode&email=eq.${encodeURIComponent(actor.email.toLowerCase())}&limit=1`,
  );
  if (!member?.active) return { error: paymentResponse({ error: "Store access denied." }, 403) };
  if (member.role !== "superadmin") {
    const modules = await supabaseRest<string[]>("rpc/permission_effective_modules", {
      method: "POST", body: JSON.stringify({ p_tenant: member.tenant_id, p_user_id: member.id }),
    });
    if (!modules.includes("overview") || !modules.includes(OVERVIEW_PAYMENT_GATEWAY_PERMISSION.id)) {
      return { error: paymentResponse({ error: `${OVERVIEW_PAYMENT_GATEWAY_PERMISSION.label} access is required.` }, 403) };
    }
  }
  const tenant = encodeURIComponent(member.tenant_id);
  const [tenants, stores, storeIds] = await Promise.all([
    supabaseRest<Array<{ active: boolean }>>(`tenants?select=active&id=eq.${tenant}&limit=1`),
    supabaseRest<Store[]>(`stores?select=id,name,display_name,platform,service_status_version::text&tenant_id=eq.${tenant}&id=eq.${encodeURIComponent(storeId)}&limit=1`),
    restStoreAccessIds(member),
  ]);
  const store = stores[0];
  if (!tenants[0]?.active || !store || paymentStoreMarket(member.tenant_id, store) !== "MY" || !storeIds.has(storeId)) {
    return { error: paymentResponse({ error: "Store access denied." }, 403) };
  }
  if (member.role !== "superadmin" && member.store_access_mode === "all") {
    const [assignment] = await supabaseRest<Array<{ store_id: string }>>(
      `user_store_access?select=store_id&user_id=eq.${member.id}&store_id=eq.${encodeURIComponent(storeId)}&enabled=eq.true&service_access_version=eq.${encodeURIComponent(store.service_status_version)}&limit=1`,
    );
    if (assignment?.store_id !== storeId) return { error: paymentResponse({ error: "Store access denied." }, 403) };
  }
  return { store, member };
}

const baseQuery = (tenant: string, store: string) =>
  `tenant_id=eq.${encodeURIComponent(tenant)}&store_id=eq.${encodeURIComponent(store)}`;

export async function currentPaymentVersion(tenant: string, store: string, month: string) {
  const bounds = baseQuery(tenant, store);
  const [row] = await supabaseRest<Version[]>(
    `store_payment_report_versions?select=report_month,version,source_hash,source_updated_at,report,workbook_id,workbook_sheet_gid,published_at&${bounds}&report_month=eq.${month}-01&order=version.desc&limit=1`,
  );
  return row;
}

export async function paymentMonths(tenant: string, store: string) {
  const rows = await supabaseRest<Array<{ report_month: string }>>("rpc/store_payment_report_months", {
    method: "POST", body: JSON.stringify({ p_tenant: tenant, p_store: store }),
  });
  return rows.map(({ report_month }) => report_month.slice(0, 7));
}

const samples = {
  "shopee-agepros-by-swissmed": { month: "2026-11", totalOrders: 48, methods: [{ label: "Credit / Debit Card", orders: 22 }, { label: "SPayLater", orders: 16 }, { label: "Online Banking", orders: 10 }], installments: [{ label: "1x", orders: 4 }, { label: "3x", orders: 10 }, { label: "6x", orders: 2 }] },
  "shopee-naturelish-humeal-by-ctg4u": { month: "2026-11", totalOrders: 24, methods: [{ label: "Online Banking", orders: 14 }, { label: "Credit / Debit Card", orders: 10 }], installments: [] },
};

export function stagingPaymentExample(request: Request, member: PaymentMember, storeId: string, month: string) {
  if (member.role !== "superadmin" || deploymentTarget() !== "staging" || new URL(request.url).hostname !== fixedStaging) return null;
  const sample = samples[storeId as keyof typeof samples];
  if (!sample) return null;
  return { months: [sample.month, "2026-10"], report: month === sample.month ? normalizePaymentReport(sample) : null };
}
