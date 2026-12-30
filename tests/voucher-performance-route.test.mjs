import assert from "node:assert/strict";
import test, {beforeEach} from "node:test";
import {build} from "esbuild";
import {buildVoucherOverview, buildVoucherReport} from "../app/voucher-performance-data.ts";

const stubs = {
  "chatgpt-auth": "export const getChatGPTUser = async () => globalThis.voucherTest.actor;",
  "deployment-isolation": "export const assertDeploymentIsolation = () => globalThis.voucherTest.target; export const deploymentTarget = assertDeploymentIsolation;",
  "store-access": "export const restStoreAccessIds = async () => new Set(globalThis.voucherTest.effective);",
  "supabase-rest": "export const supabaseRest = async path => globalThis.voucherTest.read(path);",
};
const bundle = await build({
  entryPoints: ["app/api/voucher-performance/route.ts"],
  bundle: true, write: false, platform: "node", format: "esm",
  plugins: [{name: "voucher-test", setup(plugin) {
    plugin.onResolve({filter: /\/(chatgpt-auth|deployment-isolation|store-access|supabase-rest)$/}, args => ({
      path: args.path.split("/").at(-1), namespace: "voucher-test",
    }));
    plugin.onResolve({filter: /^server-only$/}, () => ({path: "server-only", namespace: "voucher-test"}));
    plugin.onLoad({filter: /.*/, namespace: "voucher-test"}, args => ({loader: "js", contents: stubs[args.path] ?? ""}));
  }}],
});
const {GET} = await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].text).toString("base64"));
const request = (query = "") => GET(new Request("https://staging.test/api/voucher-performance?" + query));

let fixture;
beforeEach(() => {
  const store = (id, name, version) => ({id, name, display_name: null, service_status_version: version});
  fixture = globalThis.voucherTest = {
    actor: {email: "tester@example.test"},
    target: "staging",
    membership: {id: 88, tenant_id: "test-tenant", role: "manager", active: true, module_access_mode: "custom", can_view_voucher_performance: true},
    activeTenant: true,
    effective: ["shop-a", "shop-b", "shop-c", "shop-d"],
    stores: [
      store("shop-a", "Authorized Store", 2),
      store("shop-b", "Never Assigned", 0),
      store("shop-c", "Stale Assignment", 1),
      store("shop-d", "Another Authorized Store", 0),
      store("shop-e", "Outside Effective Scope", 0),
    ],
    moduleAccess: true,
    observations: [
      {store_id: "shop-a", cohort_month: "2026-10-01", voucher_code: "FIXED", voucher_name: "Fixed Co-Fund", face_value: "RM15.01", fixed_amount_cents: 1501, issued: 10, used: 2, observed_at: "2026-11-01T00:00:00+00:00"},
      {store_id: "shop-a", cohort_month: "2026-10-01", voucher_code: "FIXED", voucher_name: "Fixed Co-Fund", face_value: "RM15.01", fixed_amount_cents: 1501, issued: 10, used: 3, observed_at: "2026-12-01T00:00:00+00:00"},
      {store_id: "shop-a", cohort_month: "2026-10-01", voucher_code: "PCT", voucher_name: "25% Co-Fund", face_value: "25%OFF", fixed_amount_cents: null, issued: null, used: 1, observed_at: "2026-11-01T00:00:00+00:00"},
    ],
    grants: [
      {store_id: "shop-a", service_access_version: 2},
      {store_id: "shop-c", service_access_version: 0},
      {store_id: "shop-d", service_access_version: 0},
      {store_id: "shop-e", service_access_version: 0},
    ],
    read(path) {
      const url = new URL(path, "https://rest.test/");
      const params = url.searchParams;
      if (url.pathname === "/customer_users") return [this.membership];
      if (url.pathname === "/tenants") {
        assert.equal(params.get("id"), "eq.test-tenant");
        return [{active: this.activeTenant,voucher_performance_default: this.tenantVoucherDefault === true}];
      }
      if (url.pathname === "/stores") {
        assert.equal(params.get("tenant_id"), "eq.test-tenant");
        assert.equal(params.get("platform"), 'in.(Shopee,"Shopee MY")');
        assert.equal(params.get("service_status"), "eq.active");
        return this.stores;
      }
      if (url.pathname === "/user_store_access") {
        assert.equal(params.get("user_id"), "eq.88");
        assert.equal(params.get("enabled"), "eq.true");
        return this.grants;
      }
      if (url.pathname === "/tenant_module_permissions") return [];
      if (url.pathname === "/user_module_permissions") return this.moduleAccess ? [{module_id: "overview", enabled: true}] : [];
      if (url.pathname.startsWith("/voucher_performance_")) {
        assert.equal(params.get("tenant_id"), "eq.test-tenant");
        const storeIds = JSON.parse("[" + params.get("store_id").slice(4,-1) + "]");
        assert.ok(storeIds.every(id => ["shop-a", "shop-d"].includes(id)));
        if (url.pathname.endsWith("_coverage")) return [
          {store_id:"shop-a",cohort_month:"2026-09-01",coverage:"complete",observed_at:"2026-12-01T00:00:00+00:00"},
        ].filter(row => storeIds.includes(row.store_id));
        return this.observations.filter(row => storeIds.includes(row.store_id));
      }
      assert.fail("Unexpected read " + path);
    },
  };
});

