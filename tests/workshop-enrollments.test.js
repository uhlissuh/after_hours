import test from "node:test";
import assert from "node:assert/strict";
import { onRequestGet } from "../functions/api/workshop-enrollments.js";

const origin = "https://after-hours-crafts.pages.dev";

test("workshop registration details are admin-only; confirmation exposes status only", async () => {
  const detail = {
    status: "paid", stripe_mode: "live", parent_name: "Parent",
    child_name: "Child", sewing_experience: "Beginner"
  };
  const env = {
    DB: {
      prepare(sql) {
        return {
          bind() {
            return {
              async first() {
                if (sql.includes("FROM sessions")) return { email: "alissasobo@gmail.com" };
                return detail;
              },
              async all() { return { results: [detail] }; }
            };
          }
        };
      }
    }
  };
  const denied = await onRequestGet({
    request: new Request(`${origin}/api/workshop-enrollments?admin=1`), env
  });
  assert.equal(denied.status, 401);
  const publicStatus = await onRequestGet({
    request: new Request(`${origin}/api/workshop-enrollments?session_id=cs_live_123`), env
  });
  assert.deepEqual(await publicStatus.json(), { status: "paid", testMode: false });
  assert.equal(publicStatus.headers.get("Cache-Control"), "no-store");
  const admin = await onRequestGet({
    request: new Request(`${origin}/api/workshop-enrollments?admin=1`, {
      headers: { cookie: "ah_session=owner" }
    }), env
  });
  assert.deepEqual(await admin.json(), [detail]);
});
