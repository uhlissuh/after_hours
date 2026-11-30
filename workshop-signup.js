const form = document.querySelector("#workshop-form");
const availability = document.querySelector("#workshop-availability");
const error = document.querySelector("#workshop-error");
const button = form.querySelector('[type="submit"]');
let spotsAvailable = 0;
let submitting = false;
let hasShownForm = false;
if (new URLSearchParams(location.search).has("canceled")) {
  document.querySelector("#workshop-notice").textContent =
    "Payment was canceled; no spot is confirmed. A held spot may take up to 31 minutes to reopen.";
}

const refreshAvailability = watchWorkshopAvailability((seats, registrationOpen) => {
    if (seats !== null && !registrationOpen) {
      spotsAvailable = 0;
      availability.textContent = "Registration is coming soon. Please check back!";
      form.hidden = true;
      return;
    }
    spotsAvailable = seats ?? 0;
    if (seats === null) {
      availability.textContent = "Could not check available spots. Please try again later.";
      button.disabled = true;
      return;
    }
    availability.textContent = spotsAvailable > 0
      ? `${spotsAvailable} ${spotsAvailable === 1 ? "spot" : "spots"} available now · updates automatically`
      : "No spots available right now. Spots held in checkout may reopen.";
    if (spotsAvailable > 0) hasShownForm = true;
    form.hidden = !hasShownForm;
    button.disabled = submitting || spotsAvailable === 0;
});

form.addEventListener("submit", async event => {
  event.preventDefault();
  if (submitting || !spotsAvailable) return;
  submitting = true;
  button.disabled = true;
  error.textContent = "";
  const data = Object.fromEntries(new FormData(form));
  data.childAge = Number(data.childAge);
  data.fabricAcknowledged = data.fabricAcknowledged === "on";
  data.childPronouns ||= "";
  data.additionalNotes ||= "";
  try {
    const response = await fetch("/api/workshop-checkout", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(data)
    });
    if (!response.ok) throw new Error(await response.text());
    window.location.assign((await response.json()).url);
  } catch (failure) {
    error.textContent = failure.message || "Could not start payment. Please try again.";
    submitting = false;
    await refreshAvailability();
  }
});
