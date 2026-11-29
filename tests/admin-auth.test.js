import test from "node:test";
import assert from "node:assert/strict";
import { onRequestGet as callback } from "../functions/api/auth/callback.js";

const origin = "https://after-hours-crafts.pages.dev";

for (const email of ["alissasobo@gmail.com", "maxbrunsfeld@gmail.com", "MAXBRUNSFELD@gmail.com"]) {
  test(`Google callback allows ${email}`, async () => {
    const originalFetch = globalThis.fetch;
    const inserted = [];
    globalThis.fetch = async url => url.includes("oauth2.googleapis.com/token")
      ? Response.json({ access_token: "test-access-token" })
      : Response.json({ email });
    try {
      const response = await callback({
        request: new Request(`${origin}/api/auth/callback?code=code&state=state`, {
          headers: { cookie: "ah_oauth_state=state" }
        }),
        env: {
          GOOGLE_CLIENT_ID: "test-client",
          GOOGLE_CLIENT_SECRET: "test-secret",
          DB: {
            prepare() {
              return {
                bind(...values) {
                  inserted.push(values);
                  return { run: async () => ({}) };
                }
              };
            }
          }
        }
      });
      assert.equal(response.status, 302);
      assert.equal(response.headers.get("location"), "/admin/");
      assert.match(response.headers.get("set-cookie"), /ah_session=/);
      assert.equal(inserted.length, 1);
      assert.equal(inserted[0][1], email);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
}

for (const email of ["other@gmail.com", undefined]) {
  test(`Google callback denies ${email ?? "missing email"}`, async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async url => url.includes("oauth2.googleapis.com/token")
      ? Response.json({ access_token: "test-access-token" })
      : Response.json({ email });
    try {
      const response = await callback({
        request: new Request(`${origin}/api/auth/callback?code=code&state=state`, {
          headers: { cookie: "ah_oauth_state=state" }
        }),
        env: {
          GOOGLE_CLIENT_ID: "test-client",
          GOOGLE_CLIENT_SECRET: "test-secret",
          DB: { prepare() { throw new Error("Unauthorized account must not create a session"); } }
        }
      });
      assert.equal(response.status, 403);
      assert.equal(response.headers.get("set-cookie"), null);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
}
