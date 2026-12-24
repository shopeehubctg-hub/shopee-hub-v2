import assert from "node:assert/strict";
import test from "node:test";
import { parseBrandIpCaseBatch } from "../app/brand-ip-case-import.ts";
import { caseReportCounts, mergeBrandIpCaseSummaries } from "../app/fake-seller-history.ts";

const fixture = {
  caseId: "2360482", storeId: "shopee-naturelish-recovit-by-ctg4u", brand: "natureLISH", project: "Recovit",
  registrationNo: "TM2023001826", createdAt: "2026-12-24T15:50:00+08:00",
  updatedAt: "2026-12-24T15:52:00+08:00", status: "Approved", sellerCount: 1,
  listingCount: 1, approvedListings: 1, rejectedListings: 0,
};

test("status imports accept only validated case summaries with unique IDs", () => {
  assert.deepEqual(parseBrandIpCaseBatch({ cases: [fixture] }), [fixture]);
  assert.equal(parseBrandIpCaseBatch({ cases: [fixture, fixture] }), null);
  assert.equal(parseBrandIpCaseBatch({ cases: [{ ...fixture, listingUrl: "private" }] }), null);
  assert.equal(parseBrandIpCaseBatch({ cases: [{ ...fixture, rejectedListings: 1 }] }), null);
  assert.equal(parseBrandIpCaseBatch({ cases: [{ ...fixture, updatedAt: "2026-12-23T15:52:00+08:00" }] }), null);
  assert.equal(parseBrandIpCaseBatch({ cases: [{ ...fixture, updatedAt: "2027-02-30T15:52:00+08:00" }] }), null);
});

test("a summary replaces duplicate case rows without exposing another store's evidence", () => {
  const imported = { caseId: fixture.caseId, storeId: fixture.storeId, status: "Approved", brand: "Recovit",
    createdOn: "2026-12-24", observedOn: "2026-12-24", registrations: [],
    summary: { sellers: 1, listings: 1, approved: 1, rejected: 0 } };
  const history = { ...imported, storeId: "unrelated-store", storeName: "Unrelated", summary: undefined, status: "Under Review",
    links: [{ url: "https://shopee.com.my/product/123/456", reviewStatus: "Under Review" }] };
  const scoped = mergeBrandIpCaseSummaries([history], [imported], new Map([[fixture.storeId, "Recovit MY"]]));
  assert.equal(scoped.length, 1);
  assert.equal(scoped[0].storeName, "Recovit MY");
  assert.equal(scoped[0].status, "Approved");
  assert.deepEqual(scoped[0].links, []);
  assert.deepEqual(caseReportCounts(scoped[0]), { sellers: 1, listings: 1, approved: 1, rejected: 0, unknown: 0 });
  assert.deepEqual(mergeBrandIpCaseSummaries([history], [imported], new Map([["unrelated-store", "Unrelated"]])), []);
});
