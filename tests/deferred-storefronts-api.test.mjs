import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";

const mocks = new Map([
  ["deployment-isolation", "export const assertDeploymentIsolation = () => globalThis.storefrontApi.environment;"],
  ["permission-management", `export async function permissionManagement(request) {
    if (request && request.headers.get("origin") !== new URL(request.url).origin) {
      return {error: new Response(null, {status:403})};
    }
    return globalThis.storefrontApi.auth;
  }`],
  ["account-security-server", `export async function accountSecurityGate() {
    globalThis.storefrontApi.stepups++;
    return globalThis.storefrontApi.locked ? new Response(null, {status:423}) : null;
  }`],
  ["supabase-rest", `export async function supabaseRest(path, options) {
    globalThis.storefrontApi.calls.push({path, body: JSON.parse(options.body)});
    return globalThis.storefrontApi.response;
  }`],
]);

async function loadRoute(entry) {
  const compiled = await build({
    entryPoints: [entry], bundle: true, write: false, platform: "node", format: "esm",
    plugins: [{
      name: "storefront-route-mocks",
      setup(builder) {
        builder.onResolve({filter: /.*/}, ({path}) => {
          const key = path.split("/").at(-1);
          if (key === "server-only" || mocks.has(key)) return {path: key, namespace: "mock"};
        });
        builder.onLoad({filter: /.*/, namespace: "mock"}, ({path}) => ({contents: mocks.get(path) ?? ""}));
      },
    }],
  });
  return import(`data:text/javascript;base64,${Buffer.from(compiled.outputFiles[0].text).toString("base64")}`);
}

const [stores, billing] = await Promise.all([
  loadRoute("app/api/admin/storefronts/route.ts"),
  loadRoute("app/api/admin/storefronts/billing/route.ts"),
]);
const requestId = "00000000-0000-0000-0000-000000000001";
const anchorId = "shopee-qc-my";
const body = {anchorId, name: "QC Store SG", market: "SG", expectedProjectId: null, expectedProjectVersion: "0", requestId};
const post = (value, route = "", origin = "https://stage.test") =>
  new Request(`https://stage.test/api/admin/storefronts${route}`, {
    method: "POST",
    headers: {origin, "content-type": "application/json"},
    body: JSON.stringify(value),
  });

function setup(role = "manager") {
  const fixture = {
    auth: {actor: "qc@example.invalid", member: {tenant_id: "qc", role}, isSuperAdmin: role === "superadmin", storeIds: [anchorId]},
    environment: "staging", calls: [], stepups: 0, locked: true, response: {id: "shopee-qc-store-sg"},
  };
  globalThis.storefrontApi = fixture;
  return fixture;
}

test("an authorized Manager can register a new market even with Account locked", async () => {
  const fixture = setup();
  const response = await stores.POST(post(body));
  assert.equal(response.status, 201);
  assert.equal(fixture.stepups, 0);
  assert.equal(fixture.calls.length, 1);
  assert.deepEqual(fixture.calls[0], {
    path: "rpc/create_operational_storefront",
    body: {
      p_tenant: "qc", p_actor: "qc@example.invalid", p_anchor_id: anchorId, p_project_name: null,
      p_store_id: "shopee-qc-store-sg", p_store_name: "QC Store SG", p_market: "SG",
      p_details: {projectLinks: [], storeGroupLink: "", googleDriveLink: "", adsTopUpOwner: null},
      p_expected_project_id: null, p_expected_project_version: "0", p_request_id: requestId,
    },
  });
});

test("new projects require a name and reject financial, role and external origin overrides", async () => {
  const fixture = setup();
  assert.equal((await stores.POST(post({...body, anchorId: undefined, projectName: "QC"}))).status, 201);
  assert.equal(fixture.calls.at(-1).body.p_anchor_id, null);
  assert.equal(fixture.calls.at(-1).body.p_project_name, "QC");
  for (const payload of [
    {...body, anchorId: undefined}, {...body, legalEntity: "Wrong"},
    {...body, details: {feeRule: {}}}, {...body, actor: "owner@example.invalid"},
  ]) {
    assert.equal((await stores.POST(post(payload))).status, 400);
  }
  assert.equal((await stores.POST(post({...body, anchorId: "shopee-unassigned"}))).status, 403);
  assert.equal((await stores.POST(post(body, "", "https://other.test"))).status, 403);
  const ordinary = setup("customer");
  assert.equal((await stores.POST(post(body))).status, 403);
  assert.equal(ordinary.calls.length, 0);
});

test("billing read and write both require Super Admin and Account verification", async () => {
  const get = () => new Request(`https://stage.test/api/admin/storefronts/billing?storeId=${anchorId}`);
  const manager = setup();
  assert.equal((await billing.GET(get())).status, 403);
  assert.equal((await billing.POST(post(body, "/billing"))).status, 403);
  assert.equal(manager.stepups, 0);
  assert.equal(manager.calls.length, 0);
  const owner = setup("superadmin");
  assert.equal((await billing.GET(get())).status, 423);
  assert.equal((await billing.POST(post(body, "/billing"))).status, 423);
  assert.equal(owner.calls.length, 0);
  owner.locked = false;
  owner.response = {name: "Shared Company", needsConfirmation: false, market: "MY", projectVersion: "2", accountVersion: "0"};
  assert.equal((await billing.GET(get())).status, 200);
  assert.deepEqual(owner.calls[0], {
    path: "rpc/deferred_store_billing_company",
    body: {p_tenant: "qc", p_actor: "qc@example.invalid", p_store_id: anchorId},
  });
});
