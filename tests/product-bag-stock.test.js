import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const script = readFileSync(new URL("../product.js", import.meta.url), "utf8");

async function productPage(stock, savedBag = [], dimensions = "") {
  const storage = new Map([["ah-bag", JSON.stringify(savedBag)]]);
  const node = () => ({ innerHTML: "", textContent: "", classList: { add() {}, remove() {} }, addEventListener() {} });
  const detail = node(), add = { dataset: { add: "bag" }, disabled: false, innerHTML: "" };
  const elements = new Map([
    ["#product-detail", detail],
    ["#bag-count", node()], ["#bag-items", node()],
    ["#bag-total", node()], ["#bag-shipping", node()],
    ["#checkout-btn", node()], ["#toast", node()]
  ]);
  let clickHandler;
  const document = {
    title: "",
    querySelector(selector) {
      return selector === "#product-detail [data-add]" ? add : elements.get(selector);
    },
    addEventListener(event, handler) { if(event === "click") clickHandler = handler; }
  };
  runInNewContext(script, {
    document,
    localStorage: {
      getItem(key) { return storage.get(key) || null; },
      setItem(key, value) { storage.set(key, value); }
    },
    location: { search: "?id=bag" },
    URLSearchParams,
    fetch: async url => url === "/api/products"
      ? { ok: true, json: async () => [{ id: "bag", name: "Handmade bag", stock, category: "accessories", price: 29, photos: [], dimensions }] }
      : { ok: true, json: async () => ({ shippingCents: 900, totalCents: 3800 }) },
    setTimeout() { return 1; },
    clearTimeout() {}
  });
  await new Promise(resolve => setImmediate(resolve));
  function click(target) {
    clickHandler({
      target: {
        closest(selector) {
          if(selector === "[data-add]" && target === "add") return add;
          if(selector === "[data-remove]" && target === "remove") return { dataset: { remove: "bag" } };
          return null;
        },
        classList: { contains() { return false; } }
      }
    });
  }
  return { storage, add, click, elements };
}

test("cannot add more than the product's available stock", async () => {
  const page = await productPage(2);
  page.click("add");
  assert.equal(page.add.disabled, false);
  page.click("add");
  assert.equal(page.add.disabled, true);
  assert.match(page.add.innerHTML, /All available in bag/);
  page.click("add");
  assert.equal(JSON.parse(page.storage.get("ah-bag"))[0].qty, 2);
  page.click("remove");
  assert.equal(page.add.disabled, false);
});

test("existing bag quantity above available stock is reduced on product load", async () => {
  const page = await productPage(1, [{ id: "bag", name: "Handmade bag", price: 29, qty: 3 }]);
  assert.equal(JSON.parse(page.storage.get("ah-bag"))[0].qty, 1);
  assert.equal(page.add.disabled, true);
  assert.match(page.elements.get("#toast").textContent, /updated to match current availability/);
});

test("sold-out products cannot be added, including from a stale bag", async () => {
  const page = await productPage(0, [{ id: "bag", name: "Handmade bag", price: 29, qty: 1 }]);
  assert.deepEqual(JSON.parse(page.storage.get("ah-bag")), []);
  assert.equal(page.add.disabled, true);
  page.click("add");
  assert.deepEqual(JSON.parse(page.storage.get("ah-bag")), []);
});

test("product details show dimensions when supplied and escape their contents", async () => {
  const product = await productPage(1, [], '5 × 7 × 2 in <script>alert(1)</script>');
  assert.match(product.elements.get("#product-detail").innerHTML, /<strong>Dimensions<\/strong> 5 × 7 × 2 in &lt;script&gt;/);
  const withoutDimensions = await productPage(1);
  assert.doesNotMatch(withoutDimensions.elements.get("#product-detail").innerHTML, /<strong>Dimensions<\/strong>/);
});
