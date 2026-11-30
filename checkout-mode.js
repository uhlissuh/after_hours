fetch("/api/checkout-mode")
  .then(response => response.json())
  .then(({ testMode, liveEnabled, canCheckout }) => {
    const banner = document.querySelector("#checkout-mode-banner");
    const button = document.querySelector("#checkout-btn");
    button.disabled = !canCheckout || (!testMode && !liveEnabled);
    if (canCheckout && testMode) {
      banner.hidden = false;
      banner.textContent = "STRIPE SANDBOX — test payments only. No real charge will be made.";
      button.innerHTML = 'test checkout <span>↗</span>';
    } else if (canCheckout && liveEnabled) {
      banner.hidden = false;
      banner.textContent = "ADMIN LIVE CHECKOUT — this will make a real charge and reduce inventory.";
      button.innerHTML = 'live admin checkout <span>↗</span>';
    } else {
      banner.hidden = true;
      button.innerHTML = 'admin checkout only <span>↗</span>';
    }
  })
  .catch(() => {});
