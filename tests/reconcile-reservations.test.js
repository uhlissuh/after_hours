import test from "node:test";
import assert from "node:assert/strict";
import { reconcileReservations } from "../functions/_lib/reconcile-reservations.js";

const order = { id: "order-1", stripe_session_id: "cs_live_123" };
const validSession = {
  id: order.stripe_session_id, livemode: true,
  metadata: { order_id: order.id }, status: "expired"
};

async function scenario(firstSession, expiredSession, afterFailedExpiration) {
  const statements = [], requests = [];
  const db = {
    prepare(sql) {
      return {
        bind(...values) {
          statements.push({ sql, values });
          return {
            async all() { return { results: [order] }; },
            async run() { return { meta: { changes: 1 } }; }
          };
        }
      };
    }
  };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    requests.push({ url, options });
    if (options?.method === "POST" && afterFailedExpiration) {
      return Response.json({ error: { message: "Session already completed" } }, { status: 400 });
    }
    return Response.json(options?.method === "POST" ? expiredSession
      : requests.length > 1 && afterFailedExpiration ? afterFailedExpiration : firstSession);
  };
  try {
    await reconcileReservations(db, "rk_live_example", ["item-1"]);
  } finally {
    globalThis.fetch = originalFetch;
  }
  return { statements, requests };
}

test("expired Stripe session restores stock through the guarded order transition", async () => {
  const { statements, requests } = await scenario(validSession);
  assert.equal(requests.length, 1);
  assert.match(statements[0].sql, /reservation_expires_at <= \?/);
  assert.match(statements[0].sql, /product_id IN \(\?\)/);
  assert.equal(statements[0].values[1], "item-1");
  assert.ok(statements.some(statement => statement.sql.includes("UPDATE orders SET status = ?") &&
    statement.values[0] === "expired"));
});

test("open session must be expired at Stripe before stock is released", async () => {
  const { statements, requests } = await scenario({ ...validSession, status: "open" }, validSession);
  assert.equal(requests.length, 2);
  assert.match(requests[1].url, /\/expire$/);
  assert.equal(requests[1].options.method, "POST");
  assert.ok(statements.some(statement => statement.values[0] === "expired"));
});

test("a completed paid session finalizes its order rather than releasing stock", async () => {
  const { statements } = await scenario({
    ...validSession, status: "complete", payment_status: "paid",
    amount_total: 3800, customer_details: { email: "buyer@example.com" }
  });
  assert.ok(statements.some(statement => statement.sql.includes("status = 'paid'")));
  assert.ok(!statements.some(statement => statement.values[0] === "expired"));
});

test("a payment completing during expiration is finalized, not released", async () => {
  const paid = {
    ...validSession, status: "complete", payment_status: "paid",
    amount_total: 3800, customer_details: { email: "buyer@example.com" }
  };
  const { statements, requests } = await scenario({ ...validSession, status: "open" }, null, paid);
  assert.equal(requests.length, 3);
  assert.ok(statements.some(statement => statement.sql.includes("status = 'paid'")));
  assert.ok(!statements.some(statement => statement.values[0] === "expired"));
});

test("processing or mismatched sessions stay reserved", async () => {
  for (const session of [
    { ...validSession, status: "complete", payment_status: "unpaid" },
    { ...validSession, id: "cs_live_other" },
    { ...validSession, livemode: false }
  ]) {
    const { statements } = await scenario(session);
    assert.equal(statements.length, 1);
  }
});
