import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const script = readFileSync(new URL("../product.js", import.meta.url), "utf8");
const bagScript = readFileSync(new URL("../bag.js", import.meta.url), "utf8");

async function productPage(stock, savedBag = [], dimensions = "", choice_options = [], note = {}) {
  const storage = new Map([["ah-bag", JSON.stringify(savedBag)]]);
  const node = () => ({ innerHTML: "", textContent: "", classList: { add() {}, remove() {} }, addEventListener() {} });
  const detail = node(), add = { dataset: { add: "bag" }, disabled: false, innerHTML: "" };
  const elements = new Map([
    ["#product-detail", detail],
    ["#bag-count", node()], ["#bag-items", node()],
    ["#bag-total", node()], ["#bag-shipping", node()],
    ["#checkout-btn", node()], ["#toast", node()],
    ["#product-note-input", { value: "" }], ["#product-note-error", node()], ["#product-note", node()]
  ]);
  let clickHandler, picked = null;
  const document = {
    title: "",
    querySelector(selector) {
      if (selector === 'input[name="product-choice"]:checked') return picked ? { value: picked } : null;
      return selector === "#product-detail [data-add]" ? add : elements.get(selector);
    },
    querySelectorAll() { return []; },
    addEventListener(event, handler) { if(event === "click") clickHandler = handler; }
  };
  const context = {
    document,
    localStorage: {
      getItem(key) { return storage.get(key) || null; },
      setItem(key, value) { storage.set(key, value); }
    },
    location: { search: "?id=bag" },
    URLSearchParams,
    fetch: async url => url === "/api/products"
      ? { ok: true, json: async () => [{ id: "bag", name: "Handmade bag", stock, category: "accessories", price: 29, photos: [], dimensions, choice_options, ...note }] }
      : { ok: true, json: async () => ({ shippingCents: 900, totalCents: 3800 }) },
    setTimeout() { return 1; },
    clearTimeout() {}
  };
  context.window = context;
  runInNewContext(bagScript, context);
  runInNewContext(script, context);
  await new Promise(resolve => setImmediate(resolve));
  function click(target) {
    clickHandler({
      target: {
        closest(selector) {
          if(selector === "[data-add]" && target === "add") return add;
          if(selector === "[data-remove-index]" && target === "remove") return { dataset: { removeIndex: "0" } };
          return null;
        },
        classList: { contains() { return false; } }
      }
    });
  }
  return { storage, add, click, elements, choose(value) { picked = value; } };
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

test("a required choice must be picked before adding, and each choice is its own bag line", async () => {
  const page = await productPage(3, [], "", ["Keychain loop", "Ornament hanger"]);
  assert.match(page.elements.get("#product-detail").innerHTML, /Choose one/);
  page.click("add");
  assert.deepEqual(JSON.parse(page.storage.get("ah-bag")), []);
  page.choose("Keychain loop");
  page.click("add");
  page.choose("Ornament hanger");
  page.click("add");
  page.click("add");
  const bag = JSON.parse(page.storage.get("ah-bag"));
  assert.deepEqual(bag.map(item => [item.choice, item.qty]), [["Keychain loop", 1], ["Ornament hanger", 2]]);
  // Stock (3) is shared across choices.
  assert.equal(page.add.disabled, true);
});

test("a required customer note must be filled in, and different notes are separate bag lines", async () => {
  const page = await productPage(5, [], "", [], { note_prompt: "Name to embroider", note_required: 1 });
  assert.match(page.elements.get("#product-detail").innerHTML, /Name to embroider <em>\(required\)<\/em>/);
  page.click("add");
  assert.deepEqual(JSON.parse(page.storage.get("ah-bag")), []);
  assert.match(page.elements.get("#product-note-error").textContent, /Name to embroider/);
  page.elements.get("#product-note-input").value = "  Maya ";
  page.click("add");
  page.elements.get("#product-note-input").value = "Theo";
  page.click("add");
  page.click("add");
  const bag = JSON.parse(page.storage.get("ah-bag"));
  assert.deepEqual(bag.map(item => [item.note, item.qty]), [["Maya", 1], ["Theo", 2]]);
});
