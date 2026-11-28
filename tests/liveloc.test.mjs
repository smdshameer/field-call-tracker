import test from "node:test";
import assert from "node:assert/strict";
import { handleAuthRoutes } from "../server/auth.js";
import { handleLiveLocRoutes } from "../server/liveloc.js";

function kv() { const m = new Map(); return { async get(k, o) { const v = m.get(k); return v == null ? null : (o && o.type === "json" ? JSON.parse(v) : v); }, async put(k, v) { m.set(k, v); }, async delete(k) { m.delete(k); } }; }
const env = { CALLS_KV: kv(), AUTH_SECRET: "s".repeat(32), SEED_SECRET: "seed", AUTH_ENFORCE: "1" };
async function call(method, path, body, token, headers = {}) {
  const req = new Request("https://app.test" + path, { method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  const url = new URL(req.url);
  const res = (await handleAuthRoutes(req, env, url)) || (await handleLiveLocRoutes(req, env, url));
  return { status: res.status, data: await res.json() };
}

test("phone location: login needed, only precise fixes in Tamil Nadu, private to the same user", async () => {
  await call("POST", "/api/admin/seed", { users: [
    { name: "Head", email: "h@x.co", empId: "1", role: "REPORTING_HEAD", district: "HQ", password: "headpass123" },
    { name: "Eng", email: "e@x.co", empId: "2", role: "FIELD_ENGINEER", district: "Nagapattinam", password: "engpass123" }] }, null, { "X-Seed-Secret": "seed" });
  const head = (await call("POST", "/api/login", { identifier: "h@x.co", password: "headpass123" })).data.token;
  const eng = (await call("POST", "/api/login", { identifier: "e@x.co", password: "engpass123" })).data.token;

  assert.equal((await call("GET", "/api/my-location")).status, 401);
  assert.equal((await call("GET", "/api/my-location", null, head)).data.loc, null);
  assert.equal((await call("POST", "/api/my-location", { lat: 10.87, lng: 79.75, acc: 500 }, head)).status, 400);   // a laptop guess is refused
  assert.equal((await call("POST", "/api/my-location", { lat: 28.6, lng: 77.2, acc: 8 }, head)).status, 400);       // outside Tamil Nadu
  const ok = await call("POST", "/api/my-location", { lat: 10.8681923, lng: 79.7911341, acc: 8 }, head);
  assert.equal(ok.status, 200);
  const got = (await call("GET", "/api/my-location", null, head)).data.loc;
  assert.equal(got.lat, 10.868192); assert.equal(got.acc, 8);
  assert.equal((await call("GET", "/api/my-location", null, eng)).data.loc, null);                                 // another user never sees it
});
