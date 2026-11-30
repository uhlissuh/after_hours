// The session cookie is HttpOnly. Keep protected views hidden until an API
// request confirms access; a browser-side sign-in hint is not authorization.
window.adminAccess = {
  signedIn(view) {
    document.querySelector("#auth-loading").hidden = true;
    document.querySelector("#login-view").hidden = true;
    document.querySelector(view).hidden = false;
    document.querySelector(".admin-header nav").hidden = false;
  },
  signedOut() {
    document.title = "Admin · After Hours Crafts";
    document.querySelector(".admin-header nav").hidden = true;
    document.querySelector("#auth-loading").hidden = true;
    document.querySelector("#login-view").hidden = false;
    document.querySelector("#inventory-view, #orders-view, #form-view, #workshops-view").hidden = true;
  },
  failed() {
    document.title = "Admin · After Hours Crafts";
    document.querySelector(".admin-header nav").hidden = true;
    document.querySelector("#login-view").hidden = true;
    document.querySelector("#inventory-view, #orders-view, #form-view, #workshops-view").hidden = true;
    const loading = document.querySelector("#auth-loading");
    loading.textContent = "Could not check admin access. Please refresh the page.";
    loading.hidden = false;
  }
};
