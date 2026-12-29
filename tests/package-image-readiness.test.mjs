import assert from "node:assert/strict";
import test from "node:test";
import { checkPackageImageFolders, packageImageError } from "../app/package-image-readiness.ts";
import { packageImageDestination, packageImageDestinations } from "../app/package-image-destination.ts";
import { bulkImageIdentity, matchNamedPackageImage, packageImageName, packageImageSlotTarget, packageMainImageName } from "../app/package-image-markets.ts";

test("preflight deduplicates destinations and surfaces the project's Drive error", async t => {
  const responses = [
    new Response(null, { status: 204 }),
    Response.json({ error: "Berlanco: Google Drive access is required." }, { status: 503 }),
  ];
  const fetch = t.mock.method(globalThis, "fetch", async () => responses.shift());
  const selection = { market: "MY", project: "" };
  await checkPackageImageFolders("store", [selection, selection]);
  assert.equal(fetch.mock.callCount(), 1);
  const [path, options] = fetch.mock.calls[0].arguments;
  assert.equal(path, "/api/packages/images?readiness=1");
  assert.deepEqual(JSON.parse(options.body), { storeId: "store", destinations: [selection] });
  await assert.rejects(checkPackageImageFolders("store", [selection]), /Berlanco: Google Drive access is required\./);
  assert.equal(await packageImageError(new Response("invalid"), "retry"), "retry");
});

test("bare MAIN is recognized without changing the selected image type", () => {
  for (const name of ["MAIN.jpg", "main.png", "MAIN"]) {
    const image = bulkImageIdentity(name, "package", false);
    assert.equal(image.slot, "main");
    assert.equal(image.identifier, "");
  }
  assert.equal(bulkImageIdentity("MAIN.webp", "package", true).slot, "sg-main");
  assert.equal(bulkImageIdentity("MAIN-001.jpg", "package", false).identifier, "MAIN-001");
});

test("bulk naming keeps shared SKUs simple and preserves explicit SG overrides", () => {
  assert.equal(bulkImageIdentity("BP001.jpg", "package", false).identifier, "BP001");
  assert.equal(bulkImageIdentity("2026-11-30 MAIN.jpg", "package", false).slot, "main");
  assert.equal(bulkImageIdentity("2026-11-30 SG MAIN.jpg", "package", false).slot, "sg-main");
  assert.deepEqual(packageImageSlotTarget("package", ["MY", "SG"]), { market: "MY", kind: "package" });
  assert.deepEqual(packageImageSlotTarget("package", ["SG"]), { market: "SG", kind: "package" });
});

test("SUPU resolves the same upload folder after a store rename", () => {
  const original = { id: "shopee-supu", name: "Supu" };
  const renamed = { ...original, name: "SUPU • 食补" };
  const destinations = packageImageDestinations(original);
  assert.equal(destinations.length, 1);
  assert.deepEqual(packageImageDestinations(renamed), destinations);
  assert.equal(packageImageDestination(renamed, "MY"), destinations[0].folder);
  assert.equal(packageImageDestination(renamed, "SG"), destinations[0].folder);
  assert.equal(packageImageDestination(renamed, "PH"), null);
  assert.equal(packageImageDestination(renamed, "MY", "Different project"), null);
  assert.equal(packageImageDestinations().filter(destination => destination.project === "Supu").length, 1);

  for (const name of [original.name, renamed.name]) {
    const otherStore = { id: "other-store", name };
    assert.deepEqual(packageImageDestinations(otherStore), []);
    assert.equal(packageImageDestination(otherStore, "MY"), null);
  }
});

test("Mizino still requires a project for its separate upload folders", () => {
  const store = { id: "shopee-mizino-premium", name: "Mizino Premium" };
  const destinations = packageImageDestinations(store);
  assert.deepEqual(destinations.map(destination => destination.project), ["Mizino Placenta", "Mizino SlimPro"]);
  assert.equal(packageImageDestination(store, "MY"), null);
  for (const { project, folder } of destinations) {
    assert.equal(packageImageDestination(store, "MY", project), folder);
  }
});

test("Drive package photo names include the package name, listing SKU, upload date and version", () => {
  const myName = packageImageName("PackageA", "SKUcode", "2026-12-22", 1, "png", "MY");
  assert.equal(myName, "PackageA_SKUcode_2026-12-22_v1.png");
  assert.deepEqual(matchNamedPackageImage(myName, "PackageA", ["SKUcode"]), { sku: "SKUcode", slot: "package" });
  const name = packageImageName("N 1/2", "SHOPEE_SKU.B", "2026-12-22", 12, "jpg", "SG");
  assert.equal(name, "SG_N 1 2_SHOPEE_SKU.B_2026-12-22_v12.jpg");
  assert.deepEqual(matchNamedPackageImage(name, "N 1/2", ["FIRST", "SHOPEE_SKU.B"]),
    { sku: "SHOPEE_SKU.B", slot: "sg-package" });
  assert.deepEqual(matchNamedPackageImage("N 1 2_SHOPEE_SKU.B_2026-12-22_SG.jpg", "N 1/2", ["SHOPEE_SKU.B"]),
    { sku: "SHOPEE_SKU.B", slot: "sg-package" });
  assert.deepEqual(matchNamedPackageImage("SG_PackageA_SKU_2026-12-22.png", "SG_PackageA", ["SKU"]),
    { sku: "SKU", slot: "package" });
  assert.equal(matchNamedPackageImage(name, "Other package", ["SHOPEE_SKU.B"]), null);
  assert.equal(packageImageName("食补配套".repeat(50), "MY-SKU", "2026-12-22", 2, "png", "MY"),
    "食补配套".repeat(20) + "_MY-SKU_2026-12-22_v2.png");
  assert.equal(packageMainImageName("2026-12-21", "jpg", "SG"), "2026-12-21 SG MAIN.jpg");
});
