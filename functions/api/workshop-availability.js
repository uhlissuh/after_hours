import { REGISTRATION_OPEN, WORKSHOP_ID, reconcileWorkshop } from "../_lib/workshop.js";

export async function onRequestGet({ env }) {
  await reconcileWorkshop(env.DB, env.STRIPE_LIVE_SECRET_KEY);
  const workshop = await env.DB.prepare("SELECT seats_available FROM workshops WHERE id = ?")
    .bind(WORKSHOP_ID).first();
  if (!workshop) return new Response("Workshop not found", { status: 404 });
  return Response.json({ seatsAvailable: workshop.seats_available, registrationOpen: REGISTRATION_OPEN }, {
    headers: { "Cache-Control": "no-store" }
  });
}
