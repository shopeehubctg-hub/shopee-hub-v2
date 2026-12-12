import { assertDeploymentIsolation } from "../../../deployment-isolation";
import { canonicalStoreId } from "../../../live-calendar-model";
import { isMarket } from "../../../markets";
import { permissionManagement } from "../../../permission-management";
import { parseStoreDetails } from "../../../store-directory";
import { proposedStoreId } from "../../../store-registration";
import { supabaseRest } from "../../../supabase-rest";

export const dynamic = "force-dynamic";

const saveId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const accepted = new Set(["anchorId", "projectName", "name", "market", "details", "expectedProjectId", "expectedProjectVersion", "requestId"]);
const detailKeys = new Set(["projectLinks", "storeGroupLink", "googleDriveLink", "adsTopUpOwner"]);
const reply = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
const normalize = (value: unknown) => typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";

export async function POST(request: Request) {
  try {
    if (assertDeploymentIsolation() === "local") return reply({ error: "Store registration is unavailable here." }, 503);
    const auth = await permissionManagement(request);
    if ("error" in auth) return auth.error;
    if (!auth.isSuperAdmin && auth.member.role !== "manager") return reply({ error: "Store management access is required." }, 403);

    const text = await request.text();
    if (text.length > 50000) return reply({ error: "The store details are too long." }, 400);
    const body = JSON.parse(text) as Record<string, unknown> | null;
    if (!body || Array.isArray(body) || !Object.keys(body).every(key => accepted.has(key))) {
      return reply({ error: "Enter store details only. Billing is set up after the store is created." }, 400);
    }

    const anchorId = body.anchorId === undefined ? null : body.anchorId;
    const validAnchor = anchorId === null || typeof anchorId === "string" && anchorId.length > 0 &&
      anchorId.length <= 200 && canonicalStoreId(anchorId) === anchorId;
    const expectedProjectId = body.expectedProjectId;
    const expectedProjectVersion = body.expectedProjectVersion;
    const validProject = typeof expectedProjectVersion === "string" && /^(0|[1-9]\d{0,17})$/.test(expectedProjectVersion) &&
      (expectedProjectVersion === "0" ? expectedProjectId === null :
        anchorId !== null && typeof expectedProjectId === "string" && saveId.test(expectedProjectId));
    const projectName = normalize(body.projectName);
    const name = normalize(body.name);
    if (!validAnchor || !validProject || (anchorId === null ? !projectName : projectName !== "") || projectName.length > 120 ||
        !name || name.length > 120 || !isMarket(body.market) || typeof body.requestId !== "string" || !saveId.test(body.requestId)) {
      return reply({ error: "Check the project, store name and market before creating the store." }, 400);
    }
    if (typeof anchorId === "string" && !auth.storeIds.includes(anchorId)) {
      return reply({ error: "You do not have access to this project’s store." }, 403);
    }
    const rawDetails = body.details ?? {};
    if (typeof rawDetails !== "object" || Array.isArray(rawDetails) || !Object.keys(rawDetails).every(key => detailKeys.has(key))) {
      return reply({ error: "Check the store links." }, 400);
    }
    const details = parseStoreDetails(rawDetails as Record<string, unknown>);
    if ("error" in details) return reply({ error: details.error }, 400);

    const result = await supabaseRest<{ id: string; name: string; market: string }>("rpc/create_operational_storefront", {
      method: "POST",
      body: JSON.stringify({
        p_tenant: auth.member.tenant_id,
        p_actor: auth.actor,
        p_anchor_id: anchorId,
        p_project_name: anchorId === null ? projectName : null,
        p_store_id: proposedStoreId(name),
        p_store_name: name,
        p_market: body.market,
        p_details: details.value,
        p_expected_project_id: expectedProjectId,
        p_expected_project_version: expectedProjectVersion,
        p_request_id: body.requestId,
      }),
    });
    return reply({ store: result }, 201);
  } catch (error) {
    if (error instanceof SyntaxError) return reply({ error: "Enter valid store details." }, 400);
    const message = error instanceof Error ? error.message : "";
    if (/STORE_ACCESS_DENIED|ACCOUNT_ACCESS_DENIED/.test(message)) return reply({ error: "You do not have access to add a store to this project." }, 403);
    if (/STORE_DUPLICATE|23505/.test(message)) return reply({ error: "This store or project name is already in use. Open the existing project to add another store." }, 409);
    if (/STORE_PROJECT_(VERSION_CONFLICT|NOT_FOUND)|ACCOUNT_REQUEST_CONFLICT/.test(message)) return reply({ error: "The project changed. Reopen the form before adding this store." }, 409);
    if (/STORE_(SETUP|DETAILS)_INVALID/.test(message)) return reply({ error: "Check the store details." }, 400);
    return reply({ error: "The store could not be confirmed. Try again to check the same request." }, 503);
  }
}
