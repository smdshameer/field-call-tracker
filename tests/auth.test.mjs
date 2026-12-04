import test from "node:test";
import assert from "node:assert/strict";
import { handleAuthRoutes } from "../server/auth.js";

function kv() {
  const m = new Map();
  return {
    async get(k, o) { const v = m.get(k); return v == null ? null : (o && o.type === "json" ? JSON.parse(v) : v); },
    async put(k, v) { m.set(k, v); },
    async delete(k) { m.delete(k); }
  };
}
const env = (extra = {}) => ({ CALLS_KV: kv(), AUTH_SECRET: "s".repeat(32), SEED_SECRET: "seed", AUTH_ENFORCE: "1", ...extra });
async function call(e, method, path, body, token, headers = {}) {
  const req = new Request("https://app.test" + path, {
    method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined
  });
  const res = await handleAuthRoutes(req, e, new URL(req.url));
  return { res, data: res ? await res.json().catch(() => null) : null };
}
async function seeded() {
  const e = env();
  await call(e, "POST", "/api/admin/seed", { users: [
    { name: "Head", email: "h@x.co", empId: "1", role: "REPORTING_HEAD", district: "HQ", password: "headpass123" },
    { name: "Eng", email: "e@x.co", empId: "2", contactNo: "9876501234", role: "FIELD_ENGINEER", district: "Nagapattinam", password: "engpass123" }
  ] }, null, { "X-Seed-Secret": "seed" });
  return e;
}
const login = async (e, id, pw) => (await call(e, "POST", "/api/login", { identifier: id, password: pw })).data;

test("seed needs secret and works once", async () => {
  const e = env();
  assert.equal((await call(e, "POST", "/api/admin/seed", { users: [] })).res.status, 403);
  const e2 = await seeded();
  const again = await call(e2, "POST", "/api/admin/seed", { users: [] }, null, { "X-Seed-Secret": "seed" });
  assert.equal(again.res.status, 409);
});

test("login: right/wrong password, no 'admin' backdoor, no hash leak", async () => {
  const e = await seeded();
  const ok = await login(e, "9876501234", "engpass123");
  assert.ok(ok.token); assert.equal(ok.user.passHash, undefined);
  assert.equal((await call(e, "POST", "/api/login", { identifier: "e@x.co", password: "nope" })).res.status, 401);
  assert.equal((await call(e, "POST", "/api/login", { identifier: "admin", password: "admin" })).res.status, 401);
});

test("endpoints reject missing/forged/expired tokens", async () => {
  const e = await seeded();
  assert.equal((await call(e, "GET", "/api/calls")).res.status, 401);
  assert.equal((await call(e, "GET", "/api/calls", null, "a.b")).res.status, 401);
  const t = (await login(e, "e@x.co", "engpass123")).token;
  assert.equal((await call(e, "GET", "/api/calls", null, t + "x")).res.status, 401);
});

test("users endpoint is head-only", async () => {
  const e = await seeded();
  const eng = (await login(e, "e@x.co", "engpass123")).token;
  const head = (await login(e, "h@x.co", "headpass123")).token;
  assert.equal((await call(e, "GET", "/api/users", null, eng)).res.status, 403);
  const r = await call(e, "GET", "/api/users", null, head);
  assert.equal(r.data.users.length, 2); assert.ok(r.data.users.every((u) => !u.passHash));
});

test("engineer can only see/write own district calls", async () => {
  const e = await seeded();
  const eng = (await login(e, "e@x.co", "engpass123")).token;
  const head = (await login(e, "h@x.co", "headpass123")).token;
  await call(e, "POST", "/api/calls", { calls: [{ id: 1, district: "Nagapattinam" }, { id: 2, district: "Madurai" }] }, head);
  assert.deepEqual((await call(e, "GET", "/api/calls", null, eng)).data.calls.map((c) => c.id), [1]);
  // engineer tries to wipe everything and inject a foreign-district call
  await call(e, "POST", "/api/calls", { calls: [{ id: 9, district: "Madurai" }] }, eng);
  const all = (await call(e, "GET", "/api/calls", null, head)).data.calls.map((c) => c.id).sort();
  assert.deepEqual(all, [1, 2]); // call 1 left out of their submission is kept (only the head deletes); Madurai 2 kept; 9 rejected
});

