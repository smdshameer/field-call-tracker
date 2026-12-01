import test from "node:test";
import assert from "node:assert/strict";
import { cleanDefect, addDefects, loadDefects, removeDefect } from "../server/defects.js";

const kv = () => { const m = new Map(); return { CALLS_KV: { get: async (k) => (m.has(k) ? JSON.parse(m.get(k)) : null), put: async (k, v) => { m.set(k, v); } } }; };

test("a defect entry is cleaned: tags removed, quantity and type forced into range, reporter set by the server", () => {
  const r = cleanDefect({ id: "DEF_1700000000_12", udise: "3302<b>0501201", schoolName: "CMS <script>X", district: "Chennai", itemName: "5 KVA Online UPS", defectType: "Exploded", qty: 9999, remarks: "x".repeat(900), reportedBy: "someone else" }, "Sham R");
  assert.equal(r.id, "DEF_1700000000_12");
  assert.ok(!r.udise.includes("<") && r.udise.startsWith("3302"));
  assert.ok(!r.schoolName.includes("<"));
  assert.equal(r.defectType, "Faulty");
  assert.equal(r.qty, 500);
  assert.equal(r.remarks.length, 400);
  assert.equal(r.reportedBy, "Sham R");
  assert.match(cleanDefect({ id: "bad id!" }, "x").id, /^DEF_\d+_\d+$/);
});

test("the shared log keeps newest first, skips an entry it already has, and removes by id", async () => {
  const env = kv();
  const a = cleanDefect({ id: "DEF_1_1", district: "Chennai" }, "A"), b = cleanDefect({ id: "DEF_2_2", district: "Salem" }, "B");
  await addDefects(env, [a]);
  await addDefects(env, [b, a]);   // a is a repeat (a retry after a lost reply)
  assert.deepEqual((await loadDefects(env)).map((r) => r.id), ["DEF_2_2", "DEF_1_1"]);
  assert.equal(await removeDefect(env, "DEF_1_1"), true);
  assert.equal(await removeDefect(env, "DEF_1_1"), false);
  assert.deepEqual((await loadDefects(env)).map((r) => r.id), ["DEF_2_2"]);
});
