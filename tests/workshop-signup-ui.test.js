import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

test("workshop spots refresh while the page is open without losing a started form", async () => {
  const button = { disabled: false };
  const form = {
    hidden: true,
    querySelector: () => button,
    addEventListener() {},
    typedValue: "Parent has started this form"
  };
  const availability = { textContent: "" };
  const notice = { textContent: "" };
  let refresh, onVisibilityChange, calls = 0;
  const responses = [4, 2, 0, 1];
  const document = {
    hidden: false,
    querySelector(selector) {
      return {
        "#workshop-form": form,
        "#workshop-availability": availability,
        "#workshop-error": { textContent: "" },
        "#workshop-notice": notice
      }[selector];
    },
    addEventListener(_event, handler) { onVisibilityChange = handler; }
  };
  const context = {
    document, location: { search: "" }, URLSearchParams,
    fetch: async (_url, options) => {
      assert.equal(options.cache, "no-store");
      return { ok: true, json: async () => ({ seatsAvailable: responses[calls++], registrationOpen: true }) };
    },
    setInterval(handler, ms) { assert.equal(ms, 10000); refresh = handler; }
  };
  context.window = context;
  runInNewContext(readFileSync(new URL("../workshop-availability.js", import.meta.url), "utf8"), context);
  runInNewContext(readFileSync(new URL("../workshop-signup.js", import.meta.url), "utf8"), context);
  const settled = () => new Promise(resolve => setImmediate(resolve));
  await settled();
  assert.match(availability.textContent, /4 spots available/);
  assert.equal(form.hidden, false);

  refresh();
  await settled();
  assert.match(availability.textContent, /2 spots available/);
  document.hidden = true;
  refresh();
  await settled();
  assert.equal(calls, 2);
  document.hidden = false;
  onVisibilityChange();
  await settled();
  assert.match(availability.textContent, /No spots available/);
  assert.equal(button.disabled, true);
  assert.equal(form.hidden, false);
  assert.equal(form.typedValue, "Parent has started this form");

  refresh();
  await settled();
  assert.match(availability.textContent, /1 spot available/);
  assert.equal(button.disabled, false);
});
