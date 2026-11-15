import { priceCart } from "../_lib/cart.js";
import { getSession } from "../_lib/auth.js";
import { LIVE_CHECKOUT_ENABLED } from "../_lib/stripe-mode.js";

function stripeErrorMessage(payload) {
  return payload?.error?.message || "Stripe could not start checkout";
}

export async function onRequestPost({ request, env }) {
  const ownerSession = await getSession(request, env);
  const stripeMode = ownerSession?.checkout_test ? "sandbox" : "live";
  if (stripeMode === "live" && !LIVE_CHECKOUT_ENABLED) {
    return new Response("Live checkout is not available yet. Only the owner can use sandbox checkout.", { status: 503 });
  }
  const stripeKey = stripeMode === "sandbox" ? env.STRIPE_SANDBOX_SECRET_KEY : env.STRIPE_LIVE_SECRET_KEY;
  if (!stripeKey) return new Response(`${stripeMode} checkout has not been configured yet`, { status: 503 });
  if (!stripeKey.startsWith(stripeMode === "sandbox" ? "sk_test_" : "sk_live_")) {
    return new Response(`${stripeMode} Stripe credentials do not match this mode`, { status: 503 });
  }

  const payload = await request.json().catch(() => null);
  let cart;
  try {
    cart = await priceCart(payload?.items, env.DB);
  } catch (error) {
    return new Response(error.message, { status: 400 });
  }

  const orderId = crypto.randomUUID();
  const { products, subtotalCents, shippingCents } = cart;
  await env.DB.batch([
    env.DB.prepare("INSERT INTO orders (id, status, subtotal_cents, created_at, stripe_mode) VALUES (?, 'pending', ?, ?, ?)")
      .bind(orderId, subtotalCents, Date.now(), stripeMode),
    ...products.map(product => env.DB.prepare(
      "INSERT INTO order_items (order_id, product_id, product_name, unit_price_cents, quantity) VALUES (?, ?, ?, ?, ?)"
    ).bind(orderId, product.id, product.name, product.unitPriceCents, product.quantity))
  ]);

  const origin = new URL(request.url).origin;
  const form = new URLSearchParams();
  form.set("mode", "payment");
  form.set("success_url", `${origin}/order-confirmation.html?session_id={CHECKOUT_SESSION_ID}`);
  form.set("cancel_url", `${origin}/?checkout=cancel`);
  form.set("shipping_address_collection[allowed_countries][0]", "US");
  form.set("metadata[order_id]", orderId);
  form.set("shipping_options[0][shipping_rate_data][type]", "fixed_amount");
  form.set("shipping_options[0][shipping_rate_data][fixed_amount][amount]", String(shippingCents));
  form.set("shipping_options[0][shipping_rate_data][fixed_amount][currency]", "usd");
  form.set("shipping_options[0][shipping_rate_data][display_name]", "US shipping");
  products.forEach((product, index) => {
    form.set(`line_items[${index}][price_data][currency]`, "usd");
    form.set(`line_items[${index}][price_data][unit_amount]`, String(product.unitPriceCents));
    form.set(`line_items[${index}][price_data][product_data][name]`, product.name);
    form.set(`line_items[${index}][quantity]`, String(product.quantity));
  });

  const stripeResponse = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: {
      authorization: `Bearer ${stripeKey}`,
      "content-type": "application/x-www-form-urlencoded"
    },
    body: form
  });
  const session = await stripeResponse.json();
  if (!stripeResponse.ok) {
    await env.DB.batch([
      env.DB.prepare("DELETE FROM order_items WHERE order_id = ?").bind(orderId),
      env.DB.prepare("DELETE FROM orders WHERE id = ?").bind(orderId)
    ]);
    return new Response(stripeErrorMessage(session), { status: 502 });
  }

  await env.DB.prepare("UPDATE orders SET stripe_session_id = ? WHERE id = ?").bind(session.id, orderId).run();
  return Response.json({ url: session.url });
}
