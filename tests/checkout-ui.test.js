import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const script = readFileSync(new URL("../checkout-mode.js", import.meta.url), "utf8");

async function checkoutUi(mode) {
  const button = { disabled: true, innerHTML: "admin checkout only" };
  const banner = { hidden: true, textContent: "" };
  runInNewContext(script, {
    document: {
      querySelector(selector) {
        return selector === "#checkout-btn" ? button : banner;
      }
    },
    fetch: async () => ({ json: async () => mode })
  });
  await new Promise(resolve => setImmediate(resolve));
  return { button, banner };
}

test("public visitors can use live checkout after the mode response loads", async () => {
  for (const page of ["index.html", "product.html"]) {
    const html = readFileSync(new URL(`../${page}`, import.meta.url), "utf8");
    assert.match(html, /id="checkout-btn" disabled/);
  }
  const { button, banner } = await checkoutUi({
    testMode: false, liveEnabled: true, canCheckout: true, isAdmin: false
  });
  assert.equal(button.disabled, false);
  assert.match(button.innerHTML, /^checkout /);
  assert.equal(banner.hidden, true);
});

test("admins see a distinct warning for sandbox and live checkout", async () => {
  const sandbox = await checkoutUi({ testMode: true, liveEnabled: true, canCheckout: true, isAdmin: true });
  assert.equal(sandbox.button.disabled, false);
  assert.match(sandbox.banner.textContent, /SANDBOX/);
  const live = await checkoutUi({ testMode: false, liveEnabled: true, canCheckout: true, isAdmin: true });
  assert.equal(live.button.disabled, false);
  assert.match(live.button.innerHTML, /live admin checkout/);
  assert.match(live.banner.textContent, /real charge/);
});
