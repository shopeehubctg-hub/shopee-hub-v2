import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import test from "node:test";
import { JSDOM } from "jsdom";
import { build } from "esbuild";
import React, { act } from "react";

const buildDir = new URL("../node_modules/.package-batch-test/", import.meta.url);
await mkdir(buildDir, { recursive: true });
await build({
  entryPoints: [new URL("../app/package-control.tsx", import.meta.url).pathname],
  outfile: new URL("package-control.mjs", buildDir).pathname,
  bundle: true, format: "esm", platform: "browser", jsx: "automatic",
  packages: "external", logLevel: "silent",
});
const { PackageControl } = await import(pathToFileURL(new URL("package-control.mjs", buildDir).pathname));

async function setup(prefills, postResponses, packages = [], { accumulateSaved = false, storageKey, storedBatch, browserDrafts } = {}) {
  const dom = new JSDOM("<!doctype html><html><body><div id='root'></div></body></html>", { url: "https://local.test/" });
  if (storageKey && storedBatch) dom.window.localStorage.setItem(storageKey, JSON.stringify(storedBatch));
  const globals = ["window", "document", "navigator", "HTMLElement", "Event", "MouseEvent", "crypto", "fetch", "indexedDB"];
  const previous = Object.fromEntries(globals.map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  const replacements = {
    window: dom.window, document: dom.window.document, navigator: dom.window.navigator,
    HTMLElement: dom.window.HTMLElement, Event: dom.window.Event, MouseEvent: dom.window.MouseEvent,
    crypto: dom.window.crypto,
  };
  for (const [key, value] of Object.entries(replacements)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const posts = [];
  if (browserDrafts) {
    Object.defineProperty(globalThis, "indexedDB", { configurable:true, writable:true, value:mockDraftDatabase(browserDrafts) });
  }
  const savedPackages = [...packages];
  let refreshFails = false;
  Object.defineProperty(globalThis, "fetch", { configurable: true, writable: true, value: async (url, options = {}) => {
    if (options.method === "POST") {
      const request = JSON.parse(options.body);
      posts.push(request);
      const queued = postResponses.shift();
      const next = typeof queued === "function" ? queued({ dom, request }) : queued;
      if (next instanceof Error) throw next;
      if (accumulateSaved && (next.ok || next.body?.savedAsDraft)) savedPackages.unshift({
        id: next.body.packageId, storeId: "test-store", packageSku: request.platforms[0].packageSku,
        name: request.name, market: "MY", status: "draft", version: next.body.version,
        promotionType: "monthly", originalPrice: 100000, sellingPrice: 8000,
        effectiveFrom: "2026-10-01", effectiveTo: "2026-10-31",
        components: request.components, platforms: request.platforms, priceSchedules: [], history: [],
      });
      return { ok: next.ok, status: next.status ?? (next.ok ? 201 : 500), json: async () => next.body };
    }
    if (String(url).includes("inventory-skus")) return {ok:true,json:async()=>({products:[],canEdit:false})};
    if (refreshFails) throw new Error("list refresh unavailable");
    return { ok: true, json: async () => ({ packages: [...savedPackages], source: "database", canDelete: false }) };
  }});
  const { createRoot } = await import("react-dom/client");
  const reactRoot = createRoot(dom.window.document.getElementById("root"));
  return {
    dom, posts,
    failRefresh: () => { refreshFails = true; },
    render: async () => act(async () => { reactRoot.render(React.createElement(PackageControl, { storeId: "test-store", storeName: "Test Store", prefills, draftStorageKey: storageKey, draftOwner: browserDrafts ? "qa@example.test" : undefined })); }),
    cleanup: async () => {
      await act(async () => reactRoot.unmount());
      for (const key of globals) {
        if (previous[key]) Object.defineProperty(globalThis, key, previous[key]);
        else delete globalThis[key];
      }
      delete globalThis.IS_REACT_ACT_ENVIRONMENT;
      dom.window.close();
    },
  };
}

function prefill(index) {
  const name = `QA Package ${index}`;
  const snapshot = scenario => ({
    source: "Shopee Pricing Calculator", packageName: name, category: "Beauty",
    serviceScenario: scenario, facebookPrice: 100, suggestedShopeePrice: 80 + index,
    customerVoucherPrice: 80 + index, commissionRate: 0, serviceRate: 0,
    actualPayout: 80 + index,
  });
  return ["Non-Campaign Day", "Campaign Day"].map((scenario, offset) => ({
    requestId: index * 2 + offset, name, sellingPrice: 80 + index,
    calculatorSettings: snapshot(scenario),
  }));
}

function input(dom, selector, value) {
  const element = dom.window.document.querySelector(selector);
  assert.ok(element, `Missing input: ${selector}`);
  const setter = Object.getOwnPropertyDescriptor(element.constructor.prototype, "value").set;
  setter.call(element, value);
  element.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  element.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
}

function click(dom, label) {
  const button = [...dom.window.document.querySelectorAll("button")].find(node => node.textContent.includes(label));
  assert.ok(button, `Missing button: ${label}`);
  button.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
}

async function addInventory(dom,sku){
 await act(async()=>{input(dom,'[aria-label="Search Product / Inventory SKU 1"]',sku);});
 await act(async()=>click(dom,'+ Add New Product'));
 await act(async()=>input(dom,'[aria-label="Product Name 1"]','Test item'));
}

async function completeCurrentForm(dom, index) {
  await act(async () => {
    input(dom, 'input[aria-label="Shopee Listing 1 SKU"]', `QA-SKU-${index}`);
    dom.window.document.querySelector('.selling-month-picker button[aria-label="October 2026"]').click();
  });
  await act(async () => {
    assert.equal(dom.window.document.querySelectorAll(".package-price-market").length, 1);
    input(dom, '[data-price-field="nonCampaignOriginal"]', "1000");
    const campaignOriginal=dom.window.document.querySelector('[data-price-field="campaignOriginal"]');
    if(campaignOriginal)input(dom,'[data-price-field="campaignOriginal"]',"1000");
  });
  await addInventory(dom, `QA-ITEM-${index}`);
}

test("same pricing hides the Campaign card and copies Non-Campaign dates even after a Campaign month was entered", async () => {
  const harness = await setup(prefill(0), [{ ok: true, body: { version: 1, packageId: "same-pricing-draft" } }]);
  try {
    await harness.render();
    await act(async () => {
      input(harness.dom, 'input[aria-label="Shopee Listing 1 SKU"]', "SAME-PRICE-SKU");
      input(harness.dom, '[data-price-field="nonCampaignOriginal"]', "1000");
      harness.dom.window.document.querySelector('.selling-month-picker button[aria-label="October 2026"]').click();
    });
    await act(async () => {
      harness.dom.window.document.querySelector('.selling-month-picker button[aria-label="November 2026"]').click();

    });
    await addInventory(harness.dom, "SAME-PRICE-ITEM");
    await act(async () => click(harness.dom, 'Same Price Every Day'));
    assert.equal(harness.dom.window.document.querySelector('[data-price-field="campaignSelling"]'), null);
    assert.ok(harness.dom.window.document.querySelector('[data-price-field="nonCampaignSelling"]'));
    await act(async () => click(harness.dom, "Save Draft"));
    assert.equal(harness.posts.length, 1);
    const schedules=harness.posts[0].priceSchedules;
    const normal=schedules.filter(line=>line.priceType==='non_campaign');
    const campaign=schedules.filter(line=>line.priceType==='campaign');
    assert.deepEqual(normal.map(line=>[line.originalPrice,line.sellingPrice,line.effectiveFrom,line.effectiveTo]),[
      ['1000','80.00','2026-10-01','2026-10-31'],
      ['1000','80.00','2026-11-01','2026-11-30'],
    ]);
    assert.deepEqual(campaign.map(line=>({...line,priceType:"non_campaign"})),normal);
  } finally { await harness.cleanup(); }
});

test("large calculator batch saves drafts one at a time and advances only after a response", async () => {
  const prefills = Array.from({ length: 35 }, (_, index) => prefill(index)).flat();
  const harness = await setup(prefills, Array.from({ length: 35 }, (_, index) => ({ ok: true, body: { version: 1, packageId: `draft-${index}` } })), [], { accumulateSaved: true });
  try {
    await harness.render();
    for (let index = 0; index < 35; index++) {
      assert.match(harness.dom.window.document.body.textContent, new RegExp(`QA Package ${index}`));
      await completeCurrentForm(harness.dom, index);
      await act(async () => click(harness.dom, "Save Draft"));
      assert.equal(harness.posts.length, index + 1);
      assert.equal(harness.posts[index].name, `QA Package ${index}`);
      assert.equal(harness.posts[index].mode, "draft");
    }
    assert.equal(harness.dom.window.document.querySelector(".package-modal"), null);
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
    assert.match(harness.dom.window.document.body.textContent, /Total Packages35/);
    assert.equal(harness.dom.window.document.querySelectorAll(".package-card").length, 30);
  } finally { await harness.cleanup(); }
});

test("failed save keeps the current package for retry and list refresh failure is recoverable", async () => {
  const harness = await setup([...prefill(0), ...prefill(1)], [
    { ok: false, status: 500, body: { error: "Temporary failure" } },
    { ok: true, body: { version: 1, packageId: "draft-0" } },
  ]);
  try {
    await harness.render();
    await completeCurrentForm(harness.dom, 0);
    await act(async () => click(harness.dom, "Save Draft"));
    assert.match(harness.dom.window.document.querySelector(".package-modal").textContent, /QA Package 0/);
    assert.match(harness.dom.window.document.querySelector("[role=alert]").textContent, /Temporary failure/);
    harness.failRefresh();
    await act(async () => click(harness.dom, "Save Draft"));
    assert.equal(harness.posts[0].clientRequestId, harness.posts[1].clientRequestId);
    assert.match(harness.dom.window.document.querySelector(".package-modal").textContent, /QA Package 1/);
    assert.match(harness.dom.window.document.body.textContent, /Package saved, but the list could not be refreshed/);
  } finally { await harness.cleanup(); }
});

test("a large package list renders in pages without dropping rows", async () => {
  const packages = Array.from({ length: 120 }, (_, index) => ({
    id: `package-${index}`, storeId: "test-store", packageSku: `SKU-${index}`,
    name: `Stored Package ${index}`, market: "MY", status: "draft", version: 1,
    promotionType: "monthly", originalPrice: 10000, sellingPrice: 8000,
    effectiveFrom: "2026-10-01", effectiveTo: "2026-10-31",
    components: [{ inventorySku: `ITEM-${index}`, name: "Test item", quantity: 1, kind: "product" }],
    platforms: [{ platform: "Shopee", packageSku: `SKU-${index}` }],
    priceSchedules: [], history: [],
  }));
  const harness = await setup([], [], packages);
  try {
    await harness.render();
    assert.equal(harness.dom.window.document.querySelectorAll(".package-card").length, 30);
    for (const expected of [60, 90, 120]) {
      await act(async () => click(harness.dom, "Show more packages"));
      assert.equal(harness.dom.window.document.querySelectorAll(".package-card").length, expected);
    }
    assert.equal(harness.dom.window.document.querySelector(".package-load-more"), null);
    assert.match(harness.dom.window.document.body.textContent, /Stored Package 119/);
  } finally { await harness.cleanup(); }
});

test("an ambiguous network failure can be retried without changing the request identity", async () => {
  const harness = await setup([...prefill(0), ...prefill(1)], [
    new Error("response lost after save"),
    { ok: true, body: { version: 1, packageId: "draft-0" } },
  ]);
  try {
    await harness.render();
    await completeCurrentForm(harness.dom, 0);
    await act(async () => click(harness.dom, "Save Draft"));
    assert.match(harness.dom.window.document.querySelector(".package-modal").textContent, /QA Package 0/);
    assert.match(harness.dom.window.document.querySelector("[role=alert]").textContent, /could not reach the server/);
    await act(async () => click(harness.dom, "Save Draft"));
    assert.equal(harness.posts[0].clientRequestId, harness.posts[1].clientRequestId);
    assert.match(harness.dom.window.document.querySelector(".package-modal").textContent, /QA Package 1/);
  } finally { await harness.cleanup(); }
});

test("a server-confirmed draft advances even when publishing returns 503", async () => {
  const harness = await setup([...prefill(0), ...prefill(1)], [
    { ok: false, status: 503, body: { savedAsDraft: true, packageId: "draft-0", version: 1, error: "Saved as draft; Sheet sync unavailable" } },
  ]);
  try {
    await harness.render();
    await completeCurrentForm(harness.dom, 0);
    await act(async () => click(harness.dom, "Save Draft"));
    assert.equal(harness.posts.length, 1);
    assert.match(harness.dom.window.document.querySelector(".package-modal").textContent, /QA Package 1/);
    assert.match(harness.dom.window.document.body.textContent, /Saved as draft; Sheet sync unavailable/);
  } finally { await harness.cleanup(); }
});

test("a saved batch resumes at the next package with its request identity after reload", async () => {
  const prefills = [...prefill(0), ...prefill(1)];
  const storageKey = "package-draft:qa-batch";
  const first = await setup(prefills, [{ ok: true, body: { version: 1, packageId: "draft-0" } }], [], {
    storageKey, storedBatch: { prefills, storeId: "test-store" },
  });
  let checkpoint;
  try {
    await first.render();
    await completeCurrentForm(first.dom, 0);
    await act(async () => click(first.dom, "Save Draft"));
    checkpoint = JSON.parse(first.dom.window.localStorage.getItem(storageKey));
    assert.equal(checkpoint.prefills.length, 2);
    assert.equal(checkpoint.prefills[0].name, "QA Package 1");
    assert.equal(checkpoint.requestIds["qa package 0"], first.posts[0].clientRequestId);
    assert.ok(checkpoint.requestIds["qa package 1"]);
  } finally { await first.cleanup(); }

  const resumed = await setup(checkpoint.prefills, [{ ok: true, body: { version: 1, packageId: "draft-1" } }], [], {
    storageKey, storedBatch: checkpoint,
  });
  try {
    await resumed.render();
    await completeCurrentForm(resumed.dom, 1);
    await act(async () => click(resumed.dom, "Save Draft"));
    assert.equal(resumed.posts[0].clientRequestId, checkpoint.requestIds["qa package 1"]);
    assert.equal(resumed.dom.window.localStorage.getItem(storageKey), null);
  } finally { await resumed.cleanup(); }
});

test("a vanished storage record after server save is rebuilt and retried without a duplicate request", async () => {
  const prefills = [...prefill(0), ...prefill(1)];
  const storageKey = "package-draft:storage-interruption";
  const harness = await setup(prefills, [
    ({ dom }) => {
      dom.window.localStorage.removeItem(storageKey);
      return { ok: true, body: { version: 1, packageId: "draft-0" } };
    },
    { ok: true, body: { version: 1, packageId: "draft-0" } },
  ], [], { storageKey, storedBatch: { prefills, storeId: "test-store" } });
  try {
    await harness.render();
    await completeCurrentForm(harness.dom, 0);
    await act(async () => click(harness.dom, "Save Draft"));
    assert.match(harness.dom.window.document.querySelector(".package-modal").textContent, /QA Package 0/);
    assert.match(harness.dom.window.document.body.textContent, /Browser storage could not record the batch progress/);
    await act(async () => click(harness.dom, "Save Draft"));
    assert.equal(harness.posts[0].clientRequestId, harness.posts[1].clientRequestId);
    assert.match(harness.dom.window.document.querySelector(".package-modal").textContent, /QA Package 1/);
    assert.equal(JSON.parse(harness.dom.window.localStorage.getItem(storageKey)).prefills[0].name, "QA Package 1");
  } finally { await harness.cleanup(); }
});

test("existing packages with several campaign periods open in Edit / Modify", async () => {
  const period = (priceType, from, to) => ({
    market: "MY", priceType, originalPrice: 500, sellingPrice: priceType === "campaign" ? 350 : 340,
    promotionType: "custom", effectiveFrom: from, effectiveTo: to,
  });
  const packages = Array.from({ length: 6 }, (_, index) => ({
    id: `existing-${index}`, storeId: "test-store", packageSku: `SKU-${index}`,
    name: `Existing Package ${index}`, market: "MY", status: "scheduled", version: 3,
    promotionType: "custom", originalPrice: 50000, sellingPrice: 35000,
    effectiveFrom: "2026-10-08", effectiveTo: "2026-10-10",
    components: [{ inventorySku: `ITEM-${index}`, name: "Test item", quantity: 1, kind: "product" }],
    platforms: [{ platform: "Shopee", packageSku: `SKU-${index}` }],
    priceSchedules: [
      period("non_campaign", "2026-10-03", "2026-10-31"),
      period("campaign", "2026-10-08", "2026-10-10"),
      period("campaign", "2026-10-14", "2026-10-15"),
      period("campaign", "2026-10-24", "2026-10-25"),
    ],
    history: [],
  }));
  const harness = await setup([], [], packages);
  try {
    await harness.render();
    for (let index = 0; index < packages.length; index++) {
      await act(async () => {
        const button = harness.dom.window.document.querySelector(`button[aria-label="Edit package Existing Package ${index}"]`);
        assert.ok(button);
        button.dispatchEvent(new harness.dom.window.MouseEvent("click", { bubbles: true }));
      });
      const modal = harness.dom.window.document.querySelector(".package-modal");
      assert.ok(modal, `Editor did not open for package ${index}`);
      assert.match(modal.textContent, /Edit \/ Modify Package/);
      assert.equal(modal.querySelector('input[aria-label="Shopee Listing 1 SKU"]').value, `SKU-${index}`);
      await act(async () => click(harness.dom, "Cancel"));
    }
    assert.equal(harness.posts.length, 0);
  } finally { await harness.cleanup(); }
});

test("the Draft filter only shows saved package drafts and does not require browser drafts", async () => {
  const saved = status => ({
    id:status, storeId:"test-store", packageSku:`TEST-${status}`, name:`Test ${status} package`,
    market:"MY", status, version:1, promotionType:"monthly", originalPrice:10000, sellingPrice:9000,
    effectiveFrom:"2026-10-01", effectiveTo:"2026-10-31", components:[], platforms:[], priceSchedules:[], history:[],
  });
  const harness = await setup([], [], [saved("draft"), saved("active"), saved("review")]);
  try {
    await harness.render();
    const { document } = harness.dom.window;
    const statusFilters = document.querySelector('[aria-label="Package status"]');
    assert.ok(![...document.querySelectorAll("summary")].some(summary => summary.textContent.trim() === "Resume setup"));
    const draftFilter = [...statusFilters.querySelectorAll("button")].find(button => button.textContent.trim() === "Draft");
    assert.ok(draftFilter);
    await act(async () => draftFilter.click());
    assert.equal(draftFilter.getAttribute("aria-pressed"), "true");
    assert.match(document.querySelector(".package-result-count").textContent, /1 matching package/);
    assert.deepEqual([...document.querySelectorAll("[data-package-id]")].map(el => el.dataset.packageId), ["draft"]);
    await act(async () => statusFilters.querySelector("button").click());
    assert.equal(document.querySelectorAll("[data-package-id]").length, 3);
    assert.equal(harness.posts.length, 0);
  } finally {
    await harness.cleanup();
  }
});


function mockDraftDatabase(drafts) {
  return {
    open() {
      const result = {
        close() {},
        transaction() {
          let aborted = false;
          const transaction = {
            abort() {
              aborted = true;
              queueMicrotask(() => this.onabort());
            },
            objectStore() {
              return {
                get(key) {
                  const request = { result:drafts.get(key) };
                  queueMicrotask(() => {
                    request.onsuccess();
                    if (!aborted) transaction.oncomplete?.();
                  });
                  return request;
                },
                put(draft) {
                  drafts.set(draft.key, draft);
                },
                delete(key) {
                  drafts.delete(key);
                },
              };
            },
          };
          return transaction;
        },
      };
      const request = { result };
      queueMicrotask(() => request.onsuccess());
      return request;
    },
  };
}

test("Discard draft confirms the selected browser draft and protects a newer revision", async () => {
  const packageKey = JSON.stringify(["qa@example.test","test-store","packages"]);
  const calculatorKey = JSON.stringify(["qa@example.test","test-store","calculator"]);
  const otherStoreKey = JSON.stringify(["qa@example.test","other-store","packages"]);
  const otherAccountKey = JSON.stringify(["other@example.test","test-store","packages"]);
  const browserDrafts = new Map([
    [packageKey,{key:packageKey,revision:"open-package",completed:false}],
    [calculatorKey,{key:calculatorKey,revision:"open-calculator",completed:false,calculator:{}}],
    [otherStoreKey,{key:otherStoreKey,revision:"other-store",completed:false}],
    [otherAccountKey,{key:otherAccountKey,revision:"other-account",completed:false}],
  ]);
  const harness = await setup([], [], [], {browserDrafts});
  const { window } = harness.dom;
  const messages = [];
  let approve = false;
  window.confirm = message => { messages.push(message); return approve; };
  const packageDiscard = () => window.document.querySelector('button[aria-label="Discard draft for Package setup"]');
  try {
    await harness.render();
    assert.ok(packageDiscard());
    assert.ok(window.document.querySelector('button[aria-label="Discard draft for Calculator setup"]'));
    await act(async () => packageDiscard().click());
    assert.match(messages[0], /Package setup draft for Test Store.*only this draft from this browser/);
    assert.equal(browserDrafts.size, 4);

    approve = true;
    browserDrafts.set(packageKey,{...browserDrafts.get(packageKey),revision:"newer"});
    await act(async () => packageDiscard().click());
    assert.equal(browserDrafts.get(packageKey).revision, "newer");
    assert.match(window.document.querySelector(".package-device-drafts [role=alert]").textContent, /changed in another tab/);

    await act(async () => packageDiscard().click());
    assert.deepEqual([...browserDrafts.keys()], [calculatorKey,otherStoreKey,otherAccountKey]);
    assert.equal(packageDiscard(), null);
    const otherDiscard = window.document.querySelector('button[aria-label="Discard draft for Calculator setup"]');
    assert.ok(otherDiscard);
    assert.match(window.document.querySelector(".package-message").textContent, /Draft discarded from this browser/);
    otherDiscard.closest("details").open = true;
    otherDiscard.focus();
    await act(async () => otherDiscard.click());
    assert.deepEqual([...browserDrafts.keys()], [otherStoreKey,otherAccountKey]);
    assert.ok(![...window.document.querySelectorAll("summary")].some(summary => summary.textContent.trim() === "Resume setup"));
    assert.equal(window.document.activeElement.textContent.trim(), "+ Create Packages");
    assert.ok([...window.document.querySelectorAll('[aria-label="Package status"] button')].some(button => button.textContent.trim() === "Draft"));
    assert.equal(harness.posts.length, 0);
  } finally {
    await harness.cleanup();
  }
});


test("a product added once is selectable in another package and a resumed batch", async () => {
  const browserDrafts = new Map();
  const harness = await setup([], [], [], {browserDrafts});
  const { dom } = harness;
  const { document } = dom.window;
  const dialog = dom.window.HTMLDialogElement.prototype;
  dialog.showModal ??= function () { this.open = true; };
  dialog.close ??= function () { this.open = false; };
  const itemField = (row, label) => `input[aria-label="Row ${row} · Inventory item 1 · ${label}"]`;
  const choose = async (row, label, query) => {
    await act(async () => input(dom, itemField(row,label),query));
    const option=[...document.querySelectorAll('[role="option"]')].find(element=>element.textContent.includes("BATCH-NEW-001"));
    assert.ok(option, "The new inventory item is in the batch lookup");
    await act(async () => option.click());
  };
  try {
    await harness.render();
    await act(async () => click(dom,"Create Packages"));
    await act(async () => input(dom,itemField(1,"Product Name"),"Same Batch Serum"));
    await act(async () => click(dom,"+ Add New Product"));
    await act(async () => {
      input(dom,"dialog label:nth-of-type(2) input","BATCH-NEW-001");
      document.querySelector("dialog form").dispatchEvent(new dom.window.Event("submit",{bubbles:true,cancelable:true}));
    });
    assert.equal(document.querySelector(itemField(1,"Inventory SKU")).value,"BATCH-NEW-001");
    await act(async () => input(dom,itemField(1,"Qty"),"2"));

    await choose(2,"Inventory SKU","batch-new");
    assert.equal(document.querySelector(itemField(2,"Inventory SKU")).value,"BATCH-NEW-001");
    assert.equal(document.querySelector(itemField(2,"Product Name")).value,"Same Batch Serum");
    assert.equal(document.querySelector(itemField(2,"Qty")).value,"");
    await act(async () => input(dom,itemField(2,"Qty"),"5"));
    assert.equal(document.querySelector(itemField(1,"Qty")).value,"2");

    await act(async () => click(dom,"Save as Draft"));
    const draft=browserDrafts.get(JSON.stringify(["qa@example.test","test-store","packages"]));
    assert.deepEqual(draft.grid.addedProducts,[{sku:"BATCH-NEW-001",name:"Same Batch Serum"}]);
    await act(async () => document.querySelector('[aria-label="Continue Package setup"]').click());
    await choose(3,"Product Name","same batch");
    assert.equal(document.querySelector(itemField(3,"Inventory SKU")).value,"BATCH-NEW-001");
    assert.equal(document.querySelector(itemField(3,"Qty")).value,"");
    assert.equal(document.querySelector(itemField(2,"Qty")).value,"5");
    assert.equal(harness.posts.length,0);
  } finally {
    await harness.cleanup();
  }
});