test("All Stores and its coverage include only current, effective and explicit shop grants", async () => {
  const response = await request();
  const result = await response.json();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "private, no-store");
  assert.deepEqual(result.stores.map(store => store.id), ["shop-a", "shop-d"]);
  assert.ok(result.vouchers.length > 0);
  assert.ok(result.vouchers.every(voucher => ["shop-a", "shop-d"].includes(voucher.storeId)));
  assert.ok(result.comparison.every(month => month.storesExpected === 2));
  for (const id of ["shop-b", "shop-c", "shop-e"]) assert.equal((await request("store=" + id)).status, 403);
  fixture.grants = [];
  const revoked = await (await request()).json();
  assert.deepEqual(revoked.stores, []);
  assert.deepEqual(revoked.vouchers, []);
  assert.equal((await request("store=shop-a")).status, 403);
});

test("only the latest cumulative usage is counted in the original issuance month", async () => {
  const month = await (await request("store=shop-a&period=2026-10")).json();
  const [summary] = month.comparison;
  assert.equal(summary.storesReported, 1);
  assert.equal(summary.voucherTypes, 2);
  assert.equal(summary.issued, 10);
  assert.equal(summary.used, 4);
  assert.equal(summary.issuedValueCents, 15010);
  assert.equal(summary.missingIssuedValue, 1);
  assert.equal(summary.savingsHalfCents, 4503);
  assert.equal(summary.missingIssued, 1);
  assert.equal(summary.missingSavings, 1);
  const pct = await (await request("store=shop-a&period=2026-10&type=percentage")).json();
  assert.equal(pct.comparison[0].issued, null);
  assert.equal(pct.comparison[0].issuedValueCents, null);
  assert.equal(pct.vouchers[0].faceValue, "25%OFF");
  assert.equal(pct.comparison[0].savingsHalfCents, null);
  assert.equal(pct.vouchers.length, 1);
  const zero = await (await request("store=shop-a&period=2026-09")).json();
  assert.equal(zero.comparison[0].issued, 0);
  const missing = await (await request("store=shop-a&period=2026-12")).json();
  assert.equal(missing.comparison[0].storesReported, 0);
  assert.equal(missing.comparison[0].issued, null);
  assert.deepEqual(missing.vouchers, []);
});

test("an active store grant still requires module access", async () => {
  fixture.moduleAccess = false;
  assert.equal((await request("store=shop-a")).status, 403);
});

test("Overview alone cannot open either voucher API view, and an explicit role-default grant can be revoked", async () => {
  fixture.membership.can_view_voucher_performance = false;
  const original = fixture.read.bind(fixture);
  fixture.read = path => {
    if (path.startsWith("voucher_performance_")) assert.fail("A denied member fetched voucher data");
    return original(path);
  };
  for (const mode of ["custom", "role_default"]) {
    fixture.membership.module_access_mode = mode;
    for (const view of ["summary", "details"]) {
      const denied = await request(`store=shop-a&view=${view}`);
      assert.equal(denied.status, 403);
      assert.equal((await denied.json()).code, "voucher_access_denied");
    }
  }
  fixture.read = original;
  fixture.membership.can_view_voucher_performance = true;
  assert.equal((await request("store=shop-a&view=summary")).status, 200);
});

