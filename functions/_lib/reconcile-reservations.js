import { closePendingOrder, recordPaidOrder } from "./reservations.js";

async function stripeSession(key, id) {
  const response = await fetch(`https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(id)}`, {
    headers: { authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(5000)
  });
  return response.ok ? response.json() : null;
}

// Pages has no scheduled handler. Browsing the catalog or starting checkout
// checks a bounded set of overdue orders, without treating elapsed time as
// proof that a customer did not pay.
export async function reconcileReservations(db, stripeKey, productIds = []) {
  if (!stripeKey?.startsWith("sk_live_")) return;
  const ids = [...new Set(productIds.slice(0, 100).map(String))];
  const filter = ids.length
    ? `AND EXISTS (SELECT 1 FROM order_items WHERE order_id = orders.id
         AND product_id IN (${ids.map(() => "?").join(",")}))`
    : "";
  const orders = await db.prepare(
    `SELECT id, stripe_session_id FROM orders
     WHERE stripe_mode = 'live' AND status = 'pending' AND stock_reserved = 1
       AND reservation_expires_at <= ? ${filter}
     ORDER BY reservation_expires_at LIMIT 10`
  ).bind(Date.now(), ...ids).all();

  for (const order of orders.results) {
    // Without a recorded Stripe ID, an interrupted session creation cannot
    // safely be distinguished from a payment in progress. Leave it for review.
    if (!order.stripe_session_id) continue;
    try {
      let session = await stripeSession(stripeKey, order.stripe_session_id);
      if (session?.id !== order.stripe_session_id || session.livemode !== true ||
          session.metadata?.order_id !== order.id) continue;
      if (session.status === "open") {
        const response = await fetch(
          `https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(session.id)}/expire`,
          { method: "POST", headers: { authorization: `Bearer ${stripeKey}` }, signal: AbortSignal.timeout(5000) }
        );
        // A payment may complete between the GET and the expiration request.
        session = response.ok ? await response.json() : await stripeSession(stripeKey, order.stripe_session_id);
      }
      if (session?.id !== order.stripe_session_id || session.livemode !== true ||
          session.metadata?.order_id !== order.id) continue;
      if (session.status === "expired") {
        await closePendingOrder(db, order.id, "live", "expired");
      } else if (session.status === "complete" && session.payment_status === "paid") {
        await recordPaidOrder(db, order.id, "live", session);
      }
      // Complete but processing/unpaid is not safe to release.
    } catch (error) {
      console.error("Could not reconcile overdue Stripe checkout", order.id, error);
    }
  }
}
