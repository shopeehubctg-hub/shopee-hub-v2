import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";

const adapters = {
  "chatgpt-auth": "export const getChatGPTUser=async()=>globalThis.shipments.actor;",
  "account-ledger": 'export const malaysiaDate=()=>"2026-11-06";',
  "module-access": "export const canAccessModule=async()=>globalThis.shipments.moduleAllowed;",
  "deployment-isolation": 'export const assertDeploymentIsolation=()=>globalThis.shipments.environment ?? "staging";',
  db: "export const getDb=async()=>globalThis.shipments.db;",
};
const bundle = await build({
  entryPoints: ["app/api/late-shipment-orders/route.ts"], bundle: true, write: false,
  platform: "node", format: "esm",
  plugins: [{ name: "adapters", setup(plugin) {
    plugin.onResolve({ filter: /\/(chatgpt-auth|account-ledger|module-access|deployment-isolation|db)$/ }, args => ({
      path: args.path.split("/").at(-1), namespace: "shipments-test",
    }));
    plugin.onLoad({ filter: /.*/, namespace: "shipments-test" }, ({ path }) => ({ contents: adapters[path] }));
  } }],
});
const { GET } = await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].text).toString("base64"));
const request = (store = "all", mode = "today") => new Request("https://example.invalid/api/late-shipment-orders?storeId=" + store + "&mode=" + mode);

function setup() {
  const state = {
    actor: { email: "customer@example.invalid" }, moduleAllowed: true,
    member: { id: 1, active: true, tenantId: "j-packaging", role: "customer" },
    scope: ["store-a", "ended"], reads: 0,
    registry: [
      { id: "store-a", tenant_id: "j-packaging", name: "Shop A", display_name: "Current A", platform: "Shopee" },
      { id: "store-b", tenant_id: "j-packaging", name: "Shop B", platform: "Shopee" },
      { id: "ended", tenant_id: "j-packaging", name: "Ended", platform: "Shopee", service_status: "ended" },
    ],
    source: [],
  };
  state.db = {
    select: () => ({ from: () => ({ innerJoin: () => ({ where: () => ({
      limit: async () => state.member ? [{ customer_users: state.member }] : [],
    }) }) }) }),
    execute: async query => {
      const flatten = value => value.queryChunks ? value.queryChunks.map(flatten).join("") : value.value?.join("") ?? String(value);
      const sql = flatten(query);
      if (sql.includes("to_regclass")) return [{ available: true }];
      if (sql.includes("public.job_runs")) return state.runs ?? [];
      if (sql.includes("permission_effective_stores")) return [{ ids: state.scope }];
      if (sql.includes("public.late_shipment_orders")) {
        state.reads++;
        if (sql.includes("max(alert_date)")) {
          assert.match(sql, /where alert_date <= 2026-11-06::date/);
          const latest = state.source.map(row => row.alert_date).filter(date => date <= "2026-11-06").sort().at(-1);
          return state.source.filter(row => row.alert_date === latest);
        }
        assert.match(sql, /where alert_date =\s*2026-11-06\s*::date/);
        return state.source.filter(row => row.alert_date === "2026-11-06");
      }
      if (sql.includes("public.stores")) return state.registry;
      if (sql.includes("public.link_directory_stores")) return [];
      throw Error("Unexpected read");
    },
  };
  globalThis.shipments = state;
  return state;
}
const row = (order_no, store_name, alert_date = "2026-11-06") => ({ order_no, store_name, alert_date, expire_time: null });

test("stale alerts return a successful empty state", async () => {
  setup().source = [row("OLD", "Shop A", "2026-11-04")];
  const response = await GET(request());
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { orders: [], importDate: null, importStatus: "not_imported" });
});

test("all stores only returns authorized current-day orders and canonical labels", async () => {
  setup().source = [row("A", "Shop A"), row("B", "Shop B"), row("C", "Ended"), row("OLD", "Shop A", "2026-11-04")];
  const response = await GET(request());
  assert.match(response.headers.get("cache-control"), /private, no-store/);
  assert.deepEqual(await response.json(), { orders: [{ key: "store-a:A", orderNo: "A", storeId: "store-a", storeName: "Current A", expiresAt: null }], importDate: "2026-11-06", importStatus: "ready" });
});

test("unauthorized store, module and tenant never read order source", async () => {
  const state = setup();
  assert.equal((await GET(request("store-b"))).status, 403);
  state.moduleAllowed = false;
  assert.equal((await GET(request())).status, 403);
  state.moduleAllowed = true;
  state.member.tenantId = "another-tenant";
  assert.equal((await GET(request())).status, 403);
  assert.equal(state.reads, 0);
});

test("ambiguous aliases across tenants fail closed", async () => {
  const state = setup();
  state.registry.push({ id: "foreign", tenant_id: "another-tenant", name: "Shop A", platform: "Shopee" });
  state.source = [row("A", "Shop A")];
  assert.deepEqual(await (await GET(request())).json(), { orders: [], importDate: null, importStatus: "ready" });
});

test("latest returns only the most recent nonfuture batch and authorized orders", async () => {
  const state = setup();
  state.source = [
    row("OLDER", "Shop A", "2026-11-03"), row("LATEST", "Shop A", "2026-11-04"),
    row("PRIVATE", "Shop B", "2026-11-04"), row("FUTURE", "Shop A", "2026-11-07"),
  ];
  const response = await GET(request("all", "latest"));
  assert.deepEqual(await response.json(), {
    orders: [{ key: "store-a:LATEST", orderNo: "LATEST", storeId: "store-a", storeName: "Current A", expiresAt: null }],
    importDate: "2026-11-04", importStatus: "ready",
  });
  state.source = [row("OLDER", "Shop A", "2026-11-03"), row("PRIVATE", "Shop B", "2026-11-04")];
  assert.deepEqual(await (await GET(request("store-a", "latest"))).json(), { orders: [], importDate: null, importStatus: "ready" });
  assert.equal((await GET(request("store-b", "latest"))).status, 403);
  assert.equal((await GET(request("all", "invalid"))).status, 400);
});

test("Today shows confirmed empty after a completed zero-order import", async () => {
  setup().runs = [{ status: "success", rows_written: 0, expected_rows: 0, finished_at: "2026-11-06T04:00:00Z" }];
  assert.deepEqual(await (await GET(request())).json(), { orders: [], importDate: null, importStatus: "ready" });
});

test("Production uses the same authorized import query while local is unavailable", async () => {
  const state = setup();
  state.environment = "production";
  state.source = [row("CURRENT", "Shop A"), row("OTHER-STORE", "Shop B")];
  assert.deepEqual((await (await GET(request())).json()).orders.map(order => order.orderNo), ["CURRENT"]);
  state.environment = "local";
  assert.equal((await GET(request())).status, 404);
});
