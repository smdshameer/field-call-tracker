import test from "node:test";
import assert from "node:assert/strict";
import { handleAuthRoutes } from "../server/auth.js";
import { handleAiRoutes } from "../server/ai.js";
import { handleHmRoutes } from "../server/hm.js";

function kv() { const m = new Map(); return { async get(k, o) { const v = m.get(k); return v == null ? null : (o && o.type === "json" ? JSON.parse(v) : v); }, async put(k, v) { m.set(k, v); }, async delete(k) { m.delete(k); } }; }
const env = { CALLS_KV: kv(), AUTH_SECRET: "s".repeat(32), SEED_SECRET: "seed", AUTH_ENFORCE: "1" };
async function call(method, path, body, token, headers = {}) {
  const req = new Request("https://app.test" + path, { method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  const url = new URL(req.url);
  const res = (await handleAuthRoutes(req, env, url)) || (await handleAiRoutes(req, env, url)) || (await handleHmRoutes(req, env, url));
  return { status: res.status, data: await res.json() };
}
const seed = { "X-Seed-Secret": "seed" };

test("HM directory: loading needs the secret, reading needs login, engineers see only their district", async () => {
  await call("POST", "/api/admin/seed", { users: [
    { name: "Head", email: "h@x.co", empId: "1", role: "REPORTING_HEAD", district: "HQ", password: "headpass123" },
    { name: "Eng", email: "e@x.co", empId: "2", role: "FIELD_ENGINEER", district: "Nagapattinam", password: "engpass123" }] }, null, seed);
  const cols = ["udise", "name", "phone"];
  assert.equal((await call("POST", "/api/admin/hm-directory", { district: "NAGAPATTINAM", cols, data: [] })).status, 403);
  await call("POST", "/api/admin/hm-directory", { district: "NAGAPATTINAM", cols, data: [["33190000001", "Asha K", "9000000001"]] }, null, seed);
  await call("POST", "/api/admin/hm-directory", { district: "MADURAI", cols, data: [["33240000001", "Bala R", "9000000002"]] }, null, seed);
  await call("POST", "/api/admin/hm-directory", { index: [{ district: "NAGAPATTINAM", schools: 1 }, { district: "MADURAI", schools: 1 }] }, null, seed);
  assert.equal((await call("GET", "/api/hm-directory")).status, 401);
  const eng = (await call("POST", "/api/login", { identifier: "e@x.co", password: "engpass123" })).data.token;
  const head = (await call("POST", "/api/login", { identifier: "h@x.co", password: "headpass123" })).data.token;
  const mine = await call("GET", "/api/hm-directory?district=MADURAI", null, eng);   // asks for another district
  assert.equal(mine.data.district, "NAGAPATTINAM"); assert.equal(mine.data.data[0][2], "9000000001");
  assert.equal((await call("GET", "/api/hm-directory?district=MADURAI", null, head)).data.data[0][1], "Bala R");
  assert.equal((await call("GET", "/api/hm-directory", null, head)).data.districts.length, 2);
});

import { handleGpsRoutes } from "../server/gps.js";
async function call2(method, path, body, token, headers = {}) {
  const req = new Request("https://app.test" + path, { method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  const url = new URL(req.url);
  const res = (await handleAuthRoutes(req, env, url)) || (await handleAiRoutes(req, env, url)) || (await handleHmRoutes(req, env, url)) || (await handleGpsRoutes(req, env, url));
  return { status: res.status, data: await res.json() };
}

test("HM corrections: head only, validated, history kept, survive re-upload", async () => {
  const eng = (await call2("POST", "/api/login", { identifier: "e@x.co", password: "engpass123" })).data.token;
  const head = (await call2("POST", "/api/login", { identifier: "h@x.co", password: "headpass123" })).data.token;
  const fix = { district: "NAGAPATTINAM", udise: "33190000001", phone: "98765 43210", name: "Asha Kumar", note: "new HM" };
  assert.equal((await call2("POST", "/api/hm-directory/fix", { ...fix, district: "MADURAI" }, eng)).status, 403); // engineer: own district only
  assert.equal((await call2("POST", "/api/hm-directory/fix", { ...fix, phone: "123" }, head)).status, 400);
  assert.equal((await call2("POST", "/api/hm-directory/fix", fix, head)).data.fix.phone, "9876543210");
  await call2("POST", "/api/hm-directory/fix", { ...fix, phone: "9123456780" }, head);
  const f = (await call2("GET", "/api/hm-directory", null, eng)).data.fixes["33190000001"];
  assert.equal(f.phone, "9123456780"); assert.equal(f.history.length, 2); assert.equal(f.byName, "Head");
  await call2("POST", "/api/admin/hm-directory", { district: "NAGAPATTINAM", cols: ["udise", "name", "phone"], data: [["33190000001", "Asha K", "9000000001"]] }, null, seed);
  assert.equal((await call2("GET", "/api/hm-directory", null, eng)).data.fixes["33190000001"].phone, "9123456780");   // survives reload
});

test("GPS corrections: head only, must be inside Tamil Nadu, visible to everyone signed in, removable", async () => {
  const eng = (await call2("POST", "/api/login", { identifier: "e@x.co", password: "engpass123" })).data.token;
  const head = (await call2("POST", "/api/login", { identifier: "h@x.co", password: "headpass123" })).data.token;
  const fix = { udise: "33190102901", lat: 10.7712345, lng: 79.8412345, note: "checked on Google Maps" };
  assert.equal((await call2("GET", "/api/gps-fixes")).status, 401);
  assert.equal((await call2("POST", "/api/gps-fixes/fix", fix, eng)).status, 403);
  assert.equal((await call2("POST", "/api/gps-fixes/fix", { ...fix, lat: 28.6, lng: 77.2 }, head)).status, 400);   // Delhi
  assert.equal((await call2("POST", "/api/gps-fixes/fix", { ...fix, udise: "12" }, head)).status, 400);
  assert.equal((await call2("POST", "/api/gps-fixes/fix", fix, head)).status, 200);
  const got = (await call2("GET", "/api/gps-fixes", null, eng)).data.fixes["33190102901"];
  assert.equal(got.lat, 10.771235); assert.equal(got.byName, "Head");
  await call2("POST", "/api/gps-fixes/fix", { udise: "33190102901", lat: null }, head);                          // remove the correction
  assert.deepEqual((await call2("GET", "/api/gps-fixes", null, eng)).data.fixes, {});
});

test("reports carry a kind and a suggested location", async () => {
  const eng = (await call2("POST", "/api/login", { identifier: "e@x.co", password: "engpass123" })).data.token;
  const head = (await call2("POST", "/api/login", { identifier: "h@x.co", password: "headpass123" })).data.token;
  assert.equal((await call2("POST", "/api/ai-directory/report", { id: "GPS", hub: "33190102901", kind: "gps", district: "NAGAPATTINAM", aiName: "PUPS X" }, eng)).status, 400);   // nothing to say
  assert.equal((await call2("POST", "/api/ai-directory/report", { id: "GPS", hub: "33190102901", kind: "gps", district: "NAGAPATTINAM", aiName: "PUPS X", note: "pin is in the wrong village", suggestedLat: 10.77, suggestedLng: 79.84 }, eng)).status, 200);
  const r = (await call2("GET", "/api/ai-directory/reports", null, head)).data.reports.find((x) => x.kind === "gps");
  assert.equal(r.suggestedLat, 10.77); assert.equal(r.byName, "Eng");
});

import { handleCorrectionRoutes } from "../server/corrections.js";
test("corrections export: Reporting Head only, collects AI, assignment, HM and GPS corrections with old and new values", async () => {
  const run = async (method, path, body, token) => {
    const req = new Request("https://app.test" + path, { method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const url = new URL(req.url);
    const res = (await handleAuthRoutes(req, env, url)) || (await handleAiRoutes(req, env, url)) || (await handleHmRoutes(req, env, url)) || (await handleGpsRoutes(req, env, url)) || (await handleCorrectionRoutes(req, env, url));
    return { status: res.status, data: await res.json() };
  };
  const eng = (await run("POST", "/api/login", { identifier: "e@x.co", password: "engpass123" })).data.token;
  const head = (await run("POST", "/api/login", { identifier: "h@x.co", password: "headpass123" })).data.token;
  // AI data for the district (hm.test shares the KV with the AI directory only through this env, so load it here)
  const sd = { "X-Seed-Secret": "seed" };
  const post = async (path, body) => { const req = new Request("https://app.test" + path, { method: "POST", headers: { "Content-Type": "application/json", ...sd }, body: JSON.stringify(body) }); const u = new URL(req.url); return (await handleAiRoutes(req, env, u)); };
  await post("/api/admin/ai-directory", { district: "NAGAPATTINAM", cols: [], data: [["AI1", "Asha", "9000000001", "33190000001", "PUPS A", "Blk", []]] });
  await post("/api/admin/ai-directory", { index: [{ district: "NAGAPATTINAM", ais: 1 }] });
  await run("POST", "/api/ai-directory/fix", { district: "NAGAPATTINAM", id: "AI1", hub: "33190000001", phone: "9111111111", name: "Asha K", note: "new SIM" }, head);
  await run("POST", "/api/ai-directory/assign", { district: "NAGAPATTINAM", udise: "33190000099", id: "AI1", hub: "33190000001" }, head);
  await run("POST", "/api/hm-directory/fix", { district: "NAGAPATTINAM", udise: "33190000001", phone: "9222222222", name: "New HM", note: "transfer" }, head);
  await run("POST", "/api/gps-fixes/fix", { udise: "33190102901", lat: 10.77, lng: 79.84, note: "maps" }, head);

  assert.equal((await run("GET", "/api/corrections")).status, 401);
  assert.equal((await run("GET", "/api/corrections", null, eng)).status, 403);
  const c = (await run("GET", "/api/corrections", null, head)).data;
  const ai = c.ai.find((x) => x.id === "AI1");
  assert.equal(ai.oldPhone, "9000000001"); assert.equal(ai.newPhone, "9111111111"); assert.equal(ai.hubName, "PUPS A"); assert.equal(ai.byName, "Head");
  assert.equal(c.assignments[0].udise, "33190000099"); assert.equal(c.assignments[0].aiName, "Asha K"); assert.equal(c.assignments[0].aiPhone, "9111111111");   // shows the corrected name and number
  const hm = c.hm.find((x) => x.udise === "33190000001");
  assert.equal(hm.oldPhone, "9000000001"); assert.equal(hm.newPhone, "9222222222"); assert.equal(hm.newName, "New HM");
  assert.equal(c.gps.find((x) => x.udise === "33190102901").lat, 10.77);
});
