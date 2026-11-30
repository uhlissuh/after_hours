import { getSession, isAdminEmail } from "../_lib/auth.js";
import { REGISTRATION_OPEN, WORKSHOP_ID, WORKSHOP_PRICE_CENTS, reconcileWorkshop } from "../_lib/workshop.js";

const fields = {
  parentName: 120, parentEmail: 254, parentPhone: 40,
  childName: 120, childPronouns: 80, sewingExperience: 1000, additionalNotes: 1000
};

function registration(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload) ||
      payload.fabricAcknowledged !== true || !Number.isInteger(payload.childAge) ||
      payload.childAge < 9 || payload.childAge > 12) return null;
  const values = {};
  for (const [field, max] of Object.entries(fields)) {
    const value = payload[field] == null && ["childPronouns", "additionalNotes"].includes(field)
      ? "" : payload[field];
    if (typeof value !== "string" || value.length > max) return null;
    values[field] = value.trim();
  }
  if (!values.parentName || !values.parentEmail || !values.parentPhone ||
      !values.childName || !values.sewingExperience ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.parentEmail)) return null;
  return values;
}

export async function onRequestPost({ request, env }) {
  const origin = new URL(request.url).origin;
  if (request.headers.get("origin") !== origin) return new Response("Forbidden", { status: 403 });
  if (Date.now() >= Date.parse("2027-01-25T11:00:00-08:00")) {
    return new Response("Registration is closed", { status: 410 });
  }
  const session = await getSession(request, env);
  const isAdmin = Boolean(session && isAdminEmail(session.email));
  if (!REGISTRATION_OPEN && !isAdmin) {
    return new Response("Registration is coming soon.", { status: 403 });
  }
  const details = registration(await request.json().catch(() => null));
  if (!details) return new Response("Please complete the registration fields and fabric acknowledgement.", { status: 400 });
  const mode = isAdmin && session.checkout_test ? "sandbox" : "live";
  const key = mode === "sandbox" ? env.STRIPE_SANDBOX_SECRET_KEY : env.STRIPE_LIVE_SECRET_KEY;
  if (!key) return new Response("Registration payment is not configured.", { status: 503 });

  if (mode === "live") await reconcileWorkshop(env.DB, key);
  const id = crypto.randomUUID();
  const expiresAt = Math.floor(Date.now() / 1000) + 31 * 60;
  try {
    await env.DB.prepare(
      `INSERT INTO workshop_enrollments
       (id, workshop_id, stripe_mode, parent_name, parent_email, parent_phone,
        child_name, child_age, child_pronouns, sewing_experience, additional_notes, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(id, WORKSHOP_ID, mode, details.parentName, details.parentEmail,
      details.parentPhone, details.childName, details.childAge, details.childPronouns,
      details.sewingExperience, details.additionalNotes, Date.now(), expiresAt * 1000).run();
  } catch (error) {
    if (!String(error?.message).includes("Workshop full")) throw error;
    return new Response("This workshop is full. No payment was started.", { status: 409 });
  }

  const form = new URLSearchParams({
    mode: "payment",
    success_url: `${origin}/workshop-confirmation.html?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}/workshop-signup.html?canceled=1`,
    customer_email: details.parentEmail,
    expires_at: String(expiresAt),
    "metadata[workshop_enrollment_id]": id,
    "line_items[0][price_data][currency]": "usd",
    "line_items[0][price_data][unit_amount]": String(WORKSHOP_PRICE_CENTS),
    "line_items[0][price_data][product_data][name]": "Sew pajama pants · January 25",
    "line_items[0][quantity]": "1"
  });
  let response, checkout;
  try {
    response = await fetch("https://api.stripe.com/v1/checkout/sessions", {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/x-www-form-urlencoded" },
      body: form
    });
    checkout = await response.json();
  } catch {
    // Stripe might have created a session before the connection failed.
    // Keep the seat held rather than risk a second buyer taking a paid seat.
    return new Response("Could not confirm checkout. Please contact us before retrying.", { status: 502 });
  }
  if (!response.ok) {
    // A non-2xx Stripe response means no Checkout Session was created.
    await env.DB.prepare(
      "UPDATE workshop_enrollments SET status = 'failed' WHERE id = ? AND status = 'pending'"
    ).bind(id).run();
    return new Response("Could not start payment. Please try again.", { status: 502 });
  }
  if (!checkout.id || !checkout.url || checkout.livemode !== (mode === "live")) {
    // Never expose a payment URL from the wrong Stripe environment.
    return new Response("Could not confirm checkout. Please contact us before retrying.", { status: 502 });
  }
  await env.DB.prepare(
    "UPDATE workshop_enrollments SET stripe_session_id = ? WHERE id = ? AND status = 'pending'"
  ).bind(checkout.id, id).run();
  return Response.json({ url: checkout.url }, { headers: { "Cache-Control": "no-store" } });
}
