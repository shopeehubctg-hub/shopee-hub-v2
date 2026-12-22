import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import test from "node:test";
import { build } from "esbuild";
import { JSDOM } from "jsdom";
import React, { act } from "react";

const directory = new URL("../node_modules/.package-drive-link-test/", import.meta.url);
await mkdir(directory, { recursive: true });
await build({
  entryPoints: [new URL("../app/package-catalog-thumb.tsx", import.meta.url).pathname],
  outfile: new URL("thumb.mjs", directory).pathname,
  bundle: true,
  format: "esm",
  platform: "browser",
  jsx: "automatic",
  packages: "external",
});
const { PackageCatalogThumb } = await import(new URL("thumb.mjs", directory));

test("the upload folder shortcut requires permission and a loaded photo", async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: "https://stage.example.test/" });
  const globals = { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true };
  const previous = Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]);
  for (const [key, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }

  const { createRoot } = await import("react-dom/client");
  const root = createRoot(document.getElementById("root"));
  const link = () => document.querySelector(".package-catalog-drive");
  const thumb = () => document.querySelector(".package-catalog-thumbnail img");

  try {
    await act(async () => root.render(React.createElement(PackageCatalogThumb, {
      packageId: "package-id", version: 1, market: "MY", name: "Package A", canOpenFolder: true,
    })));
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
    assert.equal(link(), null);
    await act(async () => thumb().dispatchEvent(new dom.window.Event("load")));
    assert.equal(link().getAttribute("href"), "/api/packages/images?thumbnail=package-id&version=1&market=MY&open=drive");
    assert.equal(link().target, "_blank");
    assert.equal(link().rel, "noopener noreferrer");
    assert.equal(link().title, "Open upload folder in Google Drive");
    assert.equal(link().getAttribute("aria-label"), "Open upload folder in Google Drive (new tab)");
    assert.equal(link().textContent.trim(), "↗");

    await act(async () => root.render(React.createElement(PackageCatalogThumb, {
      packageId: "package-id", version: 2, market: "SG", name: "Package A", canOpenFolder: true,
    })));
    assert.equal(link(), null);
    await act(async () => thumb().dispatchEvent(new dom.window.Event("load")));
    assert.equal(link().getAttribute("href"), "/api/packages/images?thumbnail=package-id&version=2&market=SG&open=drive");
    await act(async () => root.render(React.createElement(PackageCatalogThumb, {
      packageId: "package-id", version: 2, market: "SG", name: "Package A", canOpenFolder: false,
    })));
    assert.equal(link(), null);
    assert.ok(thumb());
    await act(async () => root.render(React.createElement(PackageCatalogThumb, {
      packageId: "package-id", version: 2, market: "SG", name: "Package A", canOpenFolder: true,
    })));
    assert.ok(link());
    await act(async () => thumb().dispatchEvent(new dom.window.Event("error")));
    assert.equal(link(), null);
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
});
