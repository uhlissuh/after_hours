import { getSession, isAdminEmail } from "../_lib/auth.js";
import { LIVE_CHECKOUT_ENABLED } from "../_lib/stripe-mode.js";

export async function onRequestGet({ request, env }) {
  const session = await getSession(request, env);
  const isAdmin = Boolean(session && isAdminEmail(session.email));
  return Response.json({
    testMode: isAdmin && Boolean(session.checkout_test),
    liveEnabled: LIVE_CHECKOUT_ENABLED,
    canCheckout: LIVE_CHECKOUT_ENABLED || isAdmin,
    isAdmin
  });
}

export async function onRequestPost({ request, env }) {
  const session = await getSession(request, env);
  if (!session || !isAdminEmail(session.email)) return new Response("Unauthorized", { status: 401 });
  if (request.headers.get("origin") !== new URL(request.url).origin) {
    return new Response("Forbidden", { status: 403 });
  }
  const payload = await request.json().catch(() => null);
  if (typeof payload?.testMode !== "boolean") return new Response("Invalid mode", { status: 400 });
  await env.DB.prepare("UPDATE sessions SET checkout_test = ? WHERE token = ?")
    .bind(payload.testMode ? 1 : 0, session.token).run();
  return Response.json({ testMode: payload.testMode, liveEnabled: LIVE_CHECKOUT_ENABLED,
    canCheckout: true, isAdmin: true });
}
