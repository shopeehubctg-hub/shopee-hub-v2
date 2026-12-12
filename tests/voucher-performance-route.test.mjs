import assert from "node:assert/strict";
import test, {beforeEach} from "node:test";
import {build} from "esbuild";

const stubs = {
  "chatgpt-auth": "export const getChatGPTUser = async () => globalThis.voucherTest.actor;",
  "deployment-isolation": "export const assertDeploymentIsolation = () => globalThis.voucherTest.target;",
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
    plugin.onLoad({filter: /.*/, namespace: "voucher-test"}, args => ({loader: "js", contents: stubs[args.path]}));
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
    membership: {id: 88, tenant_id: "test-tenant", role: "manager", active: true},
    activeTenant: true,
    effective: ["shop-a", "shop-b", "shop-c", "shop-d"],
    stores: [
      store("shop-a", "Authorized Store", 2),
      store("shop-b", "Never Assigned", 0),
      store("shop-c", "Stale Assignment", 1),
      store("shop-d", "Another Authorized Store", 0),
      store("shop-e", "Outside Effective Scope", 0),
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
        return [{active: this.activeTenant}];
      }
      if (url.pathname === "/stores") {
        assert.equal(params.get("tenant_id"), "eq.test-tenant");
        assert.equal(params.get("platform"), "eq.Shopee MY");
        assert.equal(params.get("service_status"), "eq.active");
        return this.stores;
      }
      if (url.pathname === "/user_store_access") {
        assert.equal(params.get("user_id"), "eq.88");
        assert.equal(params.get("enabled"), "eq.true");
        return this.grants;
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

test("voucher order counts are distinct in the monthly total and Shopee rebates reconcile", async () => {
  const month = await (await request("store=shop-a&period=2026-10")).json();
  const [summary] = month.comparison;
  assert.equal(summary.storesReported, 1);
  assert.ok(month.vouchers.every(voucher => voucher.storeId === "shop-a"));
  assert.ok(month.vouchers.reduce((total, voucher) => total + voucher.orders, 0) > summary.orders);
  const coFund = month.vouchers.find(voucher => voucher.type === "Co-Fund");
  assert.equal(coFund.amountCents, 1500);
  assert.equal(coFund.usedCents, coFund.amountCents * coFund.orders);
  assert.equal(coFund.rebateCents, coFund.usedCents / 2);
  assert.equal(summary.usedCents, coFund.usedCents);
  assert.equal(summary.rebateCents, summary.usedCents / 2);
  assert.ok(month.vouchers.filter(voucher => voucher.type !== "Co-Fund")
    .every(voucher => voucher.usedCents === null && voucher.rebateCents === null));
  const shop = await (await request("store=shop-a&period=2026-10&type=Shop+voucher")).json();
  assert.ok(shop.comparison[0].orders > 0);
  assert.equal(shop.comparison[0].usedCents, 0);
  assert.equal(shop.comparison[0].rebateCents, 0);
  const missing = await (await request("store=shop-a&period=2026-12")).json();
  assert.equal(missing.comparison[0].storesReported, 0);
  assert.deepEqual(missing.vouchers, []);
});

test("Production, inactive tenants and unsigned requests cannot access the sample", async () => {
  assert.equal((await request("period=bad")).status, 400);
  fixture.activeTenant = false;
  assert.equal((await request()).status, 403);
  fixture.actor = null;
  assert.equal((await request()).status, 401);
  fixture.target = "production";
  fixture.read = () => assert.fail("Production accessed preview data");
  assert.equal((await request()).status, 404);
});