test("Tenant voucher defaults apply only to role-default members and respect an explicit deny", async () => {
  fixture.tenantVoucherDefault = true;
  fixture.membership.can_view_voucher_performance = false;
  fixture.membership.voucher_performance_override = null;
  assert.equal((await request("store=shop-a&view=summary")).status,403);
  fixture.membership.module_access_mode = "role_default";
  assert.equal((await request("store=shop-a&view=summary")).status,200);
  fixture.membership.voucher_performance_override = false;
  assert.equal((await request("store=shop-a")).status,403);
  fixture.tenantVoucherDefault = false;
  fixture.membership.voucher_performance_override = true;
  assert.equal((await request("store=shop-a")).status,200);
});

test("Overview receives chronological scoped metrics and no listing details", async () => {
  const detail = await (await request("store=shop-a&period=2026-10")).json();
  const snapshot = await (await request("store=shop-a&view=summary")).json();
  assert.deepEqual(snapshot, {summary: {month:"2026-10", used:detail.comparison[0].used,
    savingsHalfCents:detail.comparison[0].savingsHalfCents, partial:true},
    months: [{month:"2026-09", used:0, savingsHalfCents:0, partial:false}, {month:"2026-10", used:4, savingsHalfCents:4503, partial:true}]});
  assert.deepEqual(await (await request("store=shop-d&view=summary")).json(), {summary:null, months:[]});
  assert.equal((await request("store=shop-c&view=summary")).status, 403);
  fixture.moduleAccess = false;
  assert.equal((await request("view=summary")).status, 403);
});

test("Overview skips future and unverified empty months and preserves verified zeros", () => {
  const report = buildVoucherReport([{id:"shop-a",name:"Authorized Store"}], [
    {...fixture.observations[0],cohort_month:"2027-01-01"},
  ], [
    {store_id:"shop-a",cohort_month:"2026-12-01",coverage:"pending",observed_at:"2026-12-01T00:00:00Z"},
    {store_id:"shop-a",cohort_month:"2026-11-01",coverage:"complete",observed_at:"2026-12-01T00:00:00Z"},
  ], "all", "all");
  assert.deepEqual(buildVoucherOverview(report.comparison,"2026-12"), {
    summary: {month:"2026-11", used:0, savingsHalfCents:0, partial:false},
    months: [{month:"2026-11", used:0, savingsHalfCents:0, partial:false}],
  });
});

test("upcoming vouchers use the latest claim start independently of issuance month", () => {
  const row = fixture.observations[1];
  const start = "2026-12-24T20:00:00+08:00";
  const buildReport = now => buildVoucherReport([{id:"shop-a",name:"Authorized Store"}], [
    {...row,claim_starts_at:start,claim_ends_at:"2027-01-15T23:59:00+08:00",
      use_starts_at:"2026-12-25T00:00:00+08:00"},
  ], [], "2026-11", "all", Date.parse(now));
  assert.equal(buildReport("2026-12-17T14:00:00+08:00").vouchers.length,0);
  assert.equal(buildReport("2026-12-17T14:00:00+08:00").upcoming[0].claimFrom,start);
  assert.equal(buildReport(start).upcoming.length,0);
});

test("Production serves the same authorized report, and rejects inactive tenants or unsigned requests", async () => {
  assert.equal((await request("period=bad")).status, 400);
  fixture.target = "production";
  assert.equal((await request()).status, 200);
  fixture.activeTenant = false;
  assert.equal((await request()).status, 403);
  fixture.actor = null;
  assert.equal((await request()).status, 401);
  fixture.target = "local";
  fixture.read = () => assert.fail("Local deployment attempted to access deployed voucher data");
  assert.equal((await request()).status, 404);
});
