import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { JSDOM } from "jsdom";
import React, { act } from "react";
import { parseBrandIpCaseBatch } from "../app/brand-ip-case-import.ts";

const dir = new URL("../node_modules/.brand-ip-case-report-test/", import.meta.url);
await mkdir(dir, { recursive: true });
const entry = new URL("../app/brand-ip-case-report.tsx", import.meta.url);
const output = new URL("report.mjs", dir);
await build({ entryPoints: [fileURLToPath(entry)], outfile: fileURLToPath(output),
  bundle: true, platform: "browser", packages: "external", format: "esm", jsx: "automatic" });
const { BrandIpCaseReport } = await import(output);
const { createRoot } = await import("react-dom/client");

const input = { caseId: "900001", storeId: "test-store", brand: "Test mark", project: "Test project",
  registrationNo: "TM2026000001", createdAt: "2026-12-24T15:50:00+08:00", updatedAt: "2026-12-24T15:52:00+08:00",
  status: "Approved", sellerCount: 1, listingCount: 1, approvedListings: 1, rejectedListings: 0 };

test("import contract accepts sanitized aggregates and rejects duplicates and private listing fields", () => {
  assert.deepEqual(parseBrandIpCaseBatch({ cases: [input] }), [input]);
  assert.equal(parseBrandIpCaseBatch({ cases: [input, input] }), null);
  assert.equal(parseBrandIpCaseBatch({ cases: [{ ...input, privateListingLink: "test" }] }), null);
});

test("the protected case report renders authoritative totals, status and store scope", async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: "https://staging.example.test/" });
  const document = dom.window.document;
  const globals = { window: dom.window, document, IS_REACT_ACT_ENVIRONMENT: true };
  const prior = Object.fromEntries([...Object.keys(globals), "fetch"].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  const root = createRoot(document.getElementById("root"));
  const { createdAt, updatedAt, ...summary } = input;
  const first = { ...summary, createdOn: createdAt.slice(0,10), updatedOn: updatedAt.slice(0,10), storeName: "Test store" };
  const counts = [1,1,1,1,39,18,12,169,56];
  const cases = counts.map((count, i) => ({ ...first, caseId: String(900001-i), listingCount: count, approvedListings: count }));
  const calls = [];
  globalThis.fetch = async url => {
    calls.push(String(url));
    if (String(url).endsWith("other")) return new Response(null, { status: 403 });
    return Response.json({ cases, canImportCaseStatus: true });
  };
  try {
    await act(async () => root.render(React.createElement(BrandIpCaseReport, { storeId:"all", storeName:"All Stores", refreshKey:0 })));
    assert.equal(calls[0], "/api/brand-ip-case-import?storeId=all");
    assert.deepEqual([...document.querySelectorAll('[aria-label="Report summary"] strong')].map(el => el.textContent), ["9","298","298","9"]);
    assert.match(document.querySelector('tbody tr').textContent, /#900001.*Approved.*1 \/ 1/);
    assert.equal(document.querySelectorAll('tbody tr').length,9);
    assert.ok([...document.querySelectorAll('button')].some(el => el.textContent === "Import Case Status"));
    await act(async () => root.render(React.createElement(BrandIpCaseReport, { storeId:"other", storeName:"Other", refreshKey:0 })));
    assert.equal(calls.at(-1), "/api/brand-ip-case-import?storeId=other");
    assert.match(document.querySelector('[role="alert"]').textContent,/do not have access/);
    assert.equal(document.querySelectorAll('tbody tr').length,0);
    assert.ok(![...document.querySelectorAll('button')].some(el => el.textContent === "Import Case Status"));
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
    for (const [key, desc] of Object.entries(prior)) {
      if (desc) Object.defineProperty(globalThis, key, desc);
      else delete globalThis[key];
    }
  }
});
