import {getChatGPTUser} from "../../chatgpt-auth";
import {assertDeploymentIsolation} from "../../deployment-isolation";
import {canonicalStoreId} from "../../live-calendar-model";
import {restStoreAccessIds} from "../../store-access";
import {supabaseRest} from "../../supabase-rest";
import {demoMonths, getVoucherPreview, voucherPreviewPeriods, voucherTypes} from "../../voucher-preview-data";

export const dynamic = "force-dynamic";

type Membership = {id: number; tenant_id: string; role: "superadmin" | "customer" | "manager"; active: boolean};
type Store = {id: string; name: string; display_name: string | null; service_status_version: number};
type Grant = {store_id: string; service_access_version: number};

const response = (data: unknown, status = 200) =>
  Response.json(data, {status, headers: {"Cache-Control": "private, no-store"}});

export async function GET(request: Request) {
  try {
    if (assertDeploymentIsolation() !== "staging") return response({error: "Report unavailable."}, 404);
    const actor = await getChatGPTUser();
    if (!actor) return response({error: "Sign in to view this report."}, 401);

    const params = new URL(request.url).searchParams;
    const storeId = params.get("store") ?? "all";
    const period = params.get("period") ?? "last-three";
    const type = params.get("type") ?? "all";
    if (!storeId || storeId.length > 200 || !voucherPreviewPeriods.some(month => month === period)
      || (type !== "all" && !voucherTypes.some(value => value === type))) return response({error: "Invalid report filters."}, 400);

    const [member] = await supabaseRest<Membership[]>(
      "customer_users?" + new URLSearchParams({select: "id,tenant_id,role,active", email: "eq." + actor.email.toLowerCase(), limit: "1"}),
    );
    if (!member?.active) return response({error: "Report access denied."}, 403);
    const tenant = "eq." + member.tenant_id;
    const [[workspace], assignedIds, stores, grants] = await Promise.all([
      supabaseRest<{active: boolean}[]>("tenants?" + new URLSearchParams({select: "active", id: tenant, limit: "1"})),
      restStoreAccessIds(member),
      supabaseRest<Store[]>("stores?" + new URLSearchParams({select: "id,name,display_name,service_status_version",
        tenant_id: tenant, platform: "eq.Shopee MY", service_status: "eq.active", order: "name.asc"})),
      member.role === "superadmin" ? Promise.resolve([]) : supabaseRest<Grant[]>(
        "user_store_access?" + new URLSearchParams({select: "store_id,service_access_version", user_id: "eq." + member.id, enabled: "eq.true"}),
      ),
    ]);
    if (!workspace?.active) return response({error: "Report access denied."}, 403);

    const currentGrants = new Set(grants.map(grant => JSON.stringify([canonicalStoreId(grant.store_id), grant.service_access_version])));
    const allowed = stores.filter(store => canonicalStoreId(store.id) === store.id && assignedIds.has(store.id)
      && (member.role === "superadmin" || currentGrants.has(JSON.stringify([store.id, store.service_status_version]))))
      .map(store => ({id: store.id, name: store.display_name ?? store.name}));
    const scope = storeId === "all" ? allowed : allowed.filter(store => store.id === storeId);
    if (storeId !== "all" && !scope.length) return response({error: "Store access denied."}, 403);

    return response({stores: allowed, ...getVoucherPreview(period === "last-three" ? demoMonths : [period], scope, type)});
  } catch {
    return response({error: "Could not load voucher performance. Please try again."}, 503);
  }
}
