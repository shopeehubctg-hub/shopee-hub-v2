import assert from "node:assert/strict";
import test from "node:test";
import { execFileSync } from "node:child_process";

const compiled = execFileSync("node_modules/.bin/esbuild",
  ["app/package-active-listings.ts", "--bundle", "--format=esm", "--platform=node"]);
const { activeListingRows } = await import("data:text/javascript;base64," + compiled.toString("base64"));

const now = new Date("2026-11-30T16:30:00Z");
const price = (market, currency, effectiveFrom, effectiveTo, overrides = {}) => ({
  market, currency, effectiveFrom, effectiveTo, priceType: "non_campaign",
  originalPrice: 5000, sellingPrice: 3400, ...overrides,
});
const item = (prices, overrides = {}) => ({
  store: "Example shop", name: "Compare kit", version: 3, settings: null, prices,
  listings: [{ platform: "Shopee", sku: "00005" }, { platform: "Shopee", sku: "00006" }], ...overrides,
});

test("each saved listing is included for active pricing markets using local business dates", () => {
  const rows = activeListingRows([item([
    price("TH", "THB", "2026-11-01", "2026-11-30"),
    price("MY", "SGD", "2026-12-01", "2026-12-31"),
    price("MY", "MYR", "2026-11-01", "2026-11-30"),
  ])], now);
  assert.deepEqual(rows.map(r => [r.market, r.sku, r.asOf, r.currency]), [
    ["SG", "00005", "2026-12-01", "SGD"], ["SG", "00006", "2026-12-01", "SGD"],
    ["TH", "00005", "2026-11-30", "THB"], ["TH", "00006", "2026-11-30", "THB"],
  ]);
});

test("an active campaign does not extend an ended Normal period and manual End always wins", () => {
  const normal = price("MY", "MYR", "2026-11-01", "2026-11-30");
  const campaign = price("MY", "MYR", "2026-11-25", "2026-12-03", { priceType: "campaign", sellingPrice: 2900 });
  assert.deepEqual(activeListingRows([item([normal, campaign])], now), []);
  assert.deepEqual(activeListingRows([item([campaign], { settings: { _packageEnded: true } })], now), []);
  assert.equal(activeListingRows([item([campaign])], now)[0].sellingPrice, 29);
  assert.deepEqual(activeListingRows([item([campaign], { listings: [{ platform: "Shopee", sku: " " }] })], now), []);
});

test("uses ongoing availability and the applicable split-month price", () => {
  const row = activeListingRows([item([price("MY", "MYR", "2026-11-01", null)], {
    settings: {
      _longTermLifecycle: true, _pricingMode: "split_normal",
      _normalMonthlyRule: { schema: 1, prices: { MY: {
        early: { originalPrice: 50, sellingPrice: 34 },
        late: { originalPrice: 50, sellingPrice: 30 },
      } } },
    },
  })], new Date("2026-11-20T03:00:00Z"))[0];
  assert.equal(row.end, null);
  assert.equal(row.originalPrice, 50);
  assert.equal(row.sellingPrice, 30);
});
