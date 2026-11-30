const classAvailability = document.querySelector("#class-availability");
const signupLink = document.querySelector("#class-signup");
window.watchWorkshopAvailability((seats, registrationOpen) => {
  if (signupLink) {
    // Gray out the button until registration opens; keep it visible.
    signupLink.classList.toggle("is-disabled", !registrationOpen);
    signupLink.setAttribute("aria-disabled", String(!registrationOpen));
    if (registrationOpen) signupLink.href = signupLink.dataset.href;
    else signupLink.removeAttribute("href");
  }
  classAvailability.textContent = !registrationOpen
    ? "Registration coming soon"
    : seats === null
      ? "Availability temporarily unavailable"
      : seats > 0
        ? `${seats} ${seats === 1 ? "spot" : "spots"} available · updates automatically`
        : "No spots available right now";
});
