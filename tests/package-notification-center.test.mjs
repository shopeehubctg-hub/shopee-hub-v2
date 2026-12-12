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
  let read = false;
  const token = "a".repeat(64);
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
      if (init.method === "POST") {
        assert.deepEqual(JSON.parse(init.body), {readToken: token});
        read = true;
        return {status:200,ok:true,json:async () => ({marked:105})};
      }
      const more = new URL(url, window.location.href).searchParams.has("before");
      const item = {...first, notificationRead:read};
      const page = status === 200
        ? (more ? { entries: [{...item, versionId: "version-b", packageName: "Second Set", kind: "updated"}], next: null }
          : { entries: fulfilled ? [] : [item], next: fulfilled ? null : next })
        : {};
      return {status, ok: status === 200, json: async () => ({...page,unreadCount:fulfilled || read ? 0 : 105,readToken:token})};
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
    assert.match(bell.getAttribute("aria-label"), /105 unread/);
    assert.equal(drawer.open, false);
    assert.equal(document.querySelector(".package-notification-dot").textContent,"99+");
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

    await act(async () => bell.click());
    await act(async () => drawer.querySelector(".package-notification-actions button").click());
    assert.equal(document.querySelector(".package-notification-dot"), null);
    assert.match(drawer.textContent, /Starter Set/);
    assert.equal(drawer.querySelector(".package-updates-list li").dataset.unread, "false");
    assert.equal(calls.filter(({init}) => init.method === "POST").length,1);
    await act(async () => drawer.querySelector(".package-notification-close").click());

    fulfilled = true;
    await render(2);
    await act(async () => document.querySelector(".package-notification-trigger").click());
    assert.match(document.querySelector("dialog").textContent, /No package updates to process/);
    await act(async () => document.querySelector(".package-notification-close").click());

    fulfilled = false;
    read = false;
    await render(3);
    assert.ok(document.querySelector(".package-notification-dot"));
    status = 403;
    await render(4);
    assert.equal(document.querySelector(".package-notification-trigger"), null);
    assert.doesNotMatch(document.body.textContent, /Starter Set|Second Set/);
    assert.ok(calls.filter(({init}) => !init.method).every(({url, init}) => url.startsWith("/api/package-updates?view=queue") && init.cache === "no-store"));
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
  }
});
