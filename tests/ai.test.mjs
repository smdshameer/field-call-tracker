import test from "node:test";
import assert from "node:assert/strict";
import { handleAuthRoutes } from "../server/auth.js";
import { handleAiRoutes } from "../server/ai.js";

function kv() { const m = new Map(); return { async get(k, o) { const v = m.get(k); return v == null ? null : (o && o.type === "json" ? JSON.parse(v) : v); }, async put(k, v) { m.set(k, v); }, async delete(k) { m.delete(k); } }; }
const env = { CALLS_KV: kv(), AUTH_SECRET: "s".repeat(32), SEED_SECRET: "seed", AUTH_ENFORCE: "1" };
async function call(method, path, body, token, headers = {}) {
  const req = new Request("https://app.test" + path, { method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  const url = new URL(req.url);
  const res = (await handleAuthRoutes(req, env, url)) || (await handleAiRoutes(req, env, url));
  return { status: res.status, data: await res.json() };
}
const cols = ["id", "name", "phone", "hub", "hubName", "block", "spokes"];
const seed = { "X-Seed-Secret": "seed" };

test("AI directory: load needs secret, reads need login, engineers see only their district", async () => {
  await call("POST", "/api/admin/seed", { users: [
    { name: "Head", email: "h@x.co", empId: "1", role: "REPORTING_HEAD", district: "HQ", password: "headpass123" },
    { name: "Eng", email: "e@x.co", empId: "2", role: "FIELD_ENGINEER", district: "Nagapattinam", password: "engpass123" },
    { name: "Eng2", email: "m@x.co", empId: "3", role: "FIELD_ENGINEER", district: "Thoothukudi", password: "engpass123" },
    { name: "Eng3", email: "x@x.co", empId: "4", role: "FIELD_ENGINEER", district: "Nagapattinam", districts: ["Thoothukudi"], password: "engpass123" }] }, null, seed);
  assert.equal((await call("POST", "/api/admin/ai-directory", { district: "NAGAPATTINAM", cols, data: [] })).status, 403); // no secret
  await call("POST", "/api/admin/ai-directory", { district: "NAGAPATTINAM", cols, data: [["AI1", "Asha", "9000000001", "33190000001", "PUPS A", "Blk", ["33190000002"]]] }, null, seed);
  await call("POST", "/api/admin/ai-directory", { district: "THOOTHUKKUDI", cols, data: [["AI2", "Bala", "9000000002", "33270000001", "PUPS B", "Blk", []]] }, null, seed);
  await call("POST", "/api/admin/ai-directory", { index: [{ district: "NAGAPATTINAM", ais: 1 }, { district: "THOOTHUKKUDI", ais: 1 }] }, null, seed);

  assert.equal((await call("GET", "/api/ai-directory")).status, 401);                       // anonymous
  const eng = (await call("POST", "/api/login", { identifier: "e@x.co", password: "engpass123" })).data.token;
  const head = (await call("POST", "/api/login", { identifier: "h@x.co", password: "headpass123" })).data.token;
  const mine = await call("GET", "/api/ai-directory?district=THOOTHUKKUDI", null, eng);     // asks for another district
  assert.equal(mine.data.district, "NAGAPATTINAM");                                         // ...still gets only their own
  assert.equal(mine.data.data[0][2], "9000000001");
  const kudi = (await call("POST", "/api/login", { identifier: "m@x.co", password: "engpass123" })).data.token;
  assert.equal((await call("GET", "/api/ai-directory", null, kudi)).data.district, "THOOTHUKKUDI"); // spelling differs: Thoothukudi vs THOOTHUKKUDI
  assert.deepEqual((await call("GET", "/api/ai-directory", null, head)).data.districts.map((d) => d.district), ["NAGAPATTINAM", "THOOTHUKKUDI"]);
  assert.equal((await call("GET", "/api/ai-directory?district=THOOTHUKKUDI", null, head)).data.data[0][1], "Bala");
  // an engineer with an extra district sees both
  const two = (await call("POST", "/api/login", { identifier: "x@x.co", password: "engpass123" })).data.token;
  assert.equal((await call("GET", "/api/ai-directory?district=Thoothukudi", null, two)).data.district, "THOOTHUKKUDI");
  assert.equal((await call("GET", "/api/ai-directory?district=Nagapattinam", null, two)).data.district, "NAGAPATTINAM");
});

test("AI corrections: only the head can fix, history kept, survives re-upload, engineers can report", async () => {
  // fresh state from the previous test is reused (same env): users and Nagapattinam data exist
  const eng = (await call("POST", "/api/login", { identifier: "e@x.co", password: "engpass123" })).data.token;
  const head = (await call("POST", "/api/login", { identifier: "h@x.co", password: "headpass123" })).data.token;
  const fix = { district: "NAGAPATTINAM", id: "AI1", hub: "33190000001", phone: "98765 43210", name: "Asha K", note: "number changed" };

  assert.equal((await call("POST", "/api/ai-directory/fix", { ...fix, district: "THOOTHUKKUDI" }, eng)).status, 403);  // engineer cannot fix another district
  assert.equal((await call("POST", "/api/ai-directory/fix", fix)).status, 401);                 // anonymous cannot
  assert.equal((await call("POST", "/api/ai-directory/fix", { ...fix, phone: "12345" }, head)).status, 400); // bad number
  const ok = await call("POST", "/api/ai-directory/fix", fix, head);
  assert.equal(ok.data.fix.phone, "9876543210"); assert.equal(ok.data.fix.byName, "Head");
  await call("POST", "/api/ai-directory/fix", { ...fix, phone: "9123456780" }, head);           // second edit
  const got = await call("GET", "/api/ai-directory", null, eng);                                 // engineer sees the corrected number
  const f = got.data.fixes["AI1|33190000001"];
  assert.equal(f.phone, "9123456780"); assert.equal(f.history.length, 2); assert.equal(f.history[1].phone, "9876543210");

  // re-uploading the Excel data must not erase corrections
  await call("POST", "/api/admin/ai-directory", { district: "NAGAPATTINAM", cols, data: [["AI1", "Asha", "9000000001", "33190000001", "PUPS A", "Blk", []]] }, null, seed);
  assert.equal((await call("GET", "/api/ai-directory", null, eng)).data.fixes["AI1|33190000001"].phone, "9123456780");

  // engineer report -> head sees it -> head resolves it
  assert.equal((await call("POST", "/api/ai-directory/report", { id: "AI1", hub: "33190000001", district: "NAGAPATTINAM", aiName: "Asha K" }, eng)).status, 400); // empty report
  assert.equal((await call("POST", "/api/ai-directory/report", { id: "AI1", hub: "33190000001", district: "NAGAPATTINAM", aiName: "Asha K", note: "switched off", suggestedPhone: "9000011111" }, eng)).status, 200);
  assert.equal((await call("GET", "/api/ai-directory/reports", null, eng)).status, 403);        // engineers cannot read reports
  const reps = (await call("GET", "/api/ai-directory/reports", null, head)).data.reports;
  assert.equal(reps.length, 1); assert.equal(reps[0].suggestedPhone, "9000011111"); assert.equal(reps[0].byName, "Eng");
  assert.equal((await call("POST", "/api/ai-directory/resolve", { reportId: reps[0].id }, eng)).status, 403);
  await call("POST", "/api/ai-directory/resolve", { reportId: reps[0].id }, head);
  assert.equal((await call("GET", "/api/ai-directory/reports", null, head)).data.reports.length, 0);
});

test("AI assignment: head assigns an AI to an uncovered school, engineers cannot, bad input rejected", async () => {
  const eng = (await call("POST", "/api/login", { identifier: "e@x.co", password: "engpass123" })).data.token;
  const head = (await call("POST", "/api/login", { identifier: "h@x.co", password: "headpass123" })).data.token;
  const a = { district: "NAGAPATTINAM", udise: "33190000099", id: "AI1", hub: "33190000001" };
  assert.equal((await call("POST", "/api/ai-directory/assign", a, eng)).status, 403);
  assert.equal((await call("POST", "/api/ai-directory/assign", { ...a, udise: "12" }, head)).status, 400);
  assert.equal((await call("POST", "/api/ai-directory/assign", { ...a, id: "NOPE" }, head)).status, 400);   // AI must exist in that district
  assert.equal((await call("POST", "/api/ai-directory/assign", a, head)).status, 200);
  const got = (await call("GET", "/api/ai-directory", null, eng)).data.assignments["33190000099"];
  assert.equal(got.id, "AI1"); assert.equal(got.byName, "Head");
  await call("POST", "/api/ai-directory/assign", { ...a, id: "" }, head);                                      // remove
  assert.deepEqual((await call("GET", "/api/ai-directory", null, eng)).data.assignments, {});
});
