export const WORKSHOP_ID = "pajama-pants-2027-01-25";
export const WORKSHOP_PRICE_CENTS = 10000;
// Flip to true to open public registration. While false, the class shows
// "registration coming soon" and only signed-in admins can start a checkout.
export const REGISTRATION_OPEN = false;

export async function closeEnrollment(db, id, mode, sessionId, status) {
  if (!["failed", "expired"].includes(status)) throw new Error("Invalid enrollment status");
  await db.prepare(
    `UPDATE workshop_enrollments SET status = ?
     WHERE id = ? AND stripe_mode = ? AND stripe_session_id = ?
       AND status = 'pending'`
  ).bind(status, id, mode, sessionId).run();
}

export async function payEnrollment(db, id, mode, session) {
  if (session.payment_status !== "paid") return;
  if (session.amount_total !== WORKSHOP_PRICE_CENTS || session.currency !== "usd") {
    throw new Error("Workshop payment amount mismatch");
  }
  await db.prepare(
    `UPDATE workshop_enrollments SET status = 'paid', paid_at = ?
     WHERE id = ? AND stripe_mode = ? AND stripe_session_id = ?
       AND status = 'pending'`
  ).bind(Date.now(), id, mode, session.id).run();
}

export async function reconcileWorkshop(db, key) {
  if (!key) return;
  const pending = await db.prepare(
    `SELECT id, stripe_session_id FROM workshop_enrollments
     WHERE workshop_id = ? AND stripe_mode = 'live' AND status = 'pending'
       AND expires_at <= ? ORDER BY expires_at LIMIT 4`
  ).bind(WORKSHOP_ID, Date.now()).all();
  for (const enrollment of pending.results) {
    // A missing ID may mean Stripe created a session before the response was
    // recorded. Do not release until a person can verify it did not get paid.
    if (!enrollment.stripe_session_id) continue;
    const url = `https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(enrollment.stripe_session_id)}`;
    try {
      const getSession = async () => {
        const response = await fetch(url, {
          headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(5000)
        });
        return response.ok ? response.json() : null;
      };
      let session = await getSession();
      const matches = value => value?.id === enrollment.stripe_session_id &&
        value.livemode === true && value.metadata?.workshop_enrollment_id === enrollment.id;
      if (!matches(session)) continue;
      if (session.status === "open") {
        const response = await fetch(`${url}/expire`, {
          method: "POST", headers: { authorization: `Bearer ${key}` },
          signal: AbortSignal.timeout(5000)
        });
        session = response.ok ? await response.json() : await getSession();
      }
      if (!matches(session)) continue;
      if (session.status === "expired") await closeEnrollment(db, enrollment.id, "live", session.id, "expired");
      else if (session.status === "complete" && session.payment_status === "paid") {
        await payEnrollment(db, enrollment.id, "live", session);
      }
    } catch (error) {
      console.error("Could not reconcile workshop enrollment", enrollment.id, error);
    }
  }
}
