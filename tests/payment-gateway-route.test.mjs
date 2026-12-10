import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { build } from "esbuild";
import { PgDialect } from "drizzle-orm/pg-core";
import xlsx from "xlsx";
import { previousMalaysiaMonth } from "../app/payment-gateway-model.mjs";

const mocks = new Map([
  ["server-only", ""],
  ["db", "export const getDb = async () => ({ execute: query => globalThis.paymentTest.aggregateRead(query) });"],
  ["deployment-isolation", "export const deploymentTarget = () => globalThis.paymentTest.environment;"],
  ["chatgpt-auth", "export const getChatGPTUser = async () => globalThis.paymentTest.user;"],
  ["store-access", "export const restStoreAccessIds = async () => globalThis.paymentTest.stores;"],
  ["supabase-rest", "export const supabaseRest = async (path, options) => globalThis.paymentTest.db(path, options);"],
]);
const compiled = await build({
  entryPoints: ["app/api/payment-gateway/route.ts"], bundle: true, write: false, platform: "node", format: "cjs",
  packages: "external", plugins: [{ name: "payment-api-boundaries", setup(builder) {
    builder.onResolve({ filter: /.*/ }, args => {
      const key = args.path.split("/").at(-1);
      if (mocks.has(key)) return { path: key, namespace: "mock" };
    });
    builder.onLoad({ filter: /.*/, namespace: "mock" }, ({ path }) => ({ contents: mocks.get(path) }));
  } }],
});
const route = { exports: {} };
Function("module", "exports", "require", compiled.outputFiles[0].text)(route, route.exports, createRequire(import.meta.url));
const { GET } = route.exports;
const month = previousMalaysiaMonth();
const store = "shopee-allowed";
const data = { month, totalOrders: 3,
  methods: [{ label: "Online Banking", orders: 2 }, { label: "SPayLater", orders: 1 }],
  installments: [{ label: "3x", orders: 1 }] };
const reset = () => {
  const state = { user: { email: "member@example.invalid" }, tenant: "tenant-a", active: true, tenantActive: true,
    role: "customer", modules: ["overview", "overview_payment_gateway"], storeMode: "selected", platform: "Shopee MY", environment: "production",
    stores: new Set([store]), assigned: null, serviceVersion: "3",
    calls: [], row: { report: data, workbook_id: "example-workbook", workbook_sheet_gid: 35 } };
  const dialect = new PgDialect();
  state.stores = new Set([store, "shopee-second", "shopee-awaiting", "shopee-singapore", "shopee-ended"]);
  state.aggregateAssignments = [];
  state.aggregateReports = new Map([
    [store, data],
    ["shopee-second", { month, totalOrders: 5,
      methods: [{ label: "online banking", orders: 1 }, { label: "SPayLater", orders: 4 }],
      installments: [{ label: "6x", orders: 4 }] }],
    ["shopee-singapore", data],
    ["shopee-hidden", data],
  ]);
  state.aggregateRead = (query) => {
    const { sql, params } = dialect.sqlToQuery(query);
    state.calls.push(sql);
    if (sql.includes("from public.stores")) {
      assert.deepEqual(params, [state.tenant, state.tenant, 7, state.storeMode === "all" && state.role !== "superadmin", 7]);
      assert.match(sql, /s\.service_status = 'active'/);
      assert.match(sql, /public\.permission_effective_stores/);
      assert.match(sql, /grant_row\.enabled and grant_row\.service_access_version = s\.service_status_version/);
      return [...state.stores].filter(id => id !== "shopee-ended" && (!params[3] ||
        state.aggregateAssignments.some(row => row.store_id === id && row.service_access_version === state.serviceVersion)))
        .map(id => ({ id, platform: id === "shopee-singapore" ? "Shopee SG" : "Shopee MY" }));
    }
    assert.match(sql, /order by v.version desc limit 1/);
    assert.match(sql, /v\.tenant_id = \$2 and v\.store_id = scope\.store_id/);
    assert.match(sql, /v\.tenant_id = \$4\s+and v\.report_month between date '2000-01-01' and \$5/);
    const [ids, tenant, exactMonth, monthsTenant, latest] = params;
    assert.equal(tenant, state.tenant);
    assert.equal(monthsTenant, state.tenant);
    assert.equal(latest, month + "-01");
    assert.equal(exactMonth, month + "-01");
    assert.ok(ids.every(id => state.stores.has(id) && !["shopee-singapore", "shopee-ended"].includes(id)));
    const reports = ids.flatMap(id => state.aggregateReports.has(id) ? [state.aggregateReports.get(id)] : []);
    return [{ reports, months: reports.length ? [month] : [] }];
  };
  state.db = (path, options) => {
    state.calls.push(path);
    if (path.startsWith("customer_users?")) return [{ id: 7, tenant_id: state.tenant, active: state.active, role: state.role, store_access_mode: state.storeMode }];
    if (path.startsWith("tenants?")) return [{ active: state.tenantActive }];
    if (path === "rpc/permission_effective_modules") {
      assert.deepEqual(JSON.parse(options.body), { p_tenant: state.tenant, p_user_id: 7 });
      return state.modules;
    }
    if (path.startsWith("stores?")) return [{ id: store, name: "Allowed Store", platform: state.platform, service_status_version: state.serviceVersion }];
    if (path.startsWith("user_store_access?")) {
      assert.ok(path.includes("user_id=eq.7&store_id=eq." + store + "&enabled=eq.true&service_access_version=eq." + state.serviceVersion));
      return state.assigned?.enabled && state.assigned.version === state.serviceVersion ? [{ store_id: store }] : [];
    }
    if (path.startsWith("store_payment_report_versions?")) {
      assert.ok(path.includes("tenant_id=eq.tenant-a&store_id=eq." + store));
      return state.row ? [state.row] : [];
    }
    if (path === "rpc/store_payment_report_months") {
      assert.deepEqual(JSON.parse(options.body), { p_tenant: "tenant-a", p_store: store });
      return state.row ? [{ report_month: month + "-01" }] : [];
    }
    throw new Error(path);
  };
  globalThis.paymentTest = state;
  return state;
};
const request = (storeId = store, format = "json") =>
  new Request("https://example.invalid/api/payment-gateway?" + new URLSearchParams({ storeId, format, month }));

