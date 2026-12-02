import { priceCart } from "../_lib/cart.js";
import { getSession, isAdminEmail } from "../_lib/auth.js";
import { LIVE_CHECKOUT_ENABLED } from "../_lib/stripe-mode.js";
import { closePendingOrder } from "../_lib/reservations.js";
import { reconcileReservations } from "../_lib/reconcile-reservations.js";

function stripeErrorMessage(payload) {
  return payload?.error?.message || "Stripe could not start checkout";
}

export async function onRequestPost({ request, env }) {
  const ownerSession = await getSession(request, env);
  if (request.headers.get("origin") !== new URL(request.url).origin) {
    return new Response("Forbidden", { status: 403 });
  }
  // Only approved admins can opt into test mode; everyone else uses live checkout.
  const stripeMode = ownerSession && isAdminEmail(ownerSession.email) && ownerSession.checkout_test
    ? "sandbox" : "live";
  if (stripeMode === "live" && !LIVE_CHECKOUT_ENABLED) {
    return new Response("Live checkout is not available yet.", { status: 503 });
  }
  const stripeKey = stripeMode === "sandbox" ? env.STRIPE_SANDBOX_SECRET_KEY : env.STRIPE_LIVE_SECRET_KEY;
  if (!stripeKey) return new Response(`${stripeMode} checkout has not been configured yet`, { status: 503 });

  const payload = await request.json().catch(() => null);
  if (stripeMode === "live" && Array.isArray(payload?.items)) {
    await reconcileReservations(env.DB, stripeKey, payload.items.map(item => item?.id).filter(Boolean));
  }
  let cart;
  try {
    cart = await priceCart(payload?.items, env.DB, payload?.fulfillment || "shipping");
  } catch (error) {
    return new Response(error.message, { status: 400 });
  }

  const orderId = crypto.randomUUID();
  const { products, fulfillment, subtotalCents, shippingCents } = cart;
  // Stripe Checkout sessions may expire no earlier than 30 minutes.
  const expiresAt = Math.floor(Date.now() / 1000) + 31 * 60;
  try {
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO orders (id, status, subtotal_cents, created_at, stripe_mode, stock_reserved, reservation_expires_at, fulfillment)
         VALUES (?, 'pending', ?, ?, ?, ?, ?, ?)`
      ).bind(orderId, subtotalCents, Date.now(), stripeMode, stripeMode === "live" ? 1 : 0,
        stripeMode === "live" ? expiresAt * 1000 : null, fulfillment),
      ...products.map(product => env.DB.prepare(
        "INSERT INTO order_items (order_id, product_id, product_name, unit_price_cents, quantity, choices, notes) VALUES (?, ?, ?, ?, ?, ?, ?)"
      ).bind(orderId, product.id, product.name, product.unitPriceCents, product.quantity, product.choices, product.notes))
    ]);
  } catch (error) {
    if (!String(error?.message).includes("Insufficient stock")) throw error;
    return new Response("An item in your bag is no longer available. Please refresh and try again.", { status: 409 });
  }

  const origin = new URL(request.url).origin;
  const form = new URLSearchParams();
  form.set("mode", "payment");
  form.set("success_url", `${origin}/order-confirmation.html?session_id={CHECKOUT_SESSION_ID}`);
  form.set("cancel_url", `${origin}/?checkout=cancel`);
  form.set("metadata[order_id]", orderId);
  form.set("metadata[fulfillment]", fulfillment);
  form.set("expires_at", String(expiresAt));
  if (fulfillment === "pickup") {
    // No address needed; a phone number helps arrange the pickup.
    form.set("phone_number_collection[enabled]", "true");
    form.set("custom_text[submit][message]", "Local pickup in NE Portland, OR. We'll email you to arrange a time.");
  } else {
    form.set("shipping_address_collection[allowed_countries][0]", "US");
    form.set("shipping_options[0][shipping_rate_data][type]", "fixed_amount");
    form.set("shipping_options[0][shipping_rate_data][fixed_amount][amount]", String(shippingCents));
    form.set("shipping_options[0][shipping_rate_data][fixed_amount][currency]", "usd");
    form.set("shipping_options[0][shipping_rate_data][display_name]", "US shipping");
  }
  products.forEach((product, index) => {
    form.set(`line_items[${index}][price_data][currency]`, "usd");
    form.set(`line_items[${index}][price_data][unit_amount]`, String(product.unitPriceCents));
    form.set(`line_items[${index}][price_data][product_data][name]`, product.name);
    const description = [product.choices, product.notes && `Note: ${product.notes}`].filter(Boolean).join(" · ");
    if (description) form.set(`line_items[${index}][price_data][product_data][description]`, description.slice(0, 500));
    form.set(`line_items[${index}][quantity]`, String(product.quantity));
  });

  let stripeResponse, session;
  try {
    stripeResponse = await fetch("https://api.stripe.com/v1/checkout/sessions", {
      method: "POST",
      headers: {
        authorization: `Bearer ${stripeKey}`,
        "content-type": "application/x-www-form-urlencoded"
      },
      body: form
    });
    session = await stripeResponse.json();
  } catch {
    await closePendingOrder(env.DB, orderId, stripeMode, "failed");
    return new Response("Stripe could not start checkout", { status: 502 });
  }
  if (!stripeResponse.ok || !session.url || !session.id) {
    await closePendingOrder(env.DB, orderId, stripeMode, "failed");
    return new Response(stripeErrorMessage(session), { status: 502 });
  }
  // The returned session, not the key's spelling, is the source of truth.
  // Never expose a live payment URL to a sandbox shopper (or the reverse).
  if (session.livemode !== (stripeMode === "live")) {
    await closePendingOrder(env.DB, orderId, stripeMode, "failed");
    return new Response("Stripe credentials do not match this checkout mode", { status: 503 });
  }

  await env.DB.prepare("UPDATE orders SET stripe_session_id = ? WHERE id = ?").bind(session.id, orderId).run();
  return Response.json({ url: session.url });
}
