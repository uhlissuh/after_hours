// The D1 trigger releases live stock on a pending -> failed/expired transition.
// A conditional status change makes retries (and races with paid webhooks) no-ops.
export async function closePendingOrder(db, orderId, stripeMode, status) {
  if (status !== "failed" && status !== "expired") throw new Error("Invalid reservation status");
  await db.prepare(
    `UPDATE orders SET status = ?, stock_reserved = 0
     WHERE id = ? AND stripe_mode = ? AND status = 'pending'`
  ).bind(status, orderId, stripeMode).run();
}

// Used both by signed webhooks and by a Stripe-confirmed overdue reservation.
// Only the pending order may transition, so concurrent confirmations are safe.
export async function recordPaidOrder(db, orderId, stripeMode, session) {
  const shipping = session.collected_information?.shipping_details || session.shipping_details;
  const pickup = session.metadata?.fulfillment === "pickup";
  const address = pickup ? {} : shipping?.address || session.customer_details?.address || {};
  await db.prepare(
    `UPDATE orders SET
      status = 'paid',
      stripe_session_id = ?,
      stripe_payment_intent_id = ?,
      customer_name = ?,
      customer_email = ?,
      customer_phone = ?,
      address_line1 = ?,
      address_line2 = ?,
      address_city = ?,
      address_state = ?,
      address_postal_code = ?,
      address_country = ?,
      total_cents = ?,
      paid_at = ?,
      stock_reserved = 0
    WHERE id = ? AND stripe_mode = ? AND status = 'pending'
      AND (stripe_session_id IS NULL OR stripe_session_id = ?)`
  ).bind(
    session.id,
    session.payment_intent || null,
    shipping?.name || session.customer_details?.name || "",
    session.customer_details?.email || session.customer_email || "",
    session.customer_details?.phone || "",
    address.line1 || "",
    address.line2 || "",
    address.city || "",
    address.state || "",
    address.postal_code || "",
    pickup ? "" : address.country || "US",
    session.amount_total,
    Date.now(),
    orderId,
    stripeMode,
    session.id
  ).run();
}
