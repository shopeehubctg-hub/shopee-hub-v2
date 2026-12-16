import assert from "node:assert/strict";
import test from "node:test";
import { fakeSellerHistoryScope, safeFakeSellerLink } from "../app/fake-seller-history.ts";

const smile = "shopee-dr-smile-whitening-by-ctg4u";
const moesie = "shopee-moesie-malaysia";
const preview = "preview-fake-20261017-drsmile";
const stores = new Map([[smile, "Dr Smile Store"], [moesie, "Moesie Store"], [preview, "Dr Smile preview"]]);

test("store-scoped history follows canonical store grants and never maps preview stores", () => {
  assert.deepEqual([...fakeSellerHistoryScope("j-packaging", "customer", "all", stores)], [
    ["Dr Smile", "Dr Smile Store"], ["Moesie", "Moesie Store"],
  ]);
  assert.deepEqual([...fakeSellerHistoryScope("j-packaging", "superadmin", smile, stores)], [
    ["Dr Smile", "Dr Smile Store"],
  ]);
  assert.equal(fakeSellerHistoryScope("j-packaging", "customer", preview, stores).size, 0);
  assert.equal(fakeSellerHistoryScope("j-packaging", "customer", moesie, new Map([[smile, "Dr Smile Store"]])).size, 0);
});

test("unassigned rows are visible only to the owning superadmin in All Stores", () => {
  const scope = fakeSellerHistoryScope("j-packaging", "superadmin", "all", stores);
  assert.deepEqual([...scope].filter(([, owner]) => owner === null).map(([brand]) => brand),
    ["Mizino", "Mizino Mix Enzyme", "Mizino Premium Chocolate SlimPro"]);
  assert.equal(fakeSellerHistoryScope("test-staging", "superadmin", "all", stores).size, 0);
  assert.equal(fakeSellerHistoryScope("j-packaging", "manager", "all", stores).has("Mizino"), false);
});

test("only HTTPS Shopee Malaysia listing links are returned", () => {
  assert.equal(safeFakeSellerLink("https://shopee.com.my/product/1/2"), "https://shopee.com.my/product/1/2");
  for (const link of ["javascript:alert(1)", "http://shopee.com.my", "https://shopee.com.my.example.com",
    "https://other.example@shopee.com.my/product/1/2", "broken"]) {
    assert.equal(safeFakeSellerLink(link), null);
  }
});
