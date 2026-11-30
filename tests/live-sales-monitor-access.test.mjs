import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const require = createRequire(import.meta.url);

test("idle Dashboard stays quiet and grant/revoke notifications use the authoritative access check", async () => {
  const calls = [];
  const timers = new Map();
  const visibility = new EventTarget();
  visibility.visibilityState = "visible";
  const network = new EventTarget();
  const effects = [];
  let state;
  let allowed = false;
  let joined, broadcast, cleanup, channelOptions;
  const subscription = {
    endpoint: "wss://example.test/realtime/v1",
    apiKey: "public",
    topic: "private-test-channel",
    renewInMs: 900_000,
  };

  class RealtimeClient {
    async disconnect() { cleanup = true; }
    channel(topic, options) {
      assert.equal(topic, subscription.topic);
      channelOptions = options;
      return {
        on(_kind, _filter, callback) { broadcast = callback; return this; },
        subscribe(callback) { joined = callback; return this; },
      };
    }
  }

  const { outputText } = ts.transpileModule(readFileSync("app/sales-cast-access.ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  runInNewContext(outputText, {
    exports,
    require(name) {
      if (name === "react") return {
        useRef: current => ({ current }),
        useState: () => [null, value => { state = value; }],
        useEffect: effect => { effects.push(effect); },
      };
      if (name === "@supabase/realtime-js") return { RealtimeClient };
      return require(name);
    },
    document: visibility,
    window: network,
    AbortController,
    AbortSignal,
    Date,
    setTimeout(fn, delay) { const id = Symbol(); timers.set(id, { fn, delay }); return id; },
    clearTimeout(id) { timers.delete(id); },
    async fetch(path) {
      calls.push(path);
      return { ok: true, json: async () => ({ allowed, subscription }) };
    },
  });

  assert.equal(exports.useSalesCastAccess("viewer@example.test", false, false), null);
  const unmount = effects[0]();
  effects[1]();
  await setImmediate();
  assert.equal(channelOptions.config.private, true);
  joined("SUBSCRIBED");
  await setImmediate();
  assert.equal(state.allowed, false);
  assert.equal(calls.length, 2);
  assert.equal(timers.size, 1, "an idle viewer only schedules subscription renewal");
  assert.ok([...timers.values()][0].delay > 800_000);

  broadcast({ payload: { allowed: true } });
  await setImmediate();
  assert.equal(state.allowed, false, "a signal cannot grant permission");

  allowed = true;
  broadcast();
  await setImmediate();
  assert.equal(state.allowed, true);
  assert.equal(timers.size, 2);
  assert.ok([...timers.values()].some(timer => timer.delay === 25_000), "only a live viewer gets expiry recovery");

  allowed = false;
  broadcast();
  await setImmediate();
  assert.equal(state.allowed, false);
  assert.equal(timers.size, 1, "revocation clears the recovery timer");
  unmount();
  await setImmediate();
  assert.equal(cleanup, true);
  assert.equal(timers.size, 0);
});
