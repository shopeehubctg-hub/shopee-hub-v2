import assert from "node:assert/strict";
import test from "node:test";
import { checkPackageImageFolders, packageImageError } from "../app/package-image-readiness.ts";
import { bulkImageIdentity, packageImageSlotTarget } from "../app/package-image-markets.ts";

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
