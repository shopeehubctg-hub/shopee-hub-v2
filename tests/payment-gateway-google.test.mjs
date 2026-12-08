import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { expectedUsernames, googleClient, openMonthlyWorkbook, writeStoreSheet } from "../tools/payment-gateway-google.mjs";

test("the monthly runner refreshes a delegated Google Drive token once for concurrent requests", async (t) => {
  const credentials = join(await mkdtemp(join(tmpdir(), "payment-gateway-oauth-test-")), "oauth-fixture.json");
  await writeFile(credentials, JSON.stringify({ type: "authorized_user", client_id: "test-client",
    client_secret: "test-secret", refresh_token: "test-refresh-token" }));

  let now = 0;
  let exchanges = 0;
  t.mock.method(Date, "now", () => now);
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (url === "https://oauth2.googleapis.com/token") {
      assert.equal(options.method, "POST");
      assert.equal(options.redirect, "error");
      assert.deepEqual(Object.fromEntries(options.body), { grant_type: "refresh_token", client_id: "test-client",
        client_secret: "test-secret", refresh_token: "test-refresh-token" });
      return Response.json({ access_token: `test-token-${++exchanges}`, expires_in: 3600 });
    }
    assert.match(url, /^https:\/\/www\.googleapis\.com\/drive\/v3\//);
    return Response.json({ authorization: options.headers.Authorization });
  });

  const google = await googleClient(credentials);
  const endpoint = "https://www.googleapis.com/drive/v3/files";
  assert.equal((await google(endpoint)).authorization, "Bearer test-token-1");
  now = 3_580_000;
  const results = await Promise.all([google(endpoint), google(endpoint)]);
  assert.deepEqual(results.map((result) => result.authorization), ["Bearer test-token-2", "Bearer test-token-2"]);
  assert.equal(exchanges, 2);
});

test("Shopee MY coverage retains unclassified sellers and excludes known Singapore entries", async () => {
  const names = await expectedUsernames(async () => ({ valueRanges: [{ values: [
    ["Store whose name omits the country", "ncxlrz.sg", "All Statement"],
    ["A newly listed store Singapore", "new-external", "All Statement"],
    ["Unclassified store", "new-store", "All Statement"],
    ["AgePros By Swissmed", "AGEPROS.OS", "All Statement"],
    ["AgePros By Swissmed", "agepros.os", "All Statement"],
    ["Balance statement only", "other-store", "Balance Transaction Report only"],
  ] }] }));
  assert.deepEqual(names, ["new-store", "agepros.os"]);
});

test("chart templates are fetched outside the cell-format ranges", async () => {
  const month = "2026-11";
  const sheet = (title) => ({ properties: { title } });
  const payment = { spec: { title: "Payment Method - August 2026", pieChart: { pieHole: 0.5 } } };
  const instalment = { spec: { title: "SPayLater Instalment Plan - August 2026", pieChart: { pieHole: 0.5 } } };
  const exemplar = sheet("MCS Skincare by CTG4u");
  const mock = async (address, options) => {
    const url = new URL(address);
    if (url.pathname === "/drive/v3/files") return { files: [{ id: "test-workbook", appProperties: { paymentGatewayMonth: month } }] };
    if (url.pathname.endsWith("/test-workbook")) return { sheets: [sheet("Summary")] };
    if (url.pathname.endsWith("/test-workbook:batchUpdate")) {
      assert.equal(options.method, "POST");
      return {};
    }
    if (url.searchParams.has("ranges")) return { properties: { spreadsheetTheme: {} },
      sheets: [sheet("Summary"), exemplar, sheet("Funffy by CTG4u")] };
    assert.match(url.searchParams.get("fields"), /charts/);
    return { sheets: [{ ...exemplar, charts: [payment, instalment] }] };
  };
  const workbook = await openMonthlyWorkbook(mock, month);
  assert.deepEqual(workbook.charts, { payment, instalment });
});

test("a monthly rerun moves existing chart anchors without recreating charts", async () => {
  const store = { storeId: "qa-payment-store", storeName: "Sample" };
  const chart = { spec: { title: "Example", pieChart: { pieHole: 0.5 } }, position: { overlayPosition: {} } };
  const book = { id: "test-workbook", month: "2026-11", store: {}, empty: {}, charts: { payment: chart, instalment: chart } };
  let requests;
  const mock = async (address, options) => {
    if (options?.method === "POST") {
      requests = JSON.parse(options.body).requests;
      return {};
    }
    return { sheets: [{ properties: { sheetId: 1, title: "Sample" },
      developerMetadata: [{ metadataKey: "paymentGatewayStoreId", metadataValue: store.storeId }],
      charts: [4, 12].map(columnIndex => ({ chartId: columnIndex,
        position: { overlayPosition: { anchorCell: { columnIndex } } } })),
    }] };
  };
  await writeStoreSheet(mock, book, store, { totalOrders: 1, spayLaterOrders: 0,
    methods: [{ label: "Online Banking", orders: 1 }], installments: [] });
  assert.ok(requests.every(request => !request.addChart));
  assert.deepEqual(requests.flatMap(request => request.updateEmbeddedObjectPosition ?? [])
    .map(({ objectId, newPosition, fields }) => [objectId, newPosition.overlayPosition.anchorCell.rowIndex, fields]),
  [[4, 4, "anchorCell"], [12, 100, "anchorCell"]]);
  assert.equal(requests.filter(request => request.updateChartSpec).length, 1);
});
