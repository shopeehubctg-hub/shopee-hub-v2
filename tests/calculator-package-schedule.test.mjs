import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import test from "node:test";
import { build } from "esbuild";
import { JSDOM } from "jsdom";
import React, { act } from "react";

const dir = new URL("../node_modules/.calculator-schedule-test/", import.meta.url);
await mkdir(dir, { recursive: true });
await build({
  entryPoints: [new URL("../app/package-batch-preview.tsx", import.meta.url).pathname],
  outfile: new URL("ui.mjs", dir).pathname,
  bundle: true, format: "esm", platform: "browser", jsx: "automatic", packages: "external", logLevel: "silent",
});
const { PackageBatchPreview } = await import(new URL("ui.mjs", dir));

const storeId = "test-store";
const batch = {
  id: "batch", storeId, owner: "review@example.test", market: "MY",
  entries: ["Package A", "Package B"].map((name, index) => ({ name, requestId: String(index), scenarios: [] })),
};
const reviewKey = "calculator-review:batch";
const futureYear = new Date().getUTCFullYear() + 2;
const sharedDate = futureYear + "-01-05";
const individualDate = futureYear + "-02-07";
const schedule = start => ({
  dates: {
    compact: true, normal: { mode: "long", months: [], start, end: "" },
    campaign: { mode: "long", months: {}, start, events: [] },
  },
  mode: "uniform", source: "",
});
const draftGrid = {
  choice: "MY", mode: "sku", slots: 20,
  rows: batch.entries.map(({ name, requestId }) => ({
    name, "MY.original": "150", "MY.normal": "100", "MY.campaign": "90", "MY.normalLate": "95",
    Shopee: "TEST-" + requestId, "0.sku": "INV", "0.name": "Product", "0.qty": "1",
  })),
};

async function run(fixture, verify) {
  const dom = new JSDOM('<div id="root"></div>', { url: "https://test.example/" });
  const { window } = dom;
  const { document, sessionStorage } = window;
  const requests = [];
  const fetch = async (url, init) => {
    if (url.startsWith("/api/inventory-skus?")) return Response.json({ products: [{ sku: "INV", name: "Product" }] });
    const body = JSON.parse(init?.body);
    if (url === "/api/calculator-exports") {
      return Response.json({ storeId, rows: body.rows.map(({ requestId }) => ({ id: "export-" + requestId, requestId })) });
    }
    if (url === "/api/package-batch-review") return Response.json({ rows: body.rows });
    assert.equal(url, "/api/packages");
    requests.push(body);
    return Response.json({ ok: true, packageId: body.clientRequestId });
  };
  const globals = { window, document, sessionStorage, navigator: window.navigator, HTMLElement: window.HTMLElement,
    Event: window.Event, MouseEvent: window.MouseEvent, fetch, IS_REACT_ACT_ENVIRONMENT: true };
  const prior = new Map(Object.keys(globals).map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  for (const [name, value] of Object.entries(globals)) Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  sessionStorage.setItem(reviewKey, JSON.stringify(fixture));
  sessionStorage.setItem("calculator-grid:batch", JSON.stringify(draftGrid));
  const { createRoot } = await import("react-dom/client");
  let root;
  const remount = async () => {
    if (root) await act(async () => root.unmount());
    root = createRoot(document.getElementById("root"));
    await act(async () => root.render(React.createElement(PackageBatchPreview,
      { storeId, storeName: "Test Store", calculatorBatch: batch, onExit() {} })));
  };
  const toggle = () => document.querySelector('[role="switch"]');
  const selector = () => document.querySelector(".batch-schedule-package select");
  const setPackage = id => act(async () => {
    selector().value = id;
    selector().dispatchEvent(new window.Event("change", { bubbles: true }));
  });
  const dateField = () => document.querySelector('.batch-schedule [aria-label="Start date"]');
  const date = () => dateField()?.value;
  const setDate = value => act(async () => {
    const input = dateField();
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(input, value);
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
    input.dispatchEvent(new window.Event("change", { bubbles: true }));
  });
  const submit = async () => {
    const button = [...document.querySelectorAll("button")].find(node => node.textContent === "Create 2 Packages");
    await act(async () => button.click());
    assert.equal(requests.length, 2, document.querySelector('[role="alert"]')?.textContent);
    return requests.map(({ priceSchedules }) => priceSchedules[0].effectiveFrom);
  };
  try {
    await remount();
    await verify({ toggle, selector, setPackage, date, setDate, submit, remount, sessionStorage });
  } finally {
    if (root) await act(async () => root.unmount());
    window.close();
    for (const [name, descriptor] of prior) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
}

test("a saved OFF setting survives reload and uses only the shared schedule for review and submission", async () => {
  await run({ shared: schedule(sharedDate), overrides: { 1: schedule(individualDate) }, separateSchedules: false },
    async ({ toggle, selector, setPackage, date, submit, remount, sessionStorage }) => {
      assert.equal(toggle().checked, false);
      assert.equal(selector(), null);
      assert.equal(date(), sharedDate);
      await act(async () => toggle().click());
      await setPackage("1");
      assert.equal(date(), individualDate);
      await act(async () => toggle().click());
      await remount();
      assert.equal(toggle().checked, false);
      assert.equal(selector(), null);
      assert.equal(JSON.parse(sessionStorage.getItem(reviewKey)).overrides["1"].dates.normal.start, individualDate);
      assert.deepEqual(await submit(), [sharedDate, sharedDate]);
    });
});

test("previous sessions with overrides reopen ON and submit each package’s own schedule", async () => {
  await run({ shared: schedule(sharedDate), overrides: { 1: schedule(individualDate) } },
    async ({ toggle, setPackage, date, submit }) => {
      assert.equal(toggle().checked, true);
      assert.equal(date(), sharedDate);
      await setPackage("1");
      assert.equal(date(), individualDate);
      assert.deepEqual(await submit(), [sharedDate, individualDate]);
    });
});

test("new batches default OFF and editing a package after enabling the switch leaves the others alone", async () => {
  await run({ shared: schedule(sharedDate) }, async ({ toggle, setPackage, date, setDate, submit }) => {
    assert.equal(toggle().checked, false);
    await act(async () => toggle().click());
    await setPackage("1");
    assert.equal(date(), sharedDate);
    await setDate(individualDate);
    await setPackage("0");
    assert.equal(date(), sharedDate);
    await setPackage("1");
    assert.equal(date(), individualDate);
    assert.deepEqual(await submit(), [sharedDate, individualDate]);
  });
});
