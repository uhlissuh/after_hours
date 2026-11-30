import test from "node:test";
import assert from "node:assert/strict";
import { onRequestGet as getMode, onRequestPost as setMode } from "../functions/api/checkout-mode.js";
import { onRequestPost as checkout } from "../functions/api/checkout.js";
import { onRequestGet as getOrderConfirmation } from "../functions/api/order-confirmation.js";
import { handleStripeWebhook } from "../functions/_lib/stripe-webhook.js";

function database({ checkoutTest = 0, email = "alissasobo@gmail.com" } = {}) {
  const statements = [];
  return {
    statements,
    prepare(sql) {
      return {
        bind(...values) {
          const statement = {
            sql, values,
            async first() {
              if (sql.includes("FROM sessions")) return { token: "owner", email, checkout_test: checkoutTest };
              if (sql.includes("FROM products")) return { id: "bag", name: "Bag", price: 29, stock: 2, item_weight_oz: 1.6 };
              if (sql.includes("FROM workshop_enrollments")) return { status: "pending", stripe_session_id: "cs_test_123" };
              if (sql.includes("FROM orders")) return { status: "pending", stripe_session_id: "cs_test_123" };
            },
            async all() { return { results: [{ product_id: "bag", quantity: 1 }] }; },
            async run() {
              statements.push(statement);
              if (sql.includes("UPDATE sessions")) checkoutTest = values[0];
              return { meta: { changes: 1 } };
            }
          };
          return statement;
        }
      };
    },
    async batch(batch) {
      statements.push(...batch);
      return batch.map(() => ({ meta: { changes: 1 } }));
    }
  };
}

const origin = "https://after-hours-crafts.pages.dev";
const ownerHeaders = { cookie: "ah_session=owner", origin };
const item = JSON.stringify({ items: [{ id: "bag", quantity: 1 }] });

