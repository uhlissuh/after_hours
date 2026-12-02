const sessionId = new URLSearchParams(location.search).get("session_id");
const title = document.querySelector("#confirmation-title");
const message = document.querySelector("#confirmation-message");
const money = cents => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);

async function checkOrder(attempt = 0) {
  if (!sessionId) {
    title.textContent = "Order not found";
    message.textContent = "There’s no Checkout Session in this link. Please contact us if you paid.";
    return;
  }
  try {
    const response = await fetch(`/api/order-confirmation?session_id=${encodeURIComponent(sessionId)}`, { cache: "no-store" });
    if (!response.ok) throw new Error("Order unavailable");
    const order = await response.json();
    document.querySelector("#confirmation-test-banner").hidden = !order.testMode;
    if (order.status === "paid") {
      title.textContent = order.testMode ? "Your test order is confirmed!" : "Your order is confirmed!";
      message.textContent = order.testMode
        ? "This was a sandbox purchase. No real payment was made and inventory was not reduced."
        : order.pickup
          ? "Thank you! We’ve received your payment. We’ll email you soon to arrange pickup in NE Portland."
          : "Thank you! We’ve received your payment and will get your order ready.";
      const items = document.querySelector("#confirmation-items");
      items.replaceChildren(...order.items.map(item => {
        const row = document.createElement("li");
        const name = document.createElement("span");
        name.textContent = `${item.quantity} × ${item.product_name}${item.choices ? ` (${item.choices})` : ""}${item.notes ? ` — Note: ${item.notes}` : ""}`;
        const amount = document.createElement("span");
        amount.textContent = money(item.quantity * item.unit_price_cents);
        row.append(name, amount);
        return row;
      }));
      document.querySelector("#confirmation-total").textContent = order.pickup ? `Total paid (local pickup): ${money(order.totalCents)}` : `Total paid (including shipping): ${money(order.totalCents)}`;
      document.querySelector("#confirmation-details").hidden = false;
      localStorage.removeItem("ah-bag");
      return;
    }
    if (order.status === "failed" || order.status === "expired") {
      title.textContent = "Payment not completed";
      message.textContent = "Your order wasn’t charged. Please return to the shop if you’d like to try again.";
      return;
    }
    if (attempt < 15) setTimeout(() => checkOrder(attempt + 1), 2000);
    else message.textContent = "Payment confirmation is taking longer than expected. Please check back later or contact us before trying to pay again.";
  } catch {
    title.textContent = "We can’t check your order yet";
    message.textContent = "Please refresh this page in a moment. If you paid, contact us before trying again.";
  }
}

checkOrder();
