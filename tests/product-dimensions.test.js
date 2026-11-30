import test from "node:test";
import assert from "node:assert/strict";
import { onRequestPost, onRequestPut } from "../functions/api/products.js";

function database() {
  const writes = [];
  return {
    writes,
    prepare(sql) {
      return {
        bind(...values) {
          return {
            first: async () => sql.includes("FROM sessions")
              ? { token: "owner", email: "alissasobo@gmail.com" }
              : { photos: "[]" },
            run: async () => { writes.push({ sql, values }); return { meta: { changes: 1 } }; }
          };
        }
      };
    }
  };
}

const product = {
  id: "existing", name: "Handmade bag", category: "accessories",
  price: 29, stock: 1, item_weight_oz: 1.6, photos: [],
  dimensions: " 5 × 7 × 2 in "
};

test("admin can save and update optional product dimensions", async () => {
  const db = database(), env = { DB: db };
  const url = "https://after-hours-crafts.pages.dev/api/products";
  const create = await onRequestPost({
    request: new Request(url, { method: "POST", body: JSON.stringify(product), headers: { cookie: "ah_session=owner" } }),
    env
  });
  assert.equal(create.status, 201);
  assert.match(db.writes[0].sql, /dimensions/);
  assert.ok(db.writes[0].values.includes("5 × 7 × 2 in"));

  const update = await onRequestPut({
    request: new Request(url, { method: "PUT", body: JSON.stringify({ ...product, dimensions: "8 × 9 in" }), headers: { cookie: "ah_session=owner" } }),
    env
  });
  assert.equal(update.status, 200);
  assert.ok(db.writes[1].values.includes("8 × 9 in"));
});
