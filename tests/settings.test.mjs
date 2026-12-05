import test from "node:test";
import assert from "node:assert/strict";
import { handleAuthRoutes } from "../server/auth.js";
import { handleAiRoutes } from "../server/ai.js";
import { handleHmRoutes } from "../server/hm.js";
import { handleSettingsRoutes, DEFAULTS } from "../server/settings.js";

function kv() { const m = new Map(); return { async get(k, o) { const v = m.get(k); return v == null ? null : (o && o.type === "json" ? JSON.parse(v) : v); }, async put(k, v) { m.set(k, v); }, async delete(k) { m.delete(k); } }; }
let env = null;
const mkEnv = () => ({ CALLS_KV: kv(), AUTH_SECRET: "s".repeat(32), SEED_SECRET: "seed", AUTH_ENFORCE: "1" });
async function call(method, path, body, token, headers = {}) {
  const req = new Request("https://app.test" + path, { method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  const url = new URL(req.url);
  const res = (await handleAuthRoutes(req, env, url)) || (await handleAiRoutes(req, env, url)) || (await handleHmRoutes(req, env, url)) || (await handleSettingsRoutes(req, env, url));
  return { status: res.status, data: await res.json() };
}
const seed = { "X-Seed-Secret": "seed" };
async function setup() {
  env = mkEnv();   // every test starts from empty storage
  await call("POST", "/api/admin/seed", { users: [
    { name: "Head", email: "h@x.co", empId: "1", role: "REPORTING_HEAD", district: "HQ", password: "headpass123" },
    { name: "Eng", email: "e@x.co", empId: "2", role: "FIELD_ENGINEER", district: "Nagapattinam", password: "engpass123" }] }, null, seed);
  const cols = ["id", "name", "phone", "hub", "hubName", "block", "spokes"];
  await call("POST", "/api/admin/ai-directory", { district: "NAGAPATTINAM", cols, data: [["AI1", "Asha", "9000000001", "33190000001", "PUPS A", "Blk", []]] }, null, seed);
  await call("POST", "/api/admin/ai-directory", { district: "MADURAI", cols, data: [["AI2", "Bala", "9000000002", "33240000001", "PUPS B", "Blk", []]] }, null, seed);
  await call("POST", "/api/admin/ai-directory", { index: [{ district: "NAGAPATTINAM", ais: 1 }, { district: "MADURAI", ais: 1 }] }, null, seed);
  await call("POST", "/api/admin/hm-directory", { district: "NAGAPATTINAM", cols: ["udise", "name", "phone"], data: [["33190000001", "HM A", "9111111111"]] }, null, seed);
  await call("POST", "/api/admin/hm-directory", { index: [{ district: "NAGAPATTINAM", schools: 1 }] }, null, seed);
  const eng = (await call("POST", "/api/login", { identifier: "e@x.co", password: "engpass123" })).data.token;
  const head = (await call("POST", "/api/login", { identifier: "h@x.co", password: "headpass123" })).data.token;
  return { eng, head };
}

test("settings: everyone reads, only the head changes, values are validated, history is kept, reset works", async () => {
  const { eng, head } = await setup();
  assert.equal((await call("GET", "/api/settings")).status, 401);
  const first = (await call("GET", "/api/settings", null, eng)).data;
  assert.deepEqual(first.values, DEFAULTS); assert.equal(first.history, undefined);        // engineers do not see the history
  assert.equal((await call("POST", "/api/settings", { change: { distance: { roadFactor: 1.5 } } }, eng)).status, 403);
  for (const bad of [{ distance: { roadFactor: 9 } }, { distance: { dailyTarget: 2.5 } }, { contacts: { engineersSeeAi: "yes" } }, { nothing: { x: 1 } }, { distance: { nope: 1 } }])
    assert.equal((await call("POST", "/api/settings", { change: bad }, head)).status, 400);
  const ok = await call("POST", "/api/settings", { change: { distance: { roadFactor: 1.5, ratePerKm: 6.5, dailyTarget: 4 } } }, head);
  assert.equal(ok.data.changed, 3); assert.equal(ok.data.values.distance.roadFactor, 1.5);
  const again = (await call("GET", "/api/settings", null, eng)).data;
  assert.equal(again.values.distance.roadFactor, 1.5); assert.equal(again.values.distance.dailyTarget, 4);
  const h = (await call("GET", "/api/settings", null, head)).data.history;
  assert.equal(h.length, 1); assert.equal(h[0].byName, "Head"); assert.equal(h[0].diff.find((d) => d.key === "distance.roadFactor").from, 1.35);
  assert.equal((await call("POST", "/api/settings", { change: { distance: { roadFactor: 1.5 } } }, head)).data.changed, 0);   // no change, no history entry
  assert.deepEqual((await call("POST", "/api/settings", { reset: true }, head)).data.values, DEFAULTS);
});

test("settings are enforced on the server: contacts off, other districts, reporting off", async () => {
  const { eng, head } = await setup();
  const set = (change) => call("POST", "/api/settings", { change }, head);
  // default: engineer gets own district only
  assert.equal((await call("GET", "/api/ai-directory?district=MADURAI", null, eng)).data.district, "NAGAPATTINAM");
  // allow other districts
  await set({ contacts: { engineersOtherDistricts: true } });
  assert.equal((await call("GET", "/api/ai-directory?district=MADURAI", null, eng)).data.district, "MADURAI");
  await set({ contacts: { engineersOtherDistricts: false } });
  // switch AI contacts off for engineers: engineer 403, head still allowed; HM unaffected
  await set({ contacts: { engineersSeeAi: false } });
  assert.equal((await call("GET", "/api/ai-directory", null, eng)).status, 403);
  assert.equal((await call("GET", "/api/ai-directory?district=MADURAI", null, head)).status, 200);
  assert.equal((await call("GET", "/api/hm-directory", null, eng)).status, 200);
  await set({ contacts: { engineersSeeAi: true }, features: { hmContacts: false } });                // feature switch also closes the data
  assert.equal((await call("GET", "/api/hm-directory", null, eng)).status, 403);
  assert.equal((await call("GET", "/api/ai-directory", null, eng)).status, 200);
  await set({ features: { hmContacts: true } });
  // reporting off for engineers
  await set({ contacts: { engineersCanReport: false } });
  const rep = { id: "AI1", hub: "33190000001", district: "NAGAPATTINAM", aiName: "Asha", note: "wrong number" };
  assert.equal((await call("POST", "/api/ai-directory/report", rep, eng)).status, 403);
  assert.equal((await call("POST", "/api/ai-directory/report", rep, head)).status, 200);              // head can still report
  await set({ contacts: { engineersCanReport: true } });
  assert.equal((await call("POST", "/api/ai-directory/report", rep, eng)).status, 200);
});

test("account settings: signup switch, password length, lockout limit, switched-off accounts, token lifetime, public settings", async () => {
  const { eng, head } = await setup();
  const set = (change) => call("POST", "/api/settings", { change }, head);
  const signup = { name: "New", email: "n@x.co", empId: "9", contactNo: "9000000009", district: "Madurai", password: "longenough1" };

  // public settings need no login and only expose what the login screen needs
  const pub = await call("GET", "/api/public-settings");
  assert.deepEqual(Object.keys(pub.data).sort(), ["allowSignup", "googleMapsKey", "minPasswordLength", "success"]); assert.equal(pub.data.allowSignup, false);
  assert.equal((await call("POST", "/api/signup", signup)).status, 403);                        // off by default
  await set({ accounts: { allowSignup: true } });
  assert.equal((await call("GET", "/api/public-settings")).data.allowSignup, true);
  await set({ accounts: { minPasswordLength: 12 } });
  assert.equal((await call("POST", "/api/signup", signup)).status, 400);                         // 11 chars < 12
  await set({ accounts: { minPasswordLength: 8 } });
  const made = await call("POST", "/api/signup", signup);
  assert.equal(made.status, 200);
  await set({ accounts: { allowSignup: false } });
  assert.equal((await call("POST", "/api/signup", { ...signup, email: "m@x.co", empId: "8", contactNo: "9000000008" })).status, 403);

  // head sets a password shorter than the rule -> refused; longer -> accepted
  await set({ accounts: { minPasswordLength: 12 } });
  const users = (await call("GET", "/api/users", null, head)).data.users;
  assert.equal((await call("POST", "/api/users", { users: users.map((u) => (u.empId === "2" ? { ...u, password: "short-pass1" } : u)) }, head)).status, 400);
  assert.equal((await call("POST", "/api/users", { users: users.map((u) => (u.empId === "2" ? { ...u, password: "a-longer-pass-1" } : u)) }, head)).status, 200);
  await set({ accounts: { minPasswordLength: 8 } });
  assert.ok((await call("POST", "/api/login", { identifier: "e@x.co", password: "a-longer-pass-1" })).data.token);

  // lockout limit is a setting (3 wrong passwords, then even the right one is refused)
  await set({ accounts: { maxFailedLogins: 3 } });
  for (let i = 0; i < 3; i++) assert.equal((await call("POST", "/api/login", { identifier: "h@x.co", password: "wrong" + i })).status, 401);
  assert.equal((await call("POST", "/api/login", { identifier: "h@x.co", password: "headpass123" })).status, 429);
});

test("switched-off accounts cannot sign in and lose access at once; token lifetime follows the setting", async () => {
  const { eng, head } = await setup();
  const users = (await call("GET", "/api/users", null, head)).data.users;
  // the engineer works, then the head switches the account off
  assert.equal((await call("GET", "/api/ai-directory", null, eng)).status, 200);
  await call("POST", "/api/users", { users: users.map((u) => (u.empId === "2" ? { ...u, disabled: true } : u)) }, head);
  assert.equal((await call("GET", "/api/ai-directory", null, eng)).status, 401);                                // existing login stops working
  const again = await call("POST", "/api/login", { identifier: "e@x.co", password: "engpass123" });
  assert.equal(again.status, 403); assert.match(again.data.error, /switched off/);
  // switch it back on
  await call("POST", "/api/users", { users: users.map((u) => (u.empId === "2" ? { ...u, disabled: false } : u)) }, head);
  const back = await call("POST", "/api/login", { identifier: "e@x.co", password: "engpass123" });
  assert.ok(back.data.token);
  // token lifetime: 1 hour
  await call("POST", "/api/settings", { change: { accounts: { tokenHours: 1 } } }, head);
  const t = (await call("POST", "/api/login", { identifier: "e@x.co", password: "engpass123" })).data.token;
  const payload = JSON.parse(atob(t.split(".")[0].replace(/-/g, "+").replace(/_/g, "/")));
  assert.ok(payload.exp - Date.now() <= 3600 * 1000 + 5000 && payload.exp - Date.now() > 3500 * 1000);
  // ranges are validated
  for (const bad of [{ sessionMinutes: 1 }, { tokenHours: 100 }, { minPasswordLength: 4 }, { maxFailedLogins: 1 }, { allowSignup: "yes" }])
    assert.equal((await call("POST", "/api/settings", { change: { accounts: bad } }, head)).status, 400);
});

test("base location (homeGps): engineers save their own, the head sets anyone's, invalid or outside Tamil Nadu is refused", async () => {
  const { eng, head } = await setup();
  const me = (body, token) => call("POST", "/api/me", body, token);
  assert.equal((await me({ homeGps: "10.8658688, 79.7966336" }, eng)).data.user.homeGps, "10.865869,79.796634");   // normalised
  for (const bad of ["28.6,77.2", "hello", "10.8", "10.8658,"]) assert.equal((await me({ homeGps: bad }, eng)).status, 400);
  assert.equal((await me({ homeGps: "" }, eng)).data.user.homeGps, "");                                               // cleared
  // head sets an engineer's base through the user list
  const users = (await call("GET", "/api/users", null, head)).data.users;
  const set = await call("POST", "/api/users", { users: users.map((u) => (u.empId === "2" ? { ...u, homeGps: "11.5,79.5" } : u)), setBaseOf: ["2"] }, head);
  assert.equal(set.status, 200);
  assert.equal((await call("GET", "/api/users", null, head)).data.users.find((u) => u.empId === "2").homeGps, "11.5,79.5");
  assert.equal((await call("POST", "/api/users", { users: users.map((u) => (u.empId === "2" ? { ...u, homeGps: "0,0" } : u)) }, head)).status, 400);
  assert.equal((await call("GET", "/api/me", null, eng)).data.user.homeGps, "11.5,79.5");                             // the engineer sees it
  // an older copy of the list (saved for some other reason) must not move or clear a saved base
  assert.equal((await call("POST", "/api/users", { users }, head)).status, 200);
  assert.equal((await call("GET", "/api/me", null, eng)).data.user.homeGps, "11.5,79.5");
});
