import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { build } from "esbuild";
import { signPaymentJob } from "../app/payment-gateway-signature.mjs";

const require = createRequire(import.meta.url);
const { NextRequest } = require("next/server");
const built = await build({ entryPoints: ["proxy.ts"], bundle: true, write: false,
  platform: "node", format: "cjs", packages: "external" });
const proxyModule = { exports: {} };
Function("module", "exports", "require", built.outputFiles[0].text)(proxyModule, proxyModule.exports, require);
const { proxy } = proxyModule.exports;

test("only the signed payment import POST reaches its handler without a dashboard session", async () => {
  const path = "/api/admin/payment-gateway";
  const timestamp = String(Date.now());
  const body = '{}';
  const headers = { "x-payment-time": timestamp,
    "x-payment-signature": signPaymentJob("test-secret", "staging", timestamp, body) };
  const request = (endpoint, method, requestHeaders) => new NextRequest(`https://example.invalid${endpoint}`, {
    method, headers: requestHeaders, body: method === "POST" ? body : undefined,
  });
  assert.equal((await proxy(request(path, "POST", headers))).headers.get("x-middleware-next"), "1");
  assert.equal((await proxy(request(path, "POST", {}))).status, 401);
  assert.equal((await proxy(request(path, "POST", { ...headers, "x-payment-signature": "bad" }))).status, 401);
  assert.equal((await proxy(request(path, "GET", headers))).status, 401);
  assert.equal((await proxy(request("/api/payment-gateway", "POST", headers))).status, 401);
  assert.equal((await proxy(request("/api/admin/payment-gateway/other", "POST", headers))).status, 401);
});
