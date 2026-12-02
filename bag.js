// Shared shopping-bag rendering for the shop and product pages.
// Bag items: {id, name, price, photos, qty, choice}. The same product with a
// different required choice (e.g. keychain loop vs ornament hanger) is its own line.
(() => {
  const $ = selector => document.querySelector(selector);
  const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  let quoteVersion = 0;

  function fulfillment() {
    try {
      return localStorage.getItem("ah-fulfillment") === "pickup" ? "pickup" : "shipping";
    } catch {
      return "shipping";
    }
  }

  function setFulfillment(value) {
    try { localStorage.setItem("ah-fulfillment", value === "pickup" ? "pickup" : "shipping"); } catch {}
  }

  function payload(bag) {
    return {
      items: bag.map(item => ({ id: item.id, quantity: item.qty, choice: item.choice || "", note: item.note || "" })),
      fulfillment: fulfillment()
    };
  }

  function render(bag) {
    const count = bag.reduce((sum, item) => sum + item.qty, 0);
    const countEl = $("#bag-count");
    if (countEl) countEl.textContent = count;
    const items = $("#bag-items");
    if (!items) return;
    items.innerHTML = bag.length ? bag.map((item, index) => {
      const photo = Array.isArray(item.photos) ? item.photos[0] : null;
      return `<div class="bag-item">${photo ? `<img class="bag-item-image" src="${escapeHtml(photo)}" alt="" />` : `<span class="bag-item-image bag-item-placeholder"></span>`}<div class="bag-item-copy">${escapeHtml(item.name)}${item.choice ? `<small class="bag-item-choice">${escapeHtml(item.choice)}</small>` : ""}${item.note ? `<small class="bag-item-note">Note: ${escapeHtml(item.note)}</small>` : ""}<small>$${item.price} × ${item.qty}</small></div><button class="remove-item" data-remove-index="${index}">Remove</button></div>`;
    }).join("") : `<p class="fine-print">Your cart is empty.</p>`;

    const method = fulfillment();
    document.querySelectorAll('input[name="fulfillment"]').forEach(input => { input.checked = input.value === method; });
    const label = $("#bag-shipping-label");
    if (label) label.textContent = method === "pickup" ? "Local pickup" : "US shipping";
    const note = $("#bag-fine-print");
    if (note) note.textContent = method === "pickup"
      ? "Free pickup in NE Portland, OR. We'll email you after checkout to arrange a time."
      : "Shipping is added once per order and confirmed in Stripe Checkout.";

    const version = ++quoteVersion;
    $("#bag-total").textContent = bag.length ? "Calculating…" : "$0";
    $("#bag-shipping").textContent = bag.length ? "Calculating…" : "—";
    if (!bag.length) return;
    fetch("/api/shipping-quote", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload(bag)) })
      .then(async response => { if (!response.ok) throw new Error(await response.text()); return response.json(); })
      .then(quote => {
        if (version !== quoteVersion) return;
        $("#bag-shipping").textContent = quote.shippingCents ? "$" + (quote.shippingCents / 100).toFixed(2) : "Free";
        $("#bag-total").textContent = "$" + (quote.totalCents / 100).toFixed(2);
      })
      .catch(() => {
        if (version !== quoteVersion) return;
        $("#bag-shipping").textContent = "Calculated at checkout";
        $("#bag-total").textContent = "—";
      });
  }

  window.Bag = { fulfillment, setFulfillment, payload, render };
})();