test("view and XLSX both reject unauthenticated, cross-store and disabled access before report reads", async () => {
  const cases = [
    [state => { state.user = null; }, store, 401],
    [() => {}, "shopee-another-store", 403],
    [state => { state.active = false; }, store, 403],
    [state => { state.tenantActive = false; }, store, 403],
    [state => { state.stores.clear(); }, store, 403],
    [state => { state.platform = "Shopee SG"; }, store, 403],
    [state => { state.modules = ["overview"]; }, store, 403],
    [state => { state.modules = ["overview_payment_gateway"]; }, store, 403],
  ];
  for (const [configure, storeId, status] of cases) {
    const state = reset();
    configure(state);
    for (const format of ["json", "xlsx"]) assert.equal((await GET(request(storeId, format))).status, status);
    assert.ok(state.calls.every(path => !path.includes("payment_report")));
  }
});

test("members with both Overview and Payment Gateway grants get private data and only that store's readable Excel", async () => {
  reset();
  const response = await GET(request());
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  const body = await response.json();
  assert.equal(body.report.totalOrders, 3);
  assert.equal(body.report.spayLaterOrders, 1);
  assert.equal(body.workbookUrl, undefined);
  const file = await GET(request(store, "xlsx"));
  assert.equal(file.status, 200);
  assert.equal(file.headers.get("cache-control"), "private, no-store");
  assert.match(file.headers.get("content-disposition"), /shopee-allowed-payment-gateway/);
  const bytes = Buffer.from(await file.arrayBuffer());
  const workbook = xlsx.read(bytes, { type: "buffer" });
  assert.deepEqual(workbook.SheetNames, ["Payment Gateway"]);
  assert.equal(workbook.Sheets["Payment Gateway"].A1.v, "Allowed Store");
  assert.equal(workbook.Sheets["Payment Gateway"].B3.v, 3);
  const archive = xlsx.CFB.read(bytes, { type: "buffer" });
  for (const [index, total] of [[1, 2], [2, 1]]) {
    const part = xlsx.CFB.find(archive, "/xl/charts/chart" + index + ".xml");
    assert.ok(part?.content);
    const xml = Buffer.from(part.content).toString("utf8");
    assert.match(xml, /<c:doughnutChart>/);
    assert.ok(xml.includes('<c:ptCount val="' + total + '"/>'));
  }
});

test("confirmed zero is downloadable and awaiting Income Released is not", async () => {
  const state = reset();
  state.row = null;
  assert.equal((await (await GET(request())).json()).report, null);
  assert.equal((await GET(request(store, "xlsx"))).status, 404);
  state.row = { report: { month, totalOrders: 0, verifiedZero: true, methods: [], installments: [] } };
  assert.equal((await (await GET(request())).json()).report.totalOrders, 0);
  assert.equal((await GET(request(store, "xlsx"))).status, 200);
});

test("a store assignment removed during a signed-in session immediately blocks the table and Excel", async () => {
  const state = reset();
  state.role = "manager";
  assert.equal((await GET(request())).status, 200);
  state.stores.clear();
  const before = state.calls.filter(path => path.includes("payment_report")).length;
  assert.equal((await GET(request())).status, 403);
  assert.equal((await GET(request(store, "xlsx"))).status, 403);
  assert.equal(state.calls.filter(path => path.includes("payment_report")).length, before);
});

