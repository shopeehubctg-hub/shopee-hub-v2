import { accountSecurityGate } from "../../../../account-security-server";
import { assertDeploymentIsolation } from "../../../../deployment-isolation";
import { canonicalStoreId } from "../../../../live-calendar-model";
import { isMarket, type MarketCode } from "../../../../markets";
import { permissionManagement } from "../../../../permission-management";
import { parseStoreAccountSetup } from "../../../../store-account-setup-server";
import { supabaseRest } from "../../../../supabase-rest";

export const dynamic = "force-dynamic";

type Company = { name: string | null; needsConfirmation: boolean; market: MarketCode; projectVersion: string; accountVersion: string };
const reply = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
const validId = (id: unknown): id is string => typeof id === "string" && id.length > 0 && id.length <= 200 && canonicalStoreId(id) === id;
const saveId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const validProjectVersion = (value: unknown): value is string => typeof value === "string" && /^[1-9]\d{0,17}$/.test(value);

function failure(error: unknown) {
  const message = error instanceof Error ? error.message : "";
  if (/STORE_ACCESS_DENIED|ACCOUNT_ACCESS_DENIED/.test(message)) return reply({ error: "Super Admin access is required." }, 403);
  if (/STORE_NOT_FOUND|STORE_PROJECT_NOT_FOUND/.test(message)) return reply({ error: "This store has no pending billing setup." }, 404);
  if (/STORE_PROJECT_(COMPANY|VERSION)_CONFLICT|ACCOUNT_VERSION_CONFLICT/.test(message)) return reply({ error: "This project or billing setup changed. Close and reopen the form before saving." }, 409);
  if (/ACCOUNT_REQUEST_CONFLICT|ACCOUNT_CARD_|RATE_CARD_/.test(message)) return reply({ error: "The Rate Card or billing request changed. Review the configuration and try again." }, 409);
  if (/STORE_SETUP_INVALID|ACCOUNT_INVALID|ACCOUNT_PAST_MONTH/.test(message)) return reply({ error: "Check the project company, billing terms and effective month." }, 400);
  return reply({ error: "The billing setup could not be confirmed. Try again to check the same request." }, 503);
}

async function billingAccess(request?: Request) {
  if (assertDeploymentIsolation() === "local") return { error: reply({ error: "Billing setup is unavailable here." }, 503) };
  const auth = await permissionManagement(request);
  if ("error" in auth) return auth;
  if (!auth.isSuperAdmin) return { error: reply({ error: "Super Admin access is required." }, 403) };
  const locked = await accountSecurityGate();
  if (locked) return { error: locked };
  return { identity: { p_tenant: auth.member.tenant_id, p_actor: auth.actor } };
}

export async function GET(request: Request) {
  try {
    const auth = await billingAccess();
    if ("error" in auth) return auth.error;
    const id = new URL(request.url).searchParams.get("storeId");
    if (!validId(id)) return reply({ error: "Choose a store." }, 400);
    const company = await supabaseRest<Company>("rpc/deferred_store_billing_company", {
      method: "POST",
      body: JSON.stringify({ ...auth.identity, p_store_id: id }),
    });
    return reply({ company });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request) {
  try {
    const auth = await billingAccess(request);
    if ("error" in auth) return auth.error;
    const body = await request.json().catch(() => null);
    if (!body || !validId(body.storeId) || !isMarket(body.market) || !validProjectVersion(body.projectVersion) ||
        typeof body.accountVersion !== "string" || !/^(0|[1-9]\d{0,17})$/.test(body.accountVersion) ||
        typeof body.requestId !== "string" || !saveId.test(body.requestId)) {
      return reply({ error: "Open a store and review the billing setup before saving." }, 400);
    }
    let setup;
    try {
      setup = parseStoreAccountSetup(body.setup, body.market);
    } catch (error) {
      return reply({ error: error instanceof Error ? error.message : "Check the billing setup." }, 400);
    }
    const saved = await supabaseRest<{ id: string; version: string }>("rpc/complete_deferred_store_billing", {
      method: "POST",
      body: JSON.stringify({
        ...auth.identity, p_store_id: body.storeId, p_setup: setup,
        p_expected_project_version: body.projectVersion, p_expected_account_version: body.accountVersion, p_request_id: body.requestId,
      }),
    });
    return reply({ saved });
  } catch (error) {
    return failure(error);
  }
}
