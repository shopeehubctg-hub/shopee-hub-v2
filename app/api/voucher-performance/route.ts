import {getChatGPTUser} from "../../chatgpt-auth";
import {assertDeploymentIsolation} from "../../deployment-isolation";
import {canonicalStoreId} from "../../live-calendar-model";
import {restStoreAccessIds} from "../../store-access";
import {supabaseRest} from "../../supabase-rest";
import {effectivePermissionModules} from "../../permission-management";
import {OVERVIEW_VOUCHER_PERFORMANCE_PERMISSION} from "../../module-permissions";
import {buildVoucherOverview, buildVoucherReport, voucherTypes, type VoucherCoverage, type VoucherObservation, type VoucherType} from "../../voucher-performance-data";

export const dynamic = "force-dynamic";

type Membership = {id: number; tenant_id: string; role: "superadmin" | "customer" | "manager"; active: boolean; module_access_mode: "custom" | "role_default"; can_view_voucher_performance: boolean; voucher_performance_override: boolean|null};
type Store = {id: string; name: string; display_name: string | null; service_status_version: number};
type Grant = {store_id: string; service_access_version: number};
type ModuleGrant = {module_id: string; enabled: boolean; additive_grant?: boolean};

async function scopedRows<T>(table: string, filters: URLSearchParams, select: string, order: string) {
  const rows: T[] = [];
  const pageSize = 500;
  for (let offset = 0; offset < 20_000; offset += pageSize) {
    const params = new URLSearchParams(filters);
    params.set("select",select);
    params.set("order",order);
    params.set("limit",String(pageSize));
    params.set("offset",String(offset));
    const page = await supabaseRest<T[]>(table + "?" + params);
    rows.push(...page);
    if (page.length < pageSize) return rows;
  }
  throw new Error("Voucher report exceeded its row limit.");
}

const response = (data: unknown, status = 200) =>
  Response.json(data, {status, headers: {"Cache-Control": "private, no-store"}});
const accessDenied = () => response({error: "Report access denied.", code: "voucher_access_denied"}, 403);
const malaysiaMonth = new Intl.DateTimeFormat("en-CA", {year: "numeric", month: "2-digit", timeZone: "Asia/Kuala_Lumpur"});

export async function GET(request: Request) {
  try {
    if (assertDeploymentIsolation() === "local") return response({error: "Report unavailable."}, 404);
    const actor = await getChatGPTUser();
    if (!actor) return response({error: "Sign in to view this report."}, 401);

    const params = new URL(request.url).searchParams;
    const storeId = params.get("store") ?? "all";
    const period = params.get("period") ?? "all";
    const type = params.get("type") ?? "all";
    const summaryOnly = params.get("view") === "summary";
    if (!storeId || storeId.length > 200 || (period !== "all" && period !== "last-three" && !/^20\d{2}-(0[1-9]|1[0-2])$/.test(period))
      || (type !== "all" && !voucherTypes.some(value => value === type))) return response({error: "Invalid report filters."}, 400);

    const [member] = await supabaseRest<Membership[]>(
      "customer_users?" + new URLSearchParams({select: "id,tenant_id,role,active,module_access_mode,can_view_voucher_performance,voucher_performance_override", email: "eq." + actor.email.toLowerCase(), limit: "1"}),
    );
    if (!member?.active) return accessDenied();
    const tenant = "eq." + member.tenant_id;
    const [[workspace], assignedIds, stores, grants, tenantModules, userModules] = await Promise.all([
      supabaseRest<{active: boolean; voucher_performance_default: boolean}[]>("tenants?" + new URLSearchParams({select: "active,voucher_performance_default", id: tenant, limit: "1"})),
      restStoreAccessIds(member),
      supabaseRest<Store[]>("stores?" + new URLSearchParams({select: "id,name,display_name,service_status_version",
        tenant_id: tenant, platform: 'in.(Shopee,"Shopee MY")', service_status: "eq.active", order: "name.asc"})),
      member.role === "superadmin" ? Promise.resolve([]) : supabaseRest<Grant[]>(
        "user_store_access?" + new URLSearchParams({select: "store_id,service_access_version", user_id: "eq." + member.id, enabled: "eq.true"}),
      ),
      member.role === "superadmin" ? Promise.resolve([]) : supabaseRest<ModuleGrant[]>(
        "tenant_module_permissions?" + new URLSearchParams({select: "module_id,enabled", tenant_id: tenant}),
      ),
      member.role === "superadmin" ? Promise.resolve([]) : supabaseRest<ModuleGrant[]>(
        "user_module_permissions?" + new URLSearchParams({select: "module_id,enabled,additive_grant", user_id: "eq." + member.id}),
      ),
    ]);
    if (!workspace?.active || !effectivePermissionModules(member,tenantModules,userModules,workspace.voucher_performance_default).includes(OVERVIEW_VOUCHER_PERFORMANCE_PERMISSION.id))
      return accessDenied();

    const currentGrants = new Set(grants.map(grant => JSON.stringify([canonicalStoreId(grant.store_id), grant.service_access_version])));
    const allowed = stores.filter(store => canonicalStoreId(store.id) === store.id && assignedIds.has(store.id)
      && (member.role === "superadmin" || currentGrants.has(JSON.stringify([store.id, store.service_status_version]))))
      .map(store => ({id: store.id, name: store.display_name ?? store.name}));
    const scope = storeId === "all" ? allowed : allowed.filter(store => store.id === storeId);
    if (storeId !== "all" && !scope.length) return response({error: "Store access denied."}, 403);

    const filters = new URLSearchParams({tenant_id: tenant, store_id: "in.(" + scope.map(store => JSON.stringify(store.id)).join(",") + ")"});
    const [observations, coverage] = scope.length ? await Promise.all([
      scopedRows<VoucherObservation>("voucher_performance_observations",filters,
        "store_id,cohort_month,voucher_code,voucher_name,face_value,fixed_amount_cents,issued,used,observed_at,claim_starts_at,claim_ends_at,use_starts_at,use_ends_at",
        "store_id,cohort_month,voucher_code,observed_at"),
      scopedRows<VoucherCoverage>("voucher_performance_coverage",filters,
        "store_id,cohort_month,coverage,observed_at","store_id,cohort_month,observed_at"),
    ]) : [[],[]];
    const report = buildVoucherReport(scope, observations, coverage, summaryOnly ? "all" : period, summaryOnly ? "all" : type as "all" | VoucherType);
    if (summaryOnly) return response(buildVoucherOverview(report.comparison, malaysiaMonth.format(new Date())));
    return response({stores: allowed, ...report});
  } catch {
    return response({error: "Could not load voucher performance. Please try again."}, 503);
  }
}
