const classAvailability = document.querySelector("#class-availability");
const signupLink = document.querySelector("#class-signup");
window.watchWorkshopAvailability((seats, registrationOpen) => {
  if (signupLink) signupLink.hidden = !registrationOpen;
  classAvailability.textContent = !registrationOpen
    ? "Registration coming soon"
    : seats === null
      ? "Availability temporarily unavailable"
      : seats > 0
        ? `${seats} ${seats === 1 ? "spot" : "spots"} available · updates automatically`
        : "No spots available right now";
});