test("public visitors can checkout live but cannot enable sandbox", async () => {
  const env = { DB: database(), STRIPE_LIVE_SECRET_KEY: "rk_live_example" };
  const mode = await getMode({ request: new Request(`${origin}/api/checkout-mode`), env });
  assert.deepEqual(await mode.json(), { testMode: false, liveEnabled: true, canCheckout: true, isAdmin: false });
  const toggle = await setMode({ request: new Request(`${origin}/api/checkout-mode`, {
    method: "POST", headers: { origin }, body: '{"testMode":true}'
  }), env });
  assert.equal(toggle.status, 401);
  const originalFetch = globalThis.fetch;
  let sent;
  globalThis.fetch = async (_url, options) => {
    sent = options;
    return Response.json({ id: "cs_live_visitor", url: "https://checkout.stripe.com/live", livemode: true });
  };
  try {
    const payment = await checkout({ request: new Request(`${origin}/api/checkout`, {
      method: "POST", headers: { origin }, body: item
    }), env });
    assert.equal(payment.status, 200);
    assert.equal((await payment.json()).url, "https://checkout.stripe.com/live");
    assert.equal(sent.headers.authorization, "Bearer rk_live_example");
    assert.ok(env.DB.statements.some(statement => statement.sql.includes("INSERT INTO orders") &&
      statement.values.includes("live") && statement.values.includes(1)));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("an unapproved session cannot turn public checkout into sandbox checkout", async () => {
  for (const checkoutTest of [0, 1]) {
    const env = { DB: database({ checkoutTest, email: "not-admin@example.com" }),
      STRIPE_LIVE_SECRET_KEY: "rk_live_example", STRIPE_SANDBOX_SECRET_KEY: "sk_test_example" };
    const mode = await getMode({ request: new Request(`${origin}/api/checkout-mode`, { headers: ownerHeaders }), env });
    assert.deepEqual(await mode.json(), { testMode: false, liveEnabled: true, canCheckout: true, isAdmin: false });
    const toggle = await setMode({ request: new Request(`${origin}/api/checkout-mode`, {
      method: "POST", headers: ownerHeaders, body: '{"testMode":true}'
    }), env });
    assert.equal(toggle.status, 401);
    const originalFetch = globalThis.fetch;
    let sent;
    globalThis.fetch = async (_url, options) => {
      sent = options;
      return Response.json({ id: "cs_live_visitor", url: "https://checkout.stripe.com/live", livemode: true });
    };
    try {
      const response = await checkout({ request: new Request(`${origin}/api/checkout`, {
        method: "POST", headers: ownerHeaders, body: item
      }), env });
      assert.equal(response.status, 200);
      assert.equal(sent.headers.authorization, "Bearer rk_live_example");
    } finally {
      globalThis.fetch = originalFetch;
    }
  }
});

test("admin-only sandbox toggle applies to the owner's session", async () => {
  const env = { DB: database() };
  const request = new Request(`${origin}/api/checkout-mode`, {
    method: "POST", headers: ownerHeaders, body: '{"testMode":true}'
  });
  assert.deepEqual(await (await setMode({ request, env })).json(), {
    testMode: true, liveEnabled: true, canCheckout: true, isAdmin: true
  });
  assert.equal((await (await getMode({ request: new Request(`${origin}/api/checkout-mode`, {
    headers: { cookie: "ah_session=owner" }
  }), env })).json()).testMode, true);
});

test("sandbox checkout uses only sandbox credentials and charges shipping once", async () => {
  const env = { DB: database({ checkoutTest: 1 }), STRIPE_SANDBOX_SECRET_KEY: "sk_test_example",
    STRIPE_LIVE_SECRET_KEY: "sk_live_example" };
  const originalFetch = globalThis.fetch;
  let sent;
  globalThis.fetch = async (_url, options) => {
    sent = options;
    return Response.json({ id: "cs_test_123", url: "https://checkout.stripe.com/test", livemode: false });
  };
  try {
    const response = await checkout({ request: new Request(`${origin}/api/checkout`, {
      method: "POST", headers: ownerHeaders, body: item
    }), env });
    assert.equal(response.status, 200);
    assert.equal(sent.headers.authorization, "Bearer sk_test_example");
    assert.equal(new URLSearchParams(sent.body).get("shipping_options[0][shipping_rate_data][fixed_amount][amount]"), "900");
    assert.equal(new URLSearchParams(sent.body).get("success_url"),
      `${origin}/order-confirmation.html?session_id={CHECKOUT_SESSION_ID}`);
    const expiresAt = Number(new URLSearchParams(sent.body).get("expires_at"));
    assert.ok(expiresAt > Date.now() / 1000 + 30 * 60);
    assert.ok(env.DB.statements.some(statement => statement.sql.includes("INSERT INTO orders") &&
      statement.values.includes("sandbox")));
    assert.ok(env.DB.statements.some(statement => statement.sql.includes("INSERT INTO orders") &&
      statement.values.includes(0)));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("approved admin without sandbox mode can start live checkout", async () => {
  const env = { DB: database(), STRIPE_LIVE_SECRET_KEY: "rk_live_example" };
  const originalFetch = globalThis.fetch;
  let sent;
  globalThis.fetch = async (_url, options) => {
    sent = options;
    return Response.json({ id: "cs_live_123", url: "https://checkout.stripe.com/live", livemode: true });
  };
  try {
    const response = await checkout({ request: new Request(`${origin}/api/checkout`, {
      method: "POST", headers: ownerHeaders, body: item
    }), env });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).url, "https://checkout.stripe.com/live");
    assert.equal(sent.headers.authorization, "Bearer rk_live_example");
    assert.ok(env.DB.statements.some(statement => statement.sql.includes("INSERT INTO orders") &&
      statement.values.includes("live") && statement.values.includes(1)));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("checkout rejects cross-origin requests even from an admin", async () => {
  const env = { DB: database(), STRIPE_LIVE_SECRET_KEY: "rk_live_example" };
  const response = await checkout({ request: new Request(`${origin}/api/checkout`, {
    method: "POST", headers: { ...ownerHeaders, origin: "https://other.example" }, body: item
  }), env });
  assert.equal(response.status, 403);
  assert.equal(env.DB.statements.length, 0);
});

test("Stripe session creation failure closes the pending sandbox order", async () => {
  const env = { DB: database({ checkoutTest: 1 }), STRIPE_SANDBOX_SECRET_KEY: "sk_test_example" };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ error: { message: "Stripe unavailable" } }, { status: 503 });
  try {
    const response = await checkout({ request: new Request(`${origin}/api/checkout`, {
      method: "POST", headers: ownerHeaders, body: item
    }), env });
    assert.equal(response.status, 502);
    assert.ok(env.DB.statements.some(statement => statement.sql.includes("UPDATE orders SET status") &&
      statement.values[0] === "failed"));
    assert.ok(!env.DB.statements.some(statement => statement.sql.includes("DELETE FROM orders")));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("sandbox checkout never returns a live payment URL even with a misconfigured key", async () => {
  const env = { DB: database({ checkoutTest: 1 }), STRIPE_SANDBOX_SECRET_KEY: "rk_live_example" };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json({
    id: "cs_live_123", url: "https://checkout.stripe.com/live", livemode: true
  });
  try {
    const response = await checkout({ request: new Request(`${origin}/api/checkout`, {
      method: "POST", headers: ownerHeaders, body: item
    }), env });
    assert.equal(response.status, 503);
    assert.doesNotMatch(await response.text(), /checkout\.stripe\.com/);
    assert.ok(env.DB.statements.some(statement => statement.sql.includes("UPDATE orders SET status") &&
      statement.values[0] === "failed"));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("order confirmation waits for the webhook before confirming payment", async () => {
  const request = new Request(`${origin}/api/order-confirmation?session_id=cs_test_123`);
  let status = "pending";
  const db = {
    prepare(sql) {
      return {
        bind() {
          return {
            async first() {
              return { id: "order-1", status, stripe_mode: "sandbox", total_cents: 3800 };
            },
            async all() {
              assert.match(sql, /FROM order_items/);
              return { results: [{ product_name: "Bag", quantity: 1, unit_price_cents: 2900 }] };
            }
          };
        }
      };
    }
  };
  const pending = await getOrderConfirmation({ request, env: { DB: db } });
  assert.equal((await pending.json()).status, "pending");
  assert.equal(pending.headers.get("Cache-Control"), "no-store");
  status = "paid";
  const paid = await getOrderConfirmation({ request, env: { DB: db } });
  assert.deepEqual(await paid.json(), {
    status: "paid",
    testMode: true,
    pickup: false,
    totalCents: 3800,
    items: [{ product_name: "Bag", quantity: 1, unit_price_cents: 2900 }]
  });
});

async function signedSandboxEvent(type, paymentStatus = "unpaid", metadata = { order_id: "order-1" }) {
  const secret = "whsec_example";
  const env = { DB: database(), STRIPE_SANDBOX_WEBHOOK_SECRET: secret };
  const body = JSON.stringify({ livemode: false, type,
    data: { object: { id: "cs_test_123", metadata,
      payment_status: paymentStatus, amount_total: metadata.workshop_enrollment_id ? 10000 : 3800,
      currency: "usd", customer_details: { email: "buyer@example.com" } } } });
  const timestamp = Math.floor(Date.now() / 1000);
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = Buffer.from(await crypto.subtle.sign("HMAC", key,
    new TextEncoder().encode(`${timestamp}.${body}`))).toString("hex");
  const response = await handleStripeWebhook({ request: new Request(`${origin}/api/stripe/sandbox-webhook`, {
    method: "POST", headers: { "stripe-signature": `t=${timestamp},v1=${signature}` }, body
  }), env }, "sandbox");
  return { response, statements: env.DB.statements };
}

test("sandbox webhook records paid events without reducing live inventory", async () => {
  for (const type of ["checkout.session.completed", "checkout.session.async_payment_succeeded"]) {
    const { response, statements } = await signedSandboxEvent(type, "paid");
    assert.equal(response.status, 200);
    assert.ok(statements.some(statement => statement.sql.includes("UPDATE orders")));
    assert.ok(!statements.some(statement => statement.sql.includes("UPDATE products")));
  }
  const { statements } = await signedSandboxEvent("checkout.session.completed");
  assert.ok(!statements.some(statement => statement.sql.includes("UPDATE orders")));
});

test("failed and expired sessions close pending orders without changing inventory", async () => {
  for (const [type, status] of [
    ["checkout.session.async_payment_failed", "failed"],
    ["checkout.session.expired", "expired"]
  ]) {
    const { response, statements } = await signedSandboxEvent(type);
    assert.equal(response.status, 200);
    assert.ok(statements.some(statement => statement.sql.includes("UPDATE orders SET status") &&
      statement.values[0] === status));
    assert.ok(!statements.some(statement => statement.sql.includes("UPDATE products")));
  }
});

test("signed workshop webhooks mark a registration paid or release an expired spot", async () => {
  const metadata = { workshop_enrollment_id: "registration-1" };
  const paid = await signedSandboxEvent("checkout.session.completed", "paid", metadata);
  assert.equal(paid.response.status, 200);
  assert.ok(paid.statements.some(statement => statement.sql.includes("UPDATE workshop_enrollments SET status = 'paid'")));
  assert.ok(!paid.statements.some(statement => statement.sql.includes("UPDATE orders")));
  const expired = await signedSandboxEvent("checkout.session.expired", "unpaid", metadata);
  assert.equal(expired.response.status, 200);
  assert.ok(expired.statements.some(statement => statement.sql.includes("UPDATE workshop_enrollments SET status = ?")
    && statement.values[0] === "expired"));
});

test("local pickup checkout skips the address and shipping charge", async () => {
  const env = { DB: database({ checkoutTest: 1 }), STRIPE_SANDBOX_SECRET_KEY: "sk_test_example" };
  const originalFetch = globalThis.fetch;
  let sent;
  globalThis.fetch = async (_url, options) => {
    sent = new URLSearchParams(options.body);
    return Response.json({ id: "cs_test_123", url: "https://checkout.stripe.com/test", livemode: false });
  };
  try {
    const response = await checkout({ request: new Request(`${origin}/api/checkout`, {
      method: "POST", headers: ownerHeaders,
      body: JSON.stringify({ items: [{ id: "bag", quantity: 1 }], fulfillment: "pickup" })
    }), env });
    assert.equal(response.status, 200);
    assert.equal(sent.get("shipping_address_collection[allowed_countries][0]"), null);
    assert.equal(sent.get("shipping_options[0][shipping_rate_data][fixed_amount][amount]"), null);
    assert.equal(sent.get("metadata[fulfillment]"), "pickup");
    assert.equal(sent.get("phone_number_collection[enabled]"), "true");
    assert.ok(env.DB.statements.some(statement => statement.sql.includes("INSERT INTO orders") &&
      statement.values.includes("pickup")));
  } finally {
    globalThis.fetch = originalFetch;
  }
});
