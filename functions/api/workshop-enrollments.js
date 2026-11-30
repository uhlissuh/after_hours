import { getSession, isAdminEmail } from "../_lib/auth.js";
import { WORKSHOP_ID } from "../_lib/workshop.js";

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  if (url.searchParams.get("admin") === "1") {
    const session = await getSession(request, env);
    if (!session || !isAdminEmail(session.email)) return new Response("Unauthorized", { status: 401 });
    const enrollments = await env.DB.prepare(
      `SELECT parent_name, parent_email, parent_phone, child_name, child_age,
        child_pronouns, sewing_experience, additional_notes, paid_at, stripe_mode
       FROM workshop_enrollments WHERE workshop_id = ? AND status = 'paid' ORDER BY paid_at DESC`
    ).bind(WORKSHOP_ID).all();
    return Response.json(enrollments.results, { headers: { "Cache-Control": "no-store" } });
  }
  const sessionId = url.searchParams.get("session_id");
  if (!sessionId || sessionId.length > 255) return new Response("Missing Checkout Session", { status: 400 });
  const enrollment = await env.DB.prepare(
    "SELECT status, stripe_mode FROM workshop_enrollments WHERE stripe_session_id = ?"
  ).bind(sessionId).first();
  if (!enrollment) return new Response("Registration not found", { status: 404 });
  return Response.json({
    status: enrollment.status, testMode: enrollment.stripe_mode === "sandbox"
  }, { headers: { "Cache-Control": "no-store" } });
}
