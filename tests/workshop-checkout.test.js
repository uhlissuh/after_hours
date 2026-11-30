import test from "node:test";
import assert from "node:assert/strict";
import { onRequestPost } from "../functions/api/workshop-checkout.js";
import { REGISTRATION_OPEN } from "../functions/_lib/workshop.js";

const origin = "https://after-hours-crafts.pages.dev";
const registration = {
  parentName: "Parent", parentEmail: "parent@example.com", parentPhone: "503-555-0101",
  childName: "Child", childAge: 10, childPronouns: "they/them",
  sewingExperience: "A little hand sewing", additionalNotes: "Needs extra time",
  fabricAcknowledged: true
};

// While registration is closed, only admins can start checkout; these tests
// sign in as an admin in live mode so they cover the same code path.
function db({ full = false, admin = "live" } = {}) {
  const writes = [];
  return {
    writes,
    prepare(sql) {
      return {
        bind(...values) {
          return {
            async first() {
              return sql.includes("FROM sessions") && admin
                ? { token: "admin", email: "alissasobo@gmail.com", checkout_test: admin === "sandbox" ? 1 : 0 } : null;
            },
            async all() { return { results: [] }; },
            async run() {
              if (full && sql.includes("INSERT INTO workshop_enrollments")) throw new Error("Workshop full");
              writes.push({ sql, values });
              return { meta: { changes: 1 } };
            }
          };
        }
      };
    }
  };
}

function request(payload = registration, headers = { origin, cookie: "ah_session=admin" }) {
  return new Request(`${origin}/api/workshop-checkout`, {
    method: "POST", headers, body: JSON.stringify(payload)
  });
}

test("invalid registration and missing fabric acknowledgement never start payment", async () => {
  const database = db();
  for (const payload of [
    { ...registration, fabricAcknowledged: false },
    { ...registration, childAge: 13 },
    { ...registration, parentEmail: "" }
  ]) {
    assert.equal((await onRequestPost({ request: request(payload), env: { DB: database } })).status, 400);
  }
  assert.equal(database.writes.length, 0);
});

test("optional notes and pronouns can be left blank", async () => {
  const database = db();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json({
    id: "cs_live_123", url: "https://checkout.stripe.com/live", livemode: true
  });
  try {
    const { childPronouns, additionalNotes, ...required } = registration;
    const response = await onRequestPost({
      request: request(required), env: { DB: database, STRIPE_LIVE_SECRET_KEY: "rk_live_example" }
    });
    assert.equal(response.status, 200);
    assert.equal(database.writes[0].values.filter(value => value === "").length, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("full workshop prevents starting Stripe checkout", async () => {
  const database = db({ full: true });
  const response = await onRequestPost({
    request: request(), env: { DB: database, STRIPE_LIVE_SECRET_KEY: "rk_live_example" }
  });
  assert.equal(response.status, 409);
  assert.equal(database.writes.length, 0);
});

test("live signup collects parent and child details in D1, not Stripe metadata", async () => {
  const database = db();
  const originalFetch = globalThis.fetch;
  let sent;
  globalThis.fetch = async (_url, options) => {
    sent = options;
    return Response.json({ id: "cs_live_123", url: "https://checkout.stripe.com/live", livemode: true });
  };
  try {
    const response = await onRequestPost({
      request: request(), env: { DB: database, STRIPE_LIVE_SECRET_KEY: "rk_live_example" }
    });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).url, "https://checkout.stripe.com/live");
    assert.ok(database.writes[0].values.includes(registration.childName));
    assert.ok(database.writes[0].values.includes(registration.sewingExperience));
    assert.ok(database.writes[0].values.includes(registration.additionalNotes));
    const form = new URLSearchParams(sent.body);
    assert.equal(form.get("line_items[0][price_data][unit_amount]"), "10000");
    assert.equal(form.get("customer_email"), registration.parentEmail);
    assert.ok(form.get("metadata[workshop_enrollment_id]"));
    assert.doesNotMatch(sent.body.toString(), /childName|sewingExperience|they\/them|Needs extra time/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("only approved admins can use sandbox for workshop payment", async () => {
  const database = db({ admin: "sandbox" });
  const originalFetch = globalThis.fetch;
  let sent;
  globalThis.fetch = async (_url, options) => {
    sent = options;
    return Response.json({ id: "cs_test_123", url: "https://checkout.stripe.com/test", livemode: false });
  };
  try {
    const response = await onRequestPost({
      request: request(registration, { origin, cookie: "ah_session=admin" }),
      env: { DB: database, STRIPE_SANDBOX_SECRET_KEY: "sk_test_example" }
    });
    assert.equal(response.status, 200);
    assert.equal(sent.headers.authorization, "Bearer sk_test_example");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("registration coming soon blocks public signups", { skip: REGISTRATION_OPEN }, async () => {
  const database = db({ admin: false });
  const response = await onRequestPost({
    request: request(registration, { origin }),
    env: { DB: database, STRIPE_LIVE_SECRET_KEY: "rk_live_example" }
  });
  assert.equal(response.status, 403);
  assert.equal(database.writes.length, 0);
});
