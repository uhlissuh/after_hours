import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const script = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const bagScript = readFileSync(new URL("../bag.js", import.meta.url), "utf8");

async function storefront(response) {
  const grid = { innerHTML: "" };
  const activeFilter = { dataset: { filter: "all" } };
  const document = {
    querySelector(selector) {
      if (selector === "#product-grid") return grid;
      if (selector === ".filter.active") return activeFilter;
      return null;
    },
    querySelectorAll() { return []; },
    addEventListener() {}
  };
  let resolveFetch;
  const fetch = () => new Promise(resolve => { resolveFetch = resolve; });
  const context = {
    document, fetch,
    localStorage: { getItem() { return null; } },
    location: { search: "" },
    URLSearchParams
  };
  context.window = context;
  runInNewContext(bagScript, context);
  runInNewContext(script, context);
  assert.match(grid.innerHTML, /Loading the shop/);
  resolveFetch(response);
  await new Promise(resolve => setImmediate(resolve));
  return { grid, activeFilter };
}

test("storefront shows an error rather than sample products when API fails", async () => {
  const { grid } = await storefront({ ok: false });
  assert.match(grid.innerHTML, /The shop is unavailable right now/);
  assert.doesNotMatch(grid.innerHTML, /product-detail-hit|Patchwork market tote/);
});

test("storefront shows an error rather than sample products for an empty catalog", async () => {
  const { grid } = await storefront({ ok: true, json: async () => [] });
  assert.match(grid.innerHTML, /The shop is unavailable right now/);
  assert.doesNotMatch(grid.innerHTML, /product-detail-hit|Patchwork market tote/);
});

test("storefront renders products returned by the API", async () => {
  const { grid } = await storefront({
    ok: true,
    json: async () => [{ id: "real-item", name: "Handmade bag", category: "accessories", price: 29, photos: [] }]
  });
  assert.match(grid.innerHTML, /Handmade bag/);
  assert.match(grid.innerHTML, /product\.html\?id=real-item/);
  assert.doesNotMatch(grid.innerHTML, /Patchwork market tote|unavailable/);
});
