import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

test("admin pages start with a neutral access check and a shop return link", () => {
  for (const page of ["index.html", "orders.html", "add-product.html", "workshops.html"]) {
    const html = readFileSync(new URL(`../admin/${page}`, import.meta.url), "utf8");
    assert.match(html, /id="auth-loading" role="status">Checking admin access/);
    assert.match(html, /id="login-view" hidden/);
    assert.match(html, /class="admin-footer"><a href="\/">← Back to shop/);
    assert.match(html, /src="\/admin\/auth-ui\.js"/);
  }
});

test("admin access result selects content, sign-in, or a neutral error", () => {
  const nodes = Object.fromEntries(
    ["#auth-loading", "#login-view", "#inventory-view", ".admin-header nav"].map(id => [id, { hidden: true, textContent: "" }])
  );
  nodes["#auth-loading"].hidden = false;
  const context = {
    window: {},
    document: {
      title: "Admin · After Hours Crafts",
      querySelector(selector) {
        return selector === "#inventory-view, #orders-view, #form-view, #workshops-view" ? nodes["#inventory-view"] : nodes[selector];
      }
    }
  };
  runInNewContext(readFileSync(new URL("../admin/auth-ui.js", import.meta.url), "utf8"), context);
  context.window.adminAccess.signedIn("#inventory-view");
  assert.equal(nodes["#login-view"].hidden, true);
  assert.equal(nodes["#inventory-view"].hidden, false);
  assert.equal(nodes[".admin-header nav"].hidden, false);

  context.window.adminAccess.signedOut();
  assert.equal(nodes["#login-view"].hidden, false);
  assert.equal(nodes["#inventory-view"].hidden, true);
  assert.equal(nodes[".admin-header nav"].hidden, true);

  context.window.adminAccess.failed();
  assert.equal(nodes["#login-view"].hidden, true);
  assert.equal(nodes["#auth-loading"].hidden, false);
  assert.match(nodes["#auth-loading"].textContent, /Could not check admin access/);
});
