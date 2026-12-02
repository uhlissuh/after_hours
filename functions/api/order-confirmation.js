export async function onRequestGet({ request, env }) {
  const sessionId = new URL(request.url).searchParams.get("session_id");
  if (!sessionId || sessionId.length > 255) return new Response("Missing Checkout Session", { status: 400 });

  const order = await env.DB.prepare(
    "SELECT id, status, stripe_mode, total_cents, fulfillment FROM orders WHERE stripe_session_id = ?"
  ).bind(sessionId).first();
  if (!order) return new Response("Order not found", { status: 404 });

  const items = order.status === "paid"
    ? (await env.DB.prepare(
      "SELECT product_name, quantity, unit_price_cents, choices, notes FROM order_items WHERE order_id = ?"
    ).bind(order.id).all()).results
    : [];
  return Response.json({
    status: order.status,
    testMode: order.stripe_mode === "sandbox",
    pickup: order.fulfillment === "pickup",
    totalCents: order.status === "paid" ? order.total_cents : null,
    items
  }, { headers: { "Cache-Control": "no-store" } });
}
