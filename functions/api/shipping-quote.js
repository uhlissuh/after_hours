import { priceCart } from "../_lib/cart.js";

export async function onRequestPost({ request, env }) {
  const payload = await request.json().catch(() => null);
  try {
    const { subtotalCents, shippingCents, totalCents } = await priceCart(payload?.items, env.DB, payload?.fulfillment || "shipping");
    return Response.json({ subtotalCents, shippingCents, totalCents });
  } catch (error) {
    return new Response(error.message, { status: 400 });
  }
}
