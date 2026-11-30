import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

test("class page shows the changing live seat count", async () => {
  const availability = { textContent: "" };
  let refresh, calls = 0;
  const context = {
    document: {
      hidden: false,
      querySelector: () => availability,
      addEventListener() {}
    },
    fetch: async (_url, options) => {
      assert.equal(options.cache, "no-store");
      return { ok: true, json: async () => ({ seatsAvailable: [4, 1, 0][calls++], registrationOpen: true }) };
    },
    setInterval(handler, ms) {
      assert.equal(ms, 10000);
      refresh = handler;
    }
  };
  context.window = context;
  runInNewContext(readFileSync(new URL("../workshop-availability.js", import.meta.url), "utf8"), context);
  runInNewContext(readFileSync(new URL("../lessons-availability.js", import.meta.url), "utf8"), context);
  const settled = () => new Promise(resolve => setImmediate(resolve));
  await settled();
  assert.match(availability.textContent, /4 spots available/);
  refresh();
  await settled();
  assert.match(availability.textContent, /1 spot available/);
  refresh();
  await settled();
  assert.match(availability.textContent, /No spots available/);
});
