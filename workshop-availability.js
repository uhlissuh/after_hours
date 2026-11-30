// Keep both the class listing and registration form in sync with seats held
// during checkout. The server still makes the authoritative claim at signup.
window.watchWorkshopAvailability = onUpdate => {
  let checking = false;
  async function refresh() {
    if (checking) return;
    checking = true;
    try {
      const response = await fetch("/api/workshop-availability", { cache: "no-store" });
      if (!response.ok) throw new Error("Could not check available spots");
      const { seatsAvailable, registrationOpen } = await response.json();
      if (!Number.isInteger(seatsAvailable) || seatsAvailable < 0) throw new Error("Invalid availability");
      onUpdate(seatsAvailable, registrationOpen === true);
    } catch {
      onUpdate(null);
    } finally {
      checking = false;
    }
  }
  refresh();
  setInterval(() => {
    if (!document.hidden) refresh();
  }, 10000);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) refresh();
  });
  return refresh;
};