test("revoking only Payment Gateway immediately blocks JSON and Excel for the same signed-in viewer", async () => {
  const state = reset();
  state.role = "manager";
  assert.equal((await GET(request())).status, 200);
  state.modules = ["overview"];
  state.calls.length = 0;
  assert.equal((await GET(request())).status, 403);
  assert.equal((await GET(request(store, "xlsx"))).status, 403);
  assert.ok(state.calls.every(path => !path.includes("payment_report")));
});

test("ordinary all-store accounts need a current enabled assignment for each payment report", async () => {
  const state = reset();
  state.storeMode = "all";
  assert.equal((await GET(request())).status, 403);
  assert.equal((await GET(request(store, "xlsx"))).status, 403);
  state.assigned = { enabled: false, version: "3" };
  assert.equal((await GET(request())).status, 403);
  state.assigned = { enabled: true, version: "2" };
  assert.equal((await GET(request(store, "xlsx"))).status, 403);
  assert.ok(state.calls.every(path => !path.includes("payment_report")));
  state.assigned = { enabled: true, version: "3" };
  assert.equal((await GET(request())).status, 200);
  assert.equal((await GET(request(store, "xlsx"))).status, 200);
});

test("the master Google file link requires a Production Super Admin", async () => {
  const state = reset();
  state.role = "superadmin";
  assert.match((await (await GET(request())).json()).workbookUrl, /example-workbook\/edit#gid=35$/);
  state.environment = "staging";
  const staging = await (await GET(request())).json();
  assert.equal(staging.workbookUrl, undefined);
  assert.equal(staging.sample, true);
  const download = await GET(request(store, "xlsx"));
  const workbook = xlsx.read(Buffer.from(await download.arrayBuffer()), { type: "buffer" });
  assert.match(workbook.Sheets["Payment Gateway"].A2.v, /Staging sample data/);
});

test("All Stores sums only the viewer's assigned Malaysia reports and exports the identical coverage", async () => {
  const state = reset();
  const result = await GET(request("all"));
  assert.equal(result.status, 200);
  const payload = await result.json();
  assert.deepEqual(payload.coverage, { eligibleStores: 3, reportingStores: 2 });
  assert.equal(payload.report.totalOrders, 8);
  assert.equal(payload.report.spayLaterOrders, 5);
  assert.deepEqual(payload.report.methods, [{ label: "SPayLater", orders: 5 }, { label: "Online Banking", orders: 3 }]);
  assert.deepEqual(payload.report.installments, [{ label: "3x", orders: 1 }, { label: "6x", orders: 4 }]);
  assert.deepEqual(payload.months, [month]);
  assert.equal(payload.workbookUrl, undefined);
  assert.doesNotMatch(JSON.stringify(payload), /shopee-|example-workbook/);

  const response = await GET(request("all", "xlsx"));
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-disposition"), /all-stores/);
  const workbook = xlsx.read(Buffer.from(await response.arrayBuffer()), { type: "buffer" });
  const sheet = workbook.Sheets["Payment Gateway"];
  assert.equal(sheet.A1.v, "All Stores");
  assert.equal(sheet.B3.v, 8);
  assert.match(sheet.A4.v, /2 of 3/);

  state.stores.delete("shopee-second");
  const refreshed = await (await GET(request("all"))).json();
  assert.equal(refreshed.report.totalOrders, 3);
  assert.deepEqual(refreshed.coverage, { eligibleStores: 2, reportingStores: 1 });
});

test("All Stores keeps verified zero distinct from missing, and rechecks permission on download", async () => {
  const state = reset();
  state.aggregateReports = new Map([[store, { month, totalOrders: 0, verifiedZero: true, methods: [], installments: [] }]]);
  const partialZero = await (await GET(request("all"))).json();
  assert.equal(partialZero.report.totalOrders, 0);
  assert.equal(partialZero.report.verifiedZero, undefined);
  assert.equal((await GET(request("all", "xlsx"))).status, 200);
  state.aggregateReports.clear();
  const awaiting = await (await GET(request("all"))).json();
  assert.equal(awaiting.report, null);
  assert.equal(awaiting.coverage.reportingStores, 0);
  assert.equal((await GET(request("all", "xlsx"))).status, 404);
  state.modules = ["overview"];
  assert.equal((await GET(request("all"))).status, 403);
  assert.equal((await GET(request("all", "xlsx"))).status, 403);
});

test("All Stores cannot use an ordinary all-mode account to bypass explicit current shop assignments", async () => {
  const state = reset();
  state.storeMode = "all";
  const empty = await (await GET(request("all"))).json();
  assert.deepEqual(empty.coverage, { eligibleStores: 0, reportingStores: 0 });
  assert.equal(empty.report, null);
  state.aggregateAssignments = [{ store_id: store, service_access_version: "3" }, { store_id: "shopee-second", service_access_version: "2" }];
  const current = await (await GET(request("all"))).json();
  assert.deepEqual(current.coverage, { eligibleStores: 1, reportingStores: 1 });
  assert.equal(current.report.totalOrders, 3);
});
