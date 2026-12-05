// Tickets in D1: the copy from KV, simultaneous saves, "only what changed", backups and going back to KV.
import test from "node:test";
import assert from "node:assert";
import { handleAuthRoutes } from "../server/auth.js";
import { handleBackupRoutes, runBackup } from "../server/backup.js";
import { readList } from "../server/store.js";
import { d1 } from "./d1-shim.mjs";

const ticket = (id, district, extra = {}) => ({ id, district, schoolName: "S" + id, status: "Not Started", ...extra });

async function server(calls, extraEnv = {}) {
  const m = new Map();
  const env = {
    AUTH_SECRET: "s".repeat(32), SEED_SECRET: "seed", AUTH_ENFORCE: "1", TICKET_STORE: "d1", DB: d1(), ...extraEnv,
    CALLS_KV: {
      get: async (k, o) => { const v = m.get(k); return v === undefined ? null : o && o.type === "json" ? JSON.parse(v) : v; },
      put: async (k, v) => { m.set(k, v); }, delete: async (k) => { m.delete(k); },
      list: async ({ prefix = "" } = {}) => ({ keys: [...m.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true }),
    },
  };
  const raw = (path, init) => { const url = new URL("https://x" + path); const r = new Request(url, init); return path.startsWith("/api/backups") ? handleBackupRoutes(r, env, url) : handleAuthRoutes(r, env, url); };
  const users = [["h", "REPORTING_HEAD", "HQ"], ["a", "FIELD_ENGINEER", "Nagapattinam"], ["b", "FIELD_ENGINEER", "Salem"]]
    .map(([id, role, district]) => ({ id, name: id, email: id + "@x.in", role, district, password: "Passw0rd!" }));
  await raw("/api/admin/seed", { method: "POST", headers: { "X-Seed-Secret": "seed" }, body: JSON.stringify({ users }) });
  m.set("central_db_v2", JSON.stringify({ version: 40, calls, updatedAt: 1 }));
  const tokens = {};
  const as = async (id, path, body) => {
    tokens[id] ||= (await (await raw("/api/login", { method: "POST", body: JSON.stringify({ identifier: id + "@x.in", password: "Passw0rd!" }) })).json()).token;
    return (await raw(path, { method: body ? "POST" : "GET", body: body && JSON.stringify(body), headers: { Authorization: "Bearer " + tokens[id] } })).json();
  };
  const changes = (id, ...ops) => as(id, "/api/calls/changes", { ops });
  return { m, env, as, changes, raw, calls: async () => (await readList(env)).calls };
}
const set = (id, district, fields) => ({ op: "set", id, district, set: fields });

test("the first use copies the KV list in the same order and leaves KV alone", async () => {
  const calls = [ticket(3, "Salem", { note: "x" }), ticket(1, "Nagapattinam"), ticket(2, "Salem")];
  const s = await server(calls);
  const before = s.m.get("central_db_v2");
  const res = await s.as("h", "/api/calls");
  assert.deepEqual(res.calls, calls);
  assert.equal(res.version, 1040);
  await s.changes("h", set(1, "Nagapattinam", { status: "Completed" }));
  assert.equal(s.m.get("central_db_v2"), before);
});

test("saves arriving at the same moment are all kept, new tickets get their own numbers", async () => {
  const s = await server([ticket(1, "Nagapattinam"), ticket(2, "Salem")]);
  const results = await Promise.all([
    s.changes("h", set(1, "Nagapattinam", { materialsUsed: "cable" })),
    s.changes("a", set(1, "Nagapattinam", { status: "Completed" })),
    s.changes("b", set(2, "Salem", { actionTaken: "called" })),
    s.changes("a", { op: "add", call: ticket(3, "Nagapattinam", { clientKey: "ka" }) }),
    s.changes("b", { op: "add", call: ticket(3, "Salem", { clientKey: "kb" }) }),
  ]);
  assert.ok(results.every((r) => r.success), JSON.stringify(results));
  const calls = await s.calls();
  const one = calls.find((c) => c.id === 1);
  assert.deepEqual([one.materialsUsed, one.status], ["cable", "Completed"]);
  assert.equal(calls.find((c) => c.id === 2).actionTaken, "called");
  assert.equal(calls.length, 4);
  assert.equal(new Set(calls.map((c) => c.id)).size, 4);
  assert.equal(new Set(results.map((r) => r.version)).size, 5);
});

test("a phone gets only what changed, and loses what was deleted or moved away", async () => {
  const s = await server([ticket(1, "Nagapattinam"), ticket(2, "Nagapattinam"), ticket(3, "Nagapattinam"), ticket(4, "Salem")]);
  const first = await s.as("a", "/api/calls");
  assert.equal(first.scope, "nagapattinam");
  assert.deepEqual(await s.as("a", "/api/calls?v=" + first.version + "&delta=1"), { success: true, modified: false, version: first.version, maxId: 4 });
  await s.changes("h", set(1, "Nagapattinam", { status: "Completed" }), set(2, "Nagapattinam", { district: "Salem" }), { op: "del", id: 3, district: "Nagapattinam" });
  const delta = await s.as("a", "/api/calls?v=" + first.version + "&delta=1");
  assert.equal(delta.delta, true);
  assert.deepEqual(delta.changed.map((c) => c.id), [1]);
  assert.deepEqual(delta.removed.sort(), [2, 3]);
  // a number from before the copy to D1 gets the whole list
  assert.equal((await s.as("a", "/api/calls?v=40&delta=1")).delta, undefined);
});

test("a change of owner reaches phones, and the activity feed is kept", async () => {
  const s = await server([ticket(1, "Salem"), ticket(2, "Salem")]);
  const first = await s.as("h", "/api/calls");
  await s.as("h", "/api/owners", { changes: [{ callId: 2, uid: "b" }] });
  const delta = await s.as("h", "/api/calls?v=" + first.version + "&delta=1");
  assert.deepEqual(delta.changed.map((c) => [c.id, c.ownerId]), [[2, "b"]]);
  assert.ok((await s.as("h", "/api/activity")).events?.length > 0);
  assert.equal(s.m.has("activity_v1"), false);
  assert.equal(s.m.has("ticket_owners_v1"), false);
});

test("an old whole-list save never deletes", async () => {
  const s = await server([ticket(1, "Salem"), ticket(2, "Salem")]);
  await s.as("h", "/api/calls", { calls: [ticket(2, "Salem", { status: "Completed" })] });
  assert.equal((await s.calls()).length, 2);
});

test("backup and restore use the D1 tickets, and phones download the restored list", async () => {
  const s = await server([ticket(1, "Salem"), ticket(2, "Salem")]);
  await s.changes("h", set(1, "Salem", { status: "Completed" }));
  await runBackup(s.env, "2026-12-01");
  assert.equal(JSON.parse(s.m.get("backup:2026-12-01:central_db_v2")).calls[0].status, "Completed");
  await s.changes("h", { op: "del", id: 2, district: "Salem" });
  const seen = (await s.as("h", "/api/calls")).version;
  const out = await s.as("h", "/api/backups/restore-calls", { date: "2026-12-01" });
  assert.equal(out.restored, 2);
  const after = await s.as("h", "/api/calls?v=" + seen + "&delta=1");
  assert.equal(after.delta, undefined);
  assert.deepEqual(after.calls.map((c) => c.id), [1, 2]);
});

test("the admin check compares the copy with KV, and D1 can be written back to KV", async () => {
  const s = await server([ticket(1, "Salem")]);
  const admin = async (path, method = "GET") => (await s.raw(path, { method, headers: { "X-Seed-Secret": "seed" } })).json();
  const check = await admin("/api/admin/tickets?compare=1");
  assert.deepEqual([check.store, check.count, check.kvCount, check.different, check.copiedKvVersion, check.kvVersion], ["d1", 1, 1, 0, 40, 40]);
  await s.changes("h", set(1, "Salem", { status: "Completed" }));
  assert.equal((await admin("/api/admin/tickets?compare=1")).different, 1);
  await admin("/api/admin/tickets/to-kv", "POST");
  assert.equal(JSON.parse(s.m.get("central_db_v2")).calls[0].status, "Completed");
  assert.equal((await s.raw("/api/admin/tickets", {})).status, 403);
});

test("thousands of tickets are copied and saved", async () => {
  const s = await server(Array.from({ length: 3000 }, (_, i) => ticket(i + 1, "Salem", { issue: "x".repeat(600) })));
  assert.equal((await s.as("h", "/api/calls")).calls.length, 3000);
  await s.changes("h", set(1500, "Salem", { status: "Completed" }));
  assert.equal((await s.calls()).length, 3000);
});

test("a save reads only its own tickets, yet numbers, order and repeats stay right", async () => {
  const s = await server([ticket(7, "Salem"), ticket(3, "Salem", { clientKey: "old" })]);
  await s.as("h", "/api/calls");
  const added = await s.changes("h", { op: "add", call: ticket(3, "Salem", { clientKey: "n1" }) }, { op: "add", call: ticket(0, "Salem", { clientKey: "n2" }) });
  assert.deepEqual(added.renumbered, { n1: 8, n2: 9 });
  assert.equal(added.maxId, 9);
  assert.deepEqual((await s.calls()).map((c) => c.id), [9, 8, 7, 3]);
  const again = await s.changes("h", { op: "add", call: ticket(3, "Salem", { clientKey: "n1", note: "sent twice" }) });
  assert.equal(again.renumbered.n1, 8);
  await s.changes("h", { op: "set", id: 999, key: "old", district: "Salem", set: { status: "Completed" } });
  const calls = await s.calls();
  assert.equal(calls.length, 4);
  assert.equal(calls.find((c) => c.id === 3).status, "Completed");
  assert.equal(calls.find((c) => c.id === 8).note, "sent twice");
  // a deleted ticket's number can be used again
  await s.changes("h", { op: "del", id: 9, district: "Salem" });
  await s.changes("h", { op: "add", call: ticket(9, "Salem", { clientKey: "n3" }) });
  assert.equal((await s.calls()).find((c) => c.id === 9).clientKey, "n3");
  assert.ok((await s.as("h", "/api/team")).success);
});