test("OTP: no code in response, wrong code limited, reset works", async () => {
  const e = await seeded();
  const sent = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (u, o) => { sent.push(JSON.parse(o.body)); return new Response("{}", { status: 200 }); };
  e.RESEND_API_KEY = "k";
  try {
    const r = await call(e, "POST", "/api/send-otp", { identifier: "e@x.co" });
    assert.equal(r.data.otp, undefined);
    const unknown = await call(e, "POST", "/api/send-otp", { identifier: "nobody@x.co" });
    assert.deepEqual(unknown.data, r.data); // no account enumeration
    assert.equal(sent.length, 1); assert.deepEqual(sent[0].to, ["e@x.co"]);
    const code = sent[0].html.match(/>(\d{6})</)[1];
    for (const master of ["849201", "123456", "569569"]) {
      assert.equal((await call(e, "POST", "/api/reset-password", { identifier: "e@x.co", otp: master === code ? "000000" : master, newPassword: "newpass123" })).res.status, 400);
    }
    const ok = await call(e, "POST", "/api/reset-password", { identifier: "e@x.co", otp: code, newPassword: "newpass123" });
    assert.equal(ok.data.success, true);
    assert.ok((await login(e, "e@x.co", "newpass123")).token);
  } finally { globalThis.fetch = realFetch; }
});

test("legacy routes untouched when AUTH_ENFORCE is off", async () => {
  const e = env({ AUTH_ENFORCE: undefined });
  assert.equal((await call(e, "GET", "/api/calls")).res, null);
  assert.equal((await call(e, "GET", "/api/users")).res, null);
});

test("signup is off by default, creates only engineers when on, no duplicates", async () => {
  const e = await seeded();
  const body = { name: "N", email: "n@x.co", empId: "77", contactNo: "9000000001", district: "Madurai", password: "longpass123", role: "REPORTING_HEAD" };
  assert.equal((await call(e, "POST", "/api/signup", body)).res.status, 403);
  await e.CALLS_KV.put("app_settings", JSON.stringify({ values: { accounts: { allowSignup: true } } }));   // signup is now a Reporting Head setting
  const r = await call(e, "POST", "/api/signup", body);
  assert.equal(r.data.user.role, "FIELD_ENGINEER"); assert.ok(r.data.token);
  assert.equal((await call(e, "POST", "/api/signup", body)).res.status, 409);
});

test("/api/me updates only whitelisted profile fields", async () => {
  const e = await seeded();
  const t = (await login(e, "e@x.co", "engpass123")).token;
  const r = await call(e, "POST", "/api/me", { vehicleNo: "TN01", role: "REPORTING_HEAD", district: "HQ", email: "evil@x.co" }, t);
  assert.equal(r.data.user.vehicleNo, "TN01");
  assert.equal(r.data.user.role, "FIELD_ENGINEER"); assert.equal(r.data.user.district, "Nagapattinam"); assert.equal(r.data.user.email, "e@x.co");
});

test("rate limit counts only failed logins", async () => {
  const e = await seeded();
  for (let i = 0; i < 15; i++) assert.ok((await login(e, "e@x.co", "engpass123")).token); // many successes: never locked
  for (let i = 0; i < 10; i++) assert.equal((await call(e, "POST", "/api/login", { identifier: "e@x.co", password: "bad" })).res.status, 401);
  assert.equal((await call(e, "POST", "/api/login", { identifier: "e@x.co", password: "engpass123" })).res.status, 429); // locked after 10 failures
});
