export async function priceCart(items, db) {
  if (!Array.isArray(items) || !items.length) throw new Error("Your bag is empty");
  const quantities = new Map();
  for (const item of items) {
    const quantity = Number(item.quantity);
    if (!item.id || !Number.isInteger(quantity) || quantity < 1 || quantity > 25) {
      throw new Error("Invalid bag item");
    }
    const id = String(item.id);
    quantities.set(id, (quantities.get(id) || 0) + quantity);
    if (quantities.get(id) > 25) throw new Error("Invalid bag quantity");
  }

  const products = [];
  for (const [id, quantity] of quantities) {
    const product = await db.prepare("SELECT id, name, price, stock, item_weight_oz FROM products WHERE id = ?").bind(id).first();
    if (!product) throw new Error("A product in your bag is no longer available");
    if (product.stock < quantity) throw new Error(`Only ${product.stock} of ${product.name} are available`);
    if (!Number.isFinite(product.item_weight_oz) || product.item_weight_oz <= 0) {
      throw new Error(`Shipping weight is missing for ${product.name}`);
    }
    products.push({ ...product, quantity, unitPriceCents: Math.round(Number(product.price) * 100) });
  }
  const subtotalCents = products.reduce((sum, product) => sum + product.unitPriceCents * product.quantity, 0);
  // A single 2 oz packaging allowance applies to the whole parcel, not each item.
  const weightOz = 2 + products.reduce((sum, product) => sum + product.item_weight_oz * product.quantity, 0);
  const shippingCents = weightOz <= 16 ? 900 : 1300;
  return { products, subtotalCents, shippingCents, totalCents: subtotalCents + shippingCents };
}
