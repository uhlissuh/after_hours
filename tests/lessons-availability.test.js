import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

test("class page shows the changing live seat count", async () => {
  const availability = { textContent: "" };
  const attrs = {};
  const signup = {
    dataset: { href: "/workshop-signup.html" }, classes: new Set(["is-disabled"]),
    classList: { toggle(name, on) { on ? signup.classes.add(name) : signup.classes.delete(name); } },
    setAttribute(name, value) { attrs[name] = value; }, removeAttribute(name) { delete attrs[name]; }
  };
  let refresh, calls = 0;
  const context = {
    document: {
      hidden: false,
      querySelector: selector => selector === "#class-signup" ? signup : availability,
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
  assert.equal(signup.classes.has("is-disabled"), false);
  assert.equal(signup.href, "/workshop-signup.html");
  refresh();
  await settled();
  assert.match(availability.textContent, /1 spot available/);
  refresh();
  await settled();
  assert.match(availability.textContent, /No spots available/);
});

test("sign-up button is grayed out while registration is coming soon", async () => {
  const availability = { textContent: "" };
  const signup = {
    dataset: { href: "/workshop-signup.html" }, classes: new Set(),
    classList: { toggle(name, on) { on ? signup.classes.add(name) : signup.classes.delete(name); } },
    setAttribute() {}, removeAttribute(name) { if (name === "href") delete signup.href; }
  };
  const context = {
    document: { hidden: false, querySelector: s => s === "#class-signup" ? signup : availability, addEventListener() {} },
    fetch: async () => ({ ok: true, json: async () => ({ seatsAvailable: 4, registrationOpen: false }) }),
    setInterval() {}
  };
  context.window = context;
  runInNewContext(readFileSync(new URL("../workshop-availability.js", import.meta.url), "utf8"), context);
  runInNewContext(readFileSync(new URL("../lessons-availability.js", import.meta.url), "utf8"), context);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(availability.textContent, "Registration coming soon");
  assert.ok(signup.classes.has("is-disabled"));
  assert.equal(signup.href, undefined);
});
