import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { build } from "esbuild";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

test("weekly listing details render only for viewers with access", async () => {
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL("../app/fake-seller-overview.tsx", import.meta.url))],
    bundle: true,
    write: false,
    platform: "node",
    format: "cjs",
    packages: "external",
    jsx: "automatic",
    loader: { ".css": "empty" },
  });
  const compiled = { exports: {} };
  vm.runInNewContext(outputFiles[0].text, { module: compiled, exports: compiled.exports, require: createRequire(import.meta.url) });
  const { FakeSellerOverview } = compiled.exports;
  const cases = [{
    createdOn: "2026-12-19",
    status: "Partially Approved",
    summary: { sellers: 2, listings: 3, approved: 1, rejected: 1 },
    links: [],
  }];

  const render = (canViewWeeklyListingProgress, shownCases = cases) => renderToStaticMarkup(createElement(
    FakeSellerOverview, { cases: shownCases, filters: null, canViewWeeklyListingProgress },
  ));
  const admin = render(true);
  assert.match(admin, /aria-label="Inspect week"/);
  assert.match(admin, /aria-label="Week of 14 Dec, 3 reported listings"/);
  assert.doesNotMatch(admin, /Under Maintenance/);

  for (const restricted of [render(false), render(undefined)]) {
    assert.match(restricted, /Listing Outcomes/);
    assert.match(restricted, /No of Fake Sellers/);
    assert.match(restricted, /Weekly Listing Progress/);
    assert.match(restricted, /Under Maintenance/);
    assert.doesNotMatch(restricted, /Inspect week|Week of 14 Dec|sa-column/);
  }
  const empty = render(false, []);
  assert.match(empty, /No cases in this view/);
  assert.match(empty, /Under Maintenance/);
});
