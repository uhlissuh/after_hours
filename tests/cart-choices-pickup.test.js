import test from "node:test";
import assert from "node:assert/strict";
import { priceCart } from "../functions/_lib/cart.js";

const backpack = {
  id: "bp", name: "Mini Backpack- aqua", price: 29, stock: 3, item_weight_oz: 1.6,
  choice_options: '["Keychain loop","Ornament hanger"]'
};
const tote = { id: "tote", name: "Wavy tote", price: 75, stock: 2, item_weight_oz: 6, choice_options: "[]" };
const db = {
  prepare() {
    return { bind(id) { return { first: async () => ({ bp: backpack, tote }[id] || null) }; } };
  }
};

test("required choices are validated and summarized per product", async () => {
  await assert.rejects(priceCart([{ id: "bp", quantity: 1 }], db), /choose keychain loop or ornament hanger/);
  await assert.rejects(priceCart([{ id: "bp", quantity: 1, choice: "Something else" }], db), /choose/);
  await assert.rejects(priceCart([{ id: "tote", quantity: 1, choice: "Keychain loop" }], db), /Invalid option/);
  const cart = await priceCart([
    { id: "bp", quantity: 1, choice: "Keychain loop" },
    { id: "bp", quantity: 2, choice: "Ornament hanger" },
    { id: "tote", quantity: 1 }
  ], db);
  const bp = cart.products.find(product => product.id === "bp");
  assert.equal(bp.quantity, 3);
  assert.equal(bp.choices, "Keychain loop × 1, Ornament hanger × 2");
  assert.equal(cart.products.find(product => product.id === "tote").choices, "");
  // Stock is shared across choices.
  await assert.rejects(priceCart([
    { id: "bp", quantity: 2, choice: "Keychain loop" },
    { id: "bp", quantity: 2, choice: "Ornament hanger" }
  ], db), /Only 3/);
});

test("local pickup has no shipping charge", async () => {
  const items = [{ id: "tote", quantity: 1 }];
  const shipped = await priceCart(items, db, "shipping");
  assert.equal(shipped.shippingCents, 900);
  const pickup = await priceCart(items, db, "pickup");
  assert.equal(pickup.shippingCents, 0);
  assert.equal(pickup.totalCents, 7500);
  await assert.rejects(priceCart(items, db, "drone"), /shipping or local pickup/);
});

test("customer notes are validated and summarized per product", async () => {
  const engraved = { id: "pin", name: "Name pin", price: 12, stock: 5, item_weight_oz: 1, choice_options: "[]", note_prompt: "Name to embroider", note_required: 1 };
  const optional = { ...engraved, id: "opt", note_required: 0 };
  const notesDb = { prepare() { return { bind(id) { return { first: async () => ({ pin: engraved, opt: optional, tote }[id] || null) }; } }; } };
  await assert.rejects(priceCart([{ id: "pin", quantity: 1 }], notesDb), /Name to embroider/);
  await assert.rejects(priceCart([{ id: "tote", quantity: 1, note: "hi" }], notesDb), /Notes are not available/);
  await assert.rejects(priceCart([{ id: "pin", quantity: 1, note: "x".repeat(201) }], notesDb), /200 characters/);
  const cart = await priceCart([
    { id: "pin", quantity: 1, note: "  Maya  " },
    { id: "pin", quantity: 2, note: "Theo" },
    { id: "opt", quantity: 1 }
  ], notesDb);
  assert.equal(cart.products.find(product => product.id === "pin").notes, "“Maya” × 1; “Theo” × 2");
  assert.equal(cart.products.find(product => product.id === "opt").notes, "");
});
