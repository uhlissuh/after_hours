export const FULFILLMENT_METHODS = new Set(["shipping", "pickup"]);

export function parseChoiceOptions(value) {
  try {
    const options = JSON.parse(value || "[]");
    return Array.isArray(options) ? options.filter(option => typeof option === "string" && option) : [];
  } catch {
    return [];
  }
}

export const NOTE_MAX_LENGTH = 200;

export async function priceCart(items, db, fulfillment = "shipping") {
  if (!FULFILLMENT_METHODS.has(fulfillment)) throw new Error("Choose shipping or local pickup");
  if (!Array.isArray(items) || !items.length) throw new Error("Your bag is empty");
  // Quantities are tracked per product (stock is per product); choices are
  // counted per product so the order can record e.g. "Keychain loop × 2".
  const lines = new Map();
  for (const item of items) {
    const quantity = Number(item.quantity);
    if (!item.id || !Number.isInteger(quantity) || quantity < 1 || quantity > 25) {
      throw new Error("Invalid bag item");
    }
    const id = String(item.id);
    const line = lines.get(id) || { quantity: 0, choices: new Map(), notes: new Map() };
    line.quantity += quantity;
    if (line.quantity > 25) throw new Error("Invalid bag quantity");
    const choice = typeof item.choice === "string" ? item.choice : "";
    line.choices.set(choice, (line.choices.get(choice) || 0) + quantity);
    const note = typeof item.note === "string" ? item.note.replace(/\s+/g, " ").trim() : "";
    if (note.length > NOTE_MAX_LENGTH) throw new Error(`Notes can be up to ${NOTE_MAX_LENGTH} characters`);
    line.notes.set(note, (line.notes.get(note) || 0) + quantity);
    lines.set(id, line);
  }

  const products = [];
  for (const [id, line] of lines) {
    const product = await db.prepare(
      "SELECT id, name, price, stock, item_weight_oz, choice_options, note_prompt, note_required FROM products WHERE id = ?"
    ).bind(id).first();
    if (!product) throw new Error("A product in your bag is no longer available");
    const options = parseChoiceOptions(product.choice_options);
    for (const choice of line.choices.keys()) {
      if (options.length ? !options.includes(choice) : choice !== "") {
        throw new Error(options.length
          ? `Please choose ${options.join(" or ").toLowerCase()} for ${product.name}. Remove it from your bag and add it again.`
          : `Invalid option for ${product.name}`);
      }
    }
    const notePrompt = String(product.note_prompt || "").trim();
    if (!notePrompt && [...line.notes.keys()].some(Boolean)) throw new Error(`Notes are not available for ${product.name}`);
    if (notePrompt && Number(product.note_required) && line.notes.has("")) {
      throw new Error(`Please add “${notePrompt}” for ${product.name}. Remove it from your bag and add it again.`);
    }
    if (product.stock < line.quantity) throw new Error(`Only ${product.stock} of ${product.name} are available`);
    if (!Number.isFinite(product.item_weight_oz) || product.item_weight_oz <= 0) {
      throw new Error(`Shipping weight is missing for ${product.name}`);
    }
    const choices = options.length
      ? [...line.choices].map(([choice, count]) => `${choice} × ${count}`).join(", ")
      : "";
    const notes = [...line.notes].filter(([note]) => note).map(([note, count]) => `“${note}” × ${count}`).join("; ");
    products.push({
      id: product.id, name: product.name, stock: product.stock, item_weight_oz: product.item_weight_oz,
      quantity: line.quantity, choices, notes, unitPriceCents: Math.round(Number(product.price) * 100)
    });
  }
  const subtotalCents = products.reduce((sum, product) => sum + product.unitPriceCents * product.quantity, 0);
  // A single 2 oz packaging allowance applies to the whole parcel, not each item.
  const weightOz = 2 + products.reduce((sum, product) => sum + product.item_weight_oz * product.quantity, 0);
  const shippingCents = fulfillment === "pickup" ? 0 : weightOz <= 16 ? 900 : 1300;
  return { products, fulfillment, subtotalCents, shippingCents, totalCents: subtotalCents + shippingCents };
}
