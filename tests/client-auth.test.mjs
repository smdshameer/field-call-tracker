import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import fs from "node:fs";
import { handleAuthRoutes } from "../server/auth.js";

function store() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), _m: m };
}
function kv() {
  const m = new Map();
  return {
    async get(k, o) { const v = m.get(k); return v == null ? null : (o && o.type === "json" ? JSON.parse(v) : v); },
    async put(k, v) { m.set(k, v); }, async delete(k) { m.delete(k); }
  };
}
const env = { CALLS_KV: kv(), AUTH_SECRET: "s".repeat(32), SEED_SECRET: "seed", AUTH_ENFORCE: "1" };
const serverFetch = async (url, o = {}) => {
  const req = new Request("https://app.test" + url, o);
  return (await handleAuthRoutes(req, env, new URL(req.url))) || new Response("{}", { status: 404 });
};

function loadClient() {
  const win = { addEventListener() {}, appStore: { calls: [{ id: 1 }], version: 3, notify() {} } };
  const ctx = { window: win, localStorage: store(), sessionStorage: store(), fetch: serverFetch, console, setInterval: () => 0, clearInterval() {}, Date, JSON, Promise, Error };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync("js/auth.js", "utf8").replace(/^const /gm, "var ").replace(/^class AuthStore/m, "var AuthStore = class AuthStore"), ctx);
  return { auth: win.authStore, ctx, win };
}

test("client login/logout against real server logic", async () => {
  await serverFetch("/api/admin/seed", { method: "POST", headers: { "X-Seed-Secret": "seed" }, body: JSON.stringify({ users: [
    { name: "Head", email: "h@x.co", empId: "1", role: "REPORTING_HEAD", district: "HQ", password: "headpass123" },
    { name: "Eng", email: "e@x.co", empId: "2", role: "FIELD_ENGINEER", district: "Madurai", password: "engpass123" }] }) });

  const { auth, ctx, win } = loadClient();
  await assert.rejects(() => auth.login("admin", "admin"), /Invalid credentials/);
  assert.equal(auth.getToken(), null);

  const u = await auth.login("e@x.co", "engpass123");
  assert.equal(u.district, "Madurai"); assert.ok(auth.getToken());
  assert.equal(JSON.stringify([...ctx.localStorage._m.values()]).includes("engpass123"), false); // no password stored

  const ok = await auth.authFetch("/api/calls");
  assert.equal(ok.status, 200);
  assert.equal((await auth.authFetch("/api/users")).status, 403);

  const prof = await auth.updateProfile({ vehicleNo: "TN-9", role: "REPORTING_HEAD" });
  assert.equal(prof.vehicleNo, "TN-9"); assert.equal(prof.role, "FIELD_ENGINEER");

  auth.logout();
  assert.equal(auth.getToken(), null);
  assert.equal(win.appStore.calls.length, 0); // cached calls wiped on logout
});

test("client: head loads users, admin upsert never loses other hashes, 401 logs out", async () => {
  const { auth } = loadClient();
  await auth.login("h@x.co", "headpass123");
  await auth.refreshUsers();
  assert.equal(auth.users.length, 2); assert.ok(auth.users.every((x) => !x.passHash));
  await auth.adminUpsertUser("2", { password: "brandnewpass1" });
  const again = loadClient().auth;
  assert.ok(await again.login("e@x.co", "brandnewpass1"));
  auth.token = "tampered.token";
  await auth.authFetch("/api/calls");
  assert.equal(auth.currentUser, null);
});
