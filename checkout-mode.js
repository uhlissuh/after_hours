fetch("/api/checkout-mode")
  .then(response => response.json())
  .then(({ testMode, liveEnabled }) => {
    document.querySelector("#checkout-mode-banner").hidden = !testMode;
    document.querySelector("#checkout-mode-banner").textContent = testMode
      ? "STRIPE SANDBOX — test payments only. No real charge will be made."
      : "";
    const button = document.querySelector("#checkout-btn");
    if (testMode) button.innerHTML = 'test checkout <span>↗</span>';
    else if (!liveEnabled) button.innerHTML = 'checkout unavailable <span>↗</span>';
  })
  .catch(() => {});
