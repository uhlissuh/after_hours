import { closePendingOrder, recordPaidOrder } from "./reservations.js";
import { closeEnrollment, payEnrollment } from "./workshop.js";

function hex(buffer) {
  return [...new Uint8Array(buffer)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

function equalSignatures(left, right) {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index++) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return difference === 0;
}

async function verifyStripeSignature(body, signatureHeader, secret) {
  const parts = signatureHeader.split(",").map(part => part.split("="));
  const timestamp = parts.find(([key]) => key === "t")?.[1];
  const signatures = parts.filter(([key]) => key === "v1").map(([, value]) => value);
  if (!timestamp || signatures.length === 0) return false;
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const expected = hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${timestamp}.${body}`)));
  return signatures.some(signature => equalSignatures(signature, expected));
}

export async function handleStripeWebhook({ request, env }, stripeMode) {
  const webhookSecret = stripeMode === "sandbox" ? env.STRIPE_SANDBOX_WEBHOOK_SECRET : env.STRIPE_LIVE_WEBHOOK_SECRET;
  if (!webhookSecret) return new Response("Webhook secret is not configured", { status: 503 });
  const body = await request.text();
  const signature = request.headers.get("stripe-signature") || "";
  if (!await verifyStripeSignature(body, signature, webhookSecret)) {
    return new Response("Invalid Stripe signature", { status: 400 });
  }

  const event = JSON.parse(body);
  if (event.livemode !== (stripeMode === "live")) return new Response("Wrong Stripe environment", { status: 400 });
  const successful = event.type === "checkout.session.completed" ||
    event.type === "checkout.session.async_payment_succeeded";
  const unsuccessful = event.type === "checkout.session.async_payment_failed" ||
    event.type === "checkout.session.expired";
  if (!successful && !unsuccessful) return Response.json({ received: true });

  const session = event.data.object;
  const enrollmentId = session.metadata?.workshop_enrollment_id;
  if (enrollmentId) {
    const enrollment = await env.DB.prepare(
      "SELECT status, stripe_session_id FROM workshop_enrollments WHERE id = ? AND stripe_mode = ?"
    ).bind(enrollmentId, stripeMode).first();
    if (!enrollment || enrollment.status !== "pending") return Response.json({ received: true });
    if (enrollment.stripe_session_id && enrollment.stripe_session_id !== session.id) {
      return new Response("Checkout session mismatch", { status: 400 });
    }
    if (!enrollment.stripe_session_id) {
      // Stripe can deliver before the session ID is written. Retry the webhook.
      return new Response("Registration checkout is still being created", { status: 503 });
    }
    if (unsuccessful) {
      await closeEnrollment(env.DB, enrollmentId, stripeMode, session.id,
        event.type === "checkout.session.expired" ? "expired" : "failed");
    } else if (session.payment_status === "paid") {
      await payEnrollment(env.DB, enrollmentId, stripeMode, session);
    }
    return Response.json({ received: true });
  }
  const orderId = session.metadata?.order_id;
  if (!orderId) return Response.json({ received: true });

  const order = await env.DB.prepare("SELECT status, stripe_session_id FROM orders WHERE id = ? AND stripe_mode = ?")
    .bind(orderId, stripeMode).first();
  if (!order || order.status !== "pending") return Response.json({ received: true });
  if (order.stripe_session_id && order.stripe_session_id !== session.id) {
    return new Response("Checkout session mismatch", { status: 400 });
  }

  if (unsuccessful) {
    const status = event.type === "checkout.session.expired" ? "expired" : "failed";
    await closePendingOrder(env.DB, orderId, stripeMode, status);
    return Response.json({ received: true });
  }
  if (session.payment_status !== "paid") return Response.json({ received: true });

  await recordPaidOrder(env.DB, orderId, stripeMode, session);

  return Response.json({ received: true });
}
