const title = document.querySelector("#workshop-confirmation-title");
const message = document.querySelector("#workshop-confirmation-message");
const sessionId = new URLSearchParams(location.search).get("session_id");
let attempts = 0;

async function check() {
  if (!sessionId) {
    title.textContent = "Missing registration";
    message.textContent = "Please contact us if you completed a payment.";
    return;
  }
  try {
    const response = await fetch(`/api/workshop-enrollments?session_id=${encodeURIComponent(sessionId)}`);
    if (!response.ok) throw new Error("Registration not found");
    const { status, testMode } = await response.json();
    if (status === "paid") {
      title.textContent = testMode ? "Test registration complete" : "Your spot is reserved!";
      message.textContent = testMode
        ? "This was a sandbox payment. It did not take a real workshop spot."
        : "Payment is confirmed. We look forward to sewing together on Monday, January 25!";
    } else if (status === "pending" && attempts++ < 15) {
      setTimeout(check, 2000);
    } else {
      title.textContent = status === "pending" ? "Payment still processing" : "Registration not completed";
      message.textContent = status === "pending"
        ? "Please contact us if your payment has gone through. Your spot is not confirmed yet."
        : "Your spot was not reserved. Please return to the registration form.";
    }
  } catch {
    title.textContent = "Could not check registration";
    message.textContent = "Please contact us if you completed a payment.";
  }
}
check();
