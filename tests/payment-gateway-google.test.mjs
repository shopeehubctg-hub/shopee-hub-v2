import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { expectedUsernames, googleClient } from "../tools/payment-gateway-google.mjs";

test("the monthly runner refreshes a delegated Google Drive token once for concurrent requests", async (t) => {
  const credentials = join(await mkdtemp(join(tmpdir(), "payment-gateway-oauth-test-")), "oauth-fixture.json");
  await writeFile(credentials, JSON.stringify({ type: "authorized_user", client_id: "test-client",
    client_secret: "test-secret", refresh_token: "test-refresh-token" }));

  let now = 0;
  let exchanges = 0;
  t.mock.method(Date, "now", () => now);
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (url === "https://oauth2.googleapis.com/token") {
      assert.equal(options.method, "POST");
      assert.equal(options.redirect, "error");
      assert.deepEqual(Object.fromEntries(options.body), { grant_type: "refresh_token", client_id: "test-client",
        client_secret: "test-secret", refresh_token: "test-refresh-token" });
      return Response.json({ access_token: `test-token-${++exchanges}`, expires_in: 3600 });
    }
    assert.match(url, /^https:\/\/www\.googleapis\.com\/drive\/v3\//);
    return Response.json({ authorization: options.headers.Authorization });
  });

  const google = await googleClient(credentials);
  const endpoint = "https://www.googleapis.com/drive/v3/files";
  assert.equal((await google(endpoint)).authorization, "Bearer test-token-1");
  now = 3_580_000;
  const results = await Promise.all([google(endpoint), google(endpoint)]);
  assert.deepEqual(results.map((result) => result.authorization), ["Bearer test-token-2", "Bearer test-token-2"]);
  assert.equal(exchanges, 2);
});

test("Shopee MY coverage retains unclassified sellers and excludes known Singapore entries", async () => {
  const names = await expectedUsernames(async () => ({ valueRanges: [{ values: [
    ["Store whose name omits the country", "ncxlrz.sg", "All Statement"],
    ["A newly listed store Singapore", "new-external", "All Statement"],
    ["Unclassified store", "new-store", "All Statement"],
    ["AgePros By Swissmed", "AGEPROS.OS", "All Statement"],
    ["AgePros By Swissmed", "agepros.os", "All Statement"],
    ["Balance statement only", "other-store", "Balance Transaction Report only"],
  ] }] }));
  assert.deepEqual(names, ["new-store", "agepros.os"]);
});
