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
  assert.equal(activeListingRows([item([campaign])], now)[0].campaignDisc, 29);
  assert.deepEqual(activeListingRows([item([campaign], { listings: [{ platform: "Shopee", sku: " " }] })], now), []);
});

test("exports both saved split-month prices even when run in the late half", () => {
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
  assert.equal(row.earlyMonthDisc, 34);
  assert.equal(row.campaignDisc, null);
  assert.equal(row.monthEndDisc, 30);
});

test("preserves this month's different campaign and original prices on the same row", () => {
  const schedules = [
    price("MY", "MYR", "2026-11-01", "2026-11-30"),
    price("MY", "MYR", "2026-11-11", "2026-11-11", { priceType: "campaign", originalPrice: 5500, sellingPrice: 2700 }),
    price("MY", "MYR", "2026-11-24", "2026-11-25", { priceType: "campaign", sellingPrice: 2900 }),
    price("MY", "MYR", "2026-12-12", "2026-12-12", { priceType: "campaign", sellingPrice: 1000 }),
  ];
  const [row] = activeListingRows([item(schedules)], new Date("2026-11-20T03:00:00Z"));
  assert.match(row.originalPrice, /Early Month.*50\.00.*\n.*2026-11-11 55\.00/);
  assert.equal(row.earlyMonthDisc, 34);
  assert.match(row.campaignDisc, /2026-11-11 27\.00.*\n.*2026-11-24.*29\.00/);
  assert.equal(row.monthEndDisc, 34);
});

test("recurring prices are in major units and only include events within availability", () => {
  const schedules = [price("MY", "MYR", "2026-11-18", "2026-11-30")];
  const settings = { _recurringCampaign: { schema: 1, startDate: "2026-11-01", endDate: null, events: [
    { id: "dday", startOffset: -2, endOffset: 0, prices: { MY: { originalPrice: 50, sellingPrice: 24 } } },
    { id: "payday", startDay: 24, endDay: 25, prices: { MY: { originalPrice: 50, sellingPrice: 26 } } },
  ] } };
  const [row] = activeListingRows([item(schedules, { settings })], new Date("2026-11-20T03:00:00Z"));
  assert.equal(row.earlyMonthDisc, null);
  assert.equal(row.campaignDisc, 26);
  assert.equal(row.monthEndDisc, 34);
});

test("does not substitute rates from another market when a saved split rule is incomplete", () => {
  const settings = { _pricingMode: "split_normal", _normalMonthlyRule: { schema: 1, prices: { MY: {
    early: { originalPrice: 50, sellingPrice: 34 }, late: { originalPrice: 50, sellingPrice: 30 },
  } } } };
  const [row] = activeListingRows([item([price("SG", "SGD", "2026-12-01", "2026-12-31")], { settings })], now);
  assert.equal(row.earlyMonthDisc, null);
  assert.equal(row.monthEndDisc, null);
});

test("confirmed D-Day appears in December Active Listings with its Campaign price only", () => {
  const normal=price("MY","MYR","2027-01-01","2027-01-31",{promotionType:"monthly"});
  const dday=price("MY","MYR","2026-12-29","2027-01-01",{priceType:"campaign",promotionType:"custom",sellingPrice:2500});
  const date=new Date("2026-12-30T03:00:00Z");
  const packageItem=item([normal,dday],{settings:{_monthlyDDayLeadIns:["2027-01"]}});
  const [row]=activeListingRows([packageItem],date);
  assert.equal(row.campaignDisc,25);
  assert.equal(row.earlyMonthDisc,null);
  assert.equal(row.monthEndDisc,null);
  assert.equal(row.start,"2026-12-29");
  assert.deepEqual(activeListingRows([item([normal,dday])],date),[]);
});
