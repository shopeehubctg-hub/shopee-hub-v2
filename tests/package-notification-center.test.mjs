import test from "node:test";
import assert from "node:assert/strict";
import {build} from "esbuild";
import vm from "node:vm";
import {createRequire} from "node:module";
import {JSDOM} from "jsdom";
import React, {act} from "react";

const bundle = await build({
  entryPoints: ["app/package-updates.tsx"], bundle: true, write: false, platform: "node", format: "cjs",
  packages: "external", jsx: "automatic", loader: {".css": "empty"},
});

test("the notification bell reflects the queue, opens details without acknowledging, and clears denied data", async () => {
  const dom = new JSDOM('<main id="root"></main>', {url: "https://stage.example.test/"});
  const {window} = dom;
  for (const name of ["window", "document", "navigator", "HTMLElement", "Event", "MouseEvent"]) {
    Object.defineProperty(globalThis, name, {configurable: true, value: window[name]});
  }
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  window.HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  window.HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  };

  let status = 200;
  let fulfilled = false;
  const calls = [];
  const opened = [];
  const first = {
    versionId: "version-a", packageId: "package-a", packageName: "Starter Set", storeName: "Authorized store",
    storeId: "store-a", sku: "START", kind: "new", version: 1, savedAt: "2026-12-12T08:00:00.000000Z", read: false,
  };
  const next = {before: first.savedAt, beforeId: first.versionId};
  const module = {exports: {}};
  vm.runInNewContext(bundle.outputFiles[0].text, {
    module, exports: module.exports, require: createRequire(import.meta.url), window, document,
    AbortController, Date, Intl, URLSearchParams,
    fetch: async (url, init) => {
      calls.push({url, init});
      const more = new URL(url, window.location.href).searchParams.has("before");
      const result = status === 200
        ? (more ? { entries: [{...first, versionId: "version-b", packageName: "Second Set", kind: "updated"}], next: null }
          : { entries: fulfilled ? [] : [first], next: fulfilled ? null : next })
        : {};
      return {status, ok: status === 200, json: async () => result};
    },
  });
  const {createRoot} = await import("react-dom/client");
  const root = createRoot(document.getElementById("root"));
  const render = async refreshKey => act(async () => {
    root.render(React.createElement(module.exports.PackageUpdates, {refreshKey, onOpen: entry => opened.push(entry)}));
  });
  try {
    await render(1);
    const bell = document.querySelector(".package-notification-trigger");
    const drawer = document.querySelector("dialog");
    assert.match(bell.getAttribute("aria-label"), /package updates pending/);
    assert.equal(drawer.open, false);
    assert.equal(calls.length, 1);
    await act(async () => bell.click());
    assert.equal(drawer.open, true);
    assert.match(drawer.textContent, /Starter Set.*Authorized store/s);
    await act(async () => drawer.querySelector(".package-updates-more").click());
    assert.match(drawer.textContent, /Second Set/);
    assert.match(calls[1].url, /beforeId=version-a/);
    await act(async () => drawer.querySelector(".package-updates-entry").click());
    assert.equal(drawer.open, false);
    assert.equal(opened[0].versionId, first.versionId);
    assert.ok(document.querySelector(".package-notification-dot"));
    assert.equal(calls.length, 2, "opening an update uses local navigation, with no acknowledgement write");

    fulfilled = true;
    await render(2);
    assert.equal(document.querySelector(".package-notification-dot"), null);
    await act(async () => bell.click());
    assert.match(drawer.textContent, /No package updates to process/);
    await act(async () => drawer.querySelector(".package-notification-close").click());

    fulfilled = false;
    await render(3);
    assert.ok(document.querySelector(".package-notification-dot"));
    status = 403;
    await render(4);
    assert.equal(document.querySelector(".package-notification-dot"), null);
    await act(async () => bell.click());
    assert.match(drawer.textContent, /Could not load package updates/);
    assert.doesNotMatch(drawer.textContent, /Starter Set|Second Set/);
    assert.ok(calls.every(({url, init}) => url.startsWith("/api/package-updates?view=queue") && !init.method && init.cache === "no-store"));
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
  }
});
