import test from "node:test";
import assert from "node:assert/strict";
import { handleAuthRoutes } from "../server/auth.js";
import { handleBackupRoutes, runBackup } from "../server/backup.js";

function kv() {
  const m = new Map();
  return {
    m,
    async get(k, o) { const v = m.get(k); return v == null ? null : (o && o.type === "json" ? JSON.parse(v) : v); },
    async put(k, v) { m.set(k, String(v)); },
    async delete(k) { m.delete(k); },
    async list({ prefix = "" } = {}) { return { keys: [...m.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true }; }
  };
}
const env = { CALLS_KV: kv(), AUTH_SECRET: "s".repeat(32), SEED_SECRET: "seed", AUTH_ENFORCE: "1" };
async function call(method, path, body, token, headers = {}) {
  const req = new Request("https://app.test" + path, { method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  const url = new URL(req.url);
  const res = (await handleAuthRoutes(req, env, url)) || (await handleBackupRoutes(req, env, url));
  return { status: res.status, data: await res.json() };
}

test("backup: copies data, keeps 14 days, head only, restore brings the calls back (with a safety copy)", async () => {
  await call("POST", "/api/admin/seed", { users: [
    { name: "Head", email: "h@x.co", empId: "1", role: "REPORTING_HEAD", district: "HQ", password: "headpass123" },
    { name: "Eng", email: "e@x.co", empId: "2", role: "FIELD_ENGINEER", district: "Nagapattinam", password: "engpass123" }] }, null, { "X-Seed-Secret": "seed" });
  const head = (await call("POST", "/api/login", { identifier: "h@x.co", password: "headpass123" })).data.token;
  const eng = (await call("POST", "/api/login", { identifier: "e@x.co", password: "engpass123" })).data.token;
  await env.CALLS_KV.put("central_db_v2", JSON.stringify({ version: 5, calls: [{ id: 1, status: "Not Started" }, { id: 2 }], updatedAt: 1 }));
  await env.CALLS_KV.put("ai_fix:NAGAPATTINAM", JSON.stringify({ a: 1 }));

  assert.equal((await call("GET", "/api/backups", null, eng)).status, 403);           // engineers cannot
  assert.equal((await call("GET", "/api/backups")).status, 401);
  const r = await call("POST", "/api/backups/run", {}, head);
  assert.equal(r.status, 200); assert.ok(r.data.keys >= 3);
  const today = r.data.date;
  assert.ok(env.CALLS_KV.m.has("backup:" + today + ":central_db_v2"));
  assert.ok(env.CALLS_KV.m.has("backup:" + today + ":ai_fix:NAGAPATTINAM"));          // prefixed corrections are copied too

  // the live calls are damaged, then restored
  await env.CALLS_KV.put("central_db_v2", JSON.stringify({ version: 9, calls: [], updatedAt: 2 }));
  const res = await call("POST", "/api/backups/restore-calls", { date: today }, head);
  assert.equal(res.data.restored, 2);
  const live = JSON.parse(env.CALLS_KV.m.get("central_db_v2"));
  assert.equal(live.calls.length, 2); assert.equal(live.version, 10);                 // version goes up so every phone refetches
  assert.ok(env.CALLS_KV.m.has("backup:" + res.data.safetyCopy + ":central_db_v2"));  // the damaged state was kept before restoring
  assert.equal((await call("POST", "/api/backups/restore-calls", { date: "2001-01-01" }, head)).status, 404);

  // safety copy before a bulk delete: head only, tickets only, and it restores
  assert.equal((await call("POST", "/api/backups/before-delete", {}, eng)).status, 403);
  const safe = (await call("POST", "/api/backups/before-delete", {}, head)).data;
  assert.ok(!env.CALLS_KV.m.has("backup:" + safe.safetyCopy + ":ai_fix:NAGAPATTINAM"));
  await env.CALLS_KV.put("central_db_v2", JSON.stringify({ version: 11, calls: [{ id: 2 }], updatedAt: 3 }));
  const undone = await call("POST", "/api/backups/restore-calls", { date: safe.safetyCopy }, head);
  assert.equal(undone.data.restored, 2);
  assert.equal(JSON.parse(env.CALLS_KV.m.get("central_db_v2")).calls.length, 2);

  // retention: 16 daily copies -> only the newest 14 stay
  for (let d = 1; d <= 16; d++) await runBackup(env, "2026-01-" + String(d).padStart(2, "0"));
  const list = (await call("GET", "/api/backups", null, head)).data.backups.filter((b) => /^\d{4}-\d{2}-\d{2}$/.test(b.date));
  assert.equal(list.length, 14);
  assert.ok(!env.CALLS_KV.m.has("backup:2026-01-01:central_db_v2"));
});
