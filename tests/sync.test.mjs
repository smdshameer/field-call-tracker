// Saving sends only what changed. These run the real app store against the real server code.
import test from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import vm from "node:vm";
import { handleAuthRoutes } from "../server/auth.js";
import { applyChanges, repairDuplicateIds } from "../server/changes.js";
import { districtKey } from "../server/auth.js";
import { pickDistrict } from "../server/ai.js";
import { readList } from "../server/store.js";
import { d1 } from "./d1-shim.mjs";

const USE_D1 = process.env.TICKET_STORE === "d1";   // TICKET_STORE=d1 node --test tests/sync.test.mjs

const wait = (ms = 60) => new Promise((r) => setTimeout(r, ms));

async function server(calls = []) {
  const m = new Map();
  const env = {
    AUTH_SECRET: "s".repeat(32), SEED_SECRET: "seed", AUTH_ENFORCE: "1",
    ...(USE_D1 ? { TICKET_STORE: "d1", DB: d1() } : {}),
    CALLS_KV: {
      get: async (k, o) => { const v = m.get(k); return v === undefined ? null : o && o.type === "json" ? JSON.parse(v) : v; },
      put: async (k, v) => { m.set(k, v); }, delete: async (k) => { m.delete(k); }, list: async () => ({ keys: [], list_complete: true })
    }
  };
  const send = (path, init) => { const url = new URL("https://x" + path); return handleAuthRoutes(new Request(url, init), env, url); };
  const users = [
    { id: "h", name: "Head", email: "h@x.in", role: "REPORTING_HEAD", district: "HQ", password: "Passw0rd!" },
    { id: "a", name: "A", email: "a@x.in", role: "FIELD_ENGINEER", district: "Nagapattinam", password: "Passw0rd!" },
    { id: "b", name: "B", email: "b@x.in", role: "FIELD_ENGINEER", district: "Salem", password: "Passw0rd!" }
  ];
  await send("/api/admin/seed", { method: "POST", headers: { "X-Seed-Secret": "seed" }, body: JSON.stringify({ users }) });
  m.set("central_db_v2", JSON.stringify({ version: 1, calls }));
  const login = async (id) => (await (await send("/api/login", { method: "POST", body: JSON.stringify({ identifier: id + "@x.in", password: "Passw0rd!" }) })).json());
  return { send, login, calls: async () => (await readList(env)).calls };
}

/** One phone: its own storage (kept across "reloads") and a switch for the connection. */
async function phone(srv, id, store = new Map(), cache = null) {
  const { token, user } = await srv.login(id);
  const net = { online: true, loseReply: false };
  const alerts = [];
  const win = { addEventListener() {}, alert: (x) => alerts.push(x) };
  if (cache) win.callCacheStore = { get: async () => cache.record, put: async (v) => { cache.record = structuredClone(v); }, clear: async () => { cache.record = undefined; } };
  const urls = [];
  const rewrite = {};
  win.authStore = {
    currentUser: user, getToken: () => (win.authStore.currentUser ? token : null),
    authFetch: async (path, o = {}) => {
      if (!net.online) throw new Error("offline");
      urls.push(path);
      if (rewrite.next && path.startsWith("/api/calls?")) { const body = rewrite.next; rewrite.next = null; return { ok: true, json: async () => body }; }
      const res = await srv.send(path, { method: o.method || "GET", body: o.body, headers: { Authorization: "Bearer " + token } });
      if (net.loseReply && o.method === "POST") throw new Error("reply lost");
      return res;
    }
  };
  const ctx = {
    window: win, console: { log() {}, warn() {}, error() {} },
    localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) },
    document: { documentElement: { setAttribute() {} }, addEventListener() {}, visibilityState: "visible" },
    navigator: { onLine: true }, setInterval: () => 0, clearInterval() {}, setTimeout, clearTimeout, AbortController
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync("js/districts.js", "utf8"), ctx);
  vm.runInContext(fs.readFileSync("js/app.js", "utf8"), ctx);
  await wait();
  const app = win.appStore;
  const flush = async () => { await wait(); app._retryAt = 0; await app.fetchCloudCalls(); await wait(400); };
  return { app, win, net, alerts, store, flush, urls, rewrite };
}

const ticket = (id, district, extra = {}) => ({ id, district, block: "B", schoolName: "S" + id, issue: "x", status: "Not Started", ...extra });
const byId = (calls, id) => calls.find((c) => c.id === id);

test("a head with an old list does not undo an engineer's change, and neither does the reverse", async () => {
  const srv = await server([ticket(1, "Nagapattinam"), ticket(2, "Salem")]);
  const head = await phone(srv, "h");
  const eng = await phone(srv, "a");
  eng.app.updateCall(1, { status: "Completed" });
  await wait();
  head.app.updateCall(2, { actionTaken: "called" });
  head.app.updateCall(1, { materialsUsed: "cable" });   // another field of the engineer's ticket
  await wait(500);
  assert.equal(byId((await srv.calls()), 1).status, "Completed");
  assert.equal(byId((await srv.calls()), 1).materialsUsed, "cable");
  assert.equal(byId((await srv.calls()), 2).actionTaken, "called");
});

test("an empty list on the screen never removes tickets from the server", async () => {
  const srv = await server([ticket(1, "Nagapattinam"), ticket(2, "Salem")]);
  const head = await phone(srv, "h");
  head.app.calls = [];
  await head.app.saveCalls();
  assert.equal((await srv.calls()).length, 2);
});

test("changes made offline are kept through a reload and sent later", async () => {
  const srv = await server([ticket(1, "Nagapattinam")]);
  const first = await phone(srv, "a");
  first.net.online = false;
  first.app.updateCall(1, { status: "Completed" });
  first.app.addCall({ schoolName: "New one" });
  await wait();
  assert.equal((await srv.calls()).length, 1);
  first.win.authStore.currentUser = null;   // signed out; the queue stays
  const again = await phone(srv, "a", first.store);
  await again.flush();
  assert.equal(byId((await srv.calls()), 1).status, "Completed");
  assert.equal((await srv.calls()).length, 2);
  assert.equal(again.app._pending().length, 0);
});

test("when the reply is lost, sending again does not create a second ticket", async () => {
  const srv = await server([]);
  const eng = await phone(srv, "a");
  eng.net.loseReply = true;
  eng.app.addCall({ schoolName: "Once" });
  await wait();
  eng.net.loseReply = false;
  await eng.flush();
  assert.equal((await srv.calls()).length, 1);
  assert.equal(eng.app.calls.length, 1);
});

test("two districts adding a ticket get different numbers, and each phone learns its own", async () => {
  const srv = await server([ticket(5, "Salem")]);
  const a = await phone(srv, "a");   // sees no Salem tickets
  a.app.maxId = 0;                   // as if it did not know the highest number
  const added = a.app.addCall({ schoolName: "Naga" });
  await wait(500);
  const ids = (await srv.calls()).map((c) => c.id);
  assert.equal(new Set(ids).size, 2);
  assert.equal(a.app.calls[0].id, ids.find((i) => i !== 5));
  a.app.updateCall(a.app.calls[0].id, { status: "Completed" });
  await wait();
  assert.equal((await srv.calls()).find((c) => c.clientKey === added.clientKey).status, "Completed");
  assert.equal(byId((await srv.calls()), 5).status, "Not Started");
});

test("deleting removes only that ticket", async () => {
  const srv = await server([ticket(1, "Nagapattinam"), ticket(2, "Salem")]);
  const head = await phone(srv, "h");
  head.app.deleteCall(2);
  await wait();
  assert.deepEqual((await srv.calls()).map((c) => c.id), [1]);
});

test("an engineer cannot change, delete or add another district's ticket", () => {
  const calls = [ticket(2, "Salem")];
  const out = applyChanges(calls, [
    { op: "set", id: 2, district: "Nagapattinam", set: { status: "Completed" } },
    { op: "del", id: 2, district: "Salem" },
    { op: "add", call: ticket(3, "Salem", { clientKey: "k" }) }
  ], { allowed: (d) => d === "Nagapattinam", districtKey });
  assert.deepEqual(out.calls, calls);
  assert.equal(out.refused, 2);   // the delete and the add
  assert.equal(out.missing, 1);   // no Nagapattinam ticket has that number
});

test("old duplicate numbers are repaired once and the owner follows the right ticket", () => {
  const owners = { i7: { uid: "b" } };
  const covers = (uid, d) => uid === "b" && d === "Salem";
  const fix = repairDuplicateIds([ticket(7, "Salem"), ticket(7, "Nagapattinam")], owners, covers);
  assert.deepEqual(fix.calls.map((c) => c.id), [8, 7]);
  assert.deepEqual(Object.keys(owners), ["i8"]);
  assert.equal(repairDuplicateIds(fix.calls, owners, covers).repaired, 0);
});

test("a new ticket keeps its district; age and cost are right", async () => {
  const srv = await server([]);
  const head = await phone(srv, "h");
  head.win.schoolDb = { get: () => ({ district: "KANNIYAKUMARI" }) };
  head.win.authStore.currentUser.conveyanceRate = 7;
  const d = new Date();
  const today = [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
  const c = head.app.addCall({ udise: "1", ticketRaisedOn: today, distanceKm: "12.5", isManualInput: true });
  assert.equal(c.district, "Kanyakumari");
  assert.equal(c.ageDays, 0);
  assert.equal(c.conveyanceCost, 88);
});

test("duplicate cleaning keeps tickets with different ticket numbers", async () => {
  const base = { udise: "33190100101", schoolName: "S", issue: "UPS fault" };
  const srv = await server([ticket(1, "Salem", { ...base, ticketId: "10" }), ticket(2, "Salem", { ...base, ticketId: "11" }), ticket(3, "Salem", { ...base, ticketId: "11" })]);
  const head = await phone(srv, "h");
  head.app.cleanDuplicateCalls();
  await head.app.saveCalls();
  assert.deepEqual((await srv.calls()).map((c) => c.id), [1, 2]);
});

test("contact directories find a district whatever its spelling", () => {
  const index = [{ district: "KANNIYAKUMARI" }, { district: "THE NILGIRIS" }];
  assert.equal(pickDistrict(index, "Kanyakumari").district, "KANNIYAKUMARI");
  assert.equal(pickDistrict(index, "Nilgiris").district, "THE NILGIRIS");
});

test("an edit for a number that now belongs to another district is not applied to it", () => {
  const calls = [ticket(7, "Salem")];
  const out = applyChanges(calls, [{ op: "set", id: 7, district: "Nagapattinam", set: { status: "Completed" } }], { allowed: () => true, districtKey });
  assert.deepEqual(out.calls, calls);
  assert.equal(out.missing, 1);
});

test("a waiting new ticket changes number once, not on every refresh", async () => {
  const srv = await server([]);
  const head = await phone(srv, "h");
  head.net.online = false;
  head.app.addCall({ schoolName: "Waiting", district: "Salem" });
  await wait();
  head.win.tracker = { activeEditId: 1, render() {} };
  for (let n = 0; n < 2; n++) { head.app.calls = [ticket(1, "Salem")]; head.app._applyPending(); }
  assert.equal(head.app.calls[0].id, 2);
  assert.equal(head.app._pending()[0].call.id, 2);
  assert.equal(head.win.tracker.activeEditId, 2);
});

test("importing the same ticket again keeps what the engineer entered", async () => {
  const extra = { udise: "33190100101", ticketId: "10", materialsUsed: "cable", ownCashSpent: 40, hmSignedSheet: "data:x", sitePhotos: ["data:y"] };
  const srv = await server([ticket(1, "Salem", extra)]);
  const head = await phone(srv, "h");
  head.win.authStore.isReportingHead = () => true;
  const ctx = { window: head.win, document: { addEventListener() {}, getElementById: () => null }, alert() {}, console: { log() {}, warn() {}, error() {} } };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync("js/import.js", "utf8"), ctx);
  head.win.importer.parsedCalls = [{ udise: extra.udise, ticketId: "10", schoolName: "S1", district: "Salem", issue: "new text", materialsUsed: "", ownCashSpent: 0 }];
  const run = Object.getOwnPropertyNames(Object.getPrototypeOf(head.win.importer)).find((n) => /^(confirm|execute)\w*Import/i.test(n));
  await head.win.importer[run]();
  await wait(400);
  const saved = (await srv.calls())[0];
  assert.equal(saved.issue, "new text");
  assert.deepEqual([saved.materialsUsed, saved.ownCashSpent, saved.sitePhotos.length], ["cable", 40, 1]);
  assert.ok(saved.hmSignedSheet.startsWith("photo:"));   // moved to its own key
});

test("a full browser storage drops the cached list, not the unsent change", async () => {
  const srv = await server([ticket(1, "Nagapattinam")]);
  const store = new Map();
  const eng = await phone(srv, "a", store);
  const set = store.set.bind(store);
  store.set = (k, v) => { if (k.startsWith("KSSMART_PENDING") && store.has("KSSMART_CENTRAL_CACHED_CALLS")) throw new Error("quota"); return set(k, v); };
  store.set("KSSMART_CENTRAL_CACHED_CALLS", "[]");
  eng.net.online = false;
  eng.app.updateCall(1, { status: "Completed" });
  await wait();
  assert.ok([...store.keys()].some((k) => k.startsWith("KSSMART_PENDING")));
});

test("a list too big for browser storage (many site photos) still shows on screen", async () => {
  const srv = await server([ticket(1, "Salem"), ticket(2, "Salem")]);
  const store = new Map(), set = store.set.bind(store);
  store.set = (k, v) => { if (k === "KSSMART_CENTRAL_CACHED_CALLS" || k === "NAGAPATTINAM_FIELD_CALLS_V1") throw new Error("quota"); return set(k, v); };
  const head = await phone(srv, "h", store);
  let shown = 0;
  head.app.subscribe((calls) => { shown = calls.length; });
  await head.app.fetchCloudCalls(true);
  assert.equal(shown, 2);
});

test("a version stored by the old page without its list is not trusted", async () => {
  const srv = await server([ticket(1, "Salem"), ticket(2, "Salem")]);
  const { token, user } = await srv.login("h");
  const store = new Map([["KSSMART_CENTRAL_DB_VERSION", "1"]]);
  const head = await phone(srv, "h", store);
  assert.equal(head.app.calls.length, 2);
});

test("a long backlog of photos is sent in small requests", async () => {
  const srv = await server([]);
  const eng = await phone(srv, "a");
  const op = { op: "set", set: { sitePhoto: "x".repeat(600000) } };
  assert.equal(eng.app._nextBatch([op, op, op, op]).length, 2);
  assert.equal(eng.app._nextBatch([{ set: { sitePhoto: "x".repeat(4000000) } }, op]).length, 1);
});

test("opening the app with a cached list asks only for changes", async () => {
  const srv = await server([ticket(1, "Salem"), ticket(2, "Salem")]);
  const cache = {};
  const first = await phone(srv, "h", new Map(), cache);
  assert.ok(!first.urls[0].includes("delta=1"));
  assert.equal(cache.record.calls.length, 2);
  const again = await phone(srv, "h", new Map(), cache);
  assert.ok(again.urls[0].includes("delta=1") && /[?&]v=\d+/.test(again.urls[0]));
  assert.equal(again.app.calls.length, 2);
});

test("another account does not get the cached list", async () => {
  const srv = await server([ticket(1, "Nagapattinam"), ticket(2, "Salem")]);
  const cache = {};
  await phone(srv, "h", new Map(), cache);
  const eng = await phone(srv, "a", new Map(), cache);
  assert.deepEqual(eng.app.calls.map((c) => c.id), [1]);
  assert.ok(!eng.urls[0].includes("delta=1"));
});

test("only changed and removed tickets are merged, keeping changes that are waiting to be sent", async () => {
  const srv = await server([ticket(1, "Salem"), ticket(2, "Salem"), ticket(3, "Salem")]);
  const head = await phone(srv, "h", new Map(), {});
  head.net.online = false;
  head.app.updateCall(1, { actionTaken: "mine" });
  const added = head.app.addCall({ schoolName: "Waiting", district: "Salem" });
  await wait();
  head.net.online = true;
  head.app._retryAt = Date.now() + 60000;
  head.rewrite.next = { delta: true, version: 9, changed: [ticket(2, "Salem", { status: "Completed" }), ticket(added.id, "Salem", { schoolName: "Someone else's" })], removed: [3] };
  await head.app.fetchCloudCalls();
  const list = head.app.calls;
  assert.equal(list.find((c) => c.id === 1).actionTaken, "mine");
  assert.equal(list.find((c) => c.id === 2).status, "Completed");
  assert.ok(!list.some((c) => c.id === 3));
  assert.deepEqual(list.map((c) => c.schoolName).filter((n) => n === "Waiting" || n === "Someone else's").sort(), ["Someone else's", "Waiting"]);
  assert.equal(new Set(list.map((c) => c.id)).size, list.length);
});

test("a change of the districts covered downloads the whole list again", async () => {
  const srv = await server([ticket(1, "Salem")]);
  const head = await phone(srv, "h", new Map(), {});
  head.app.scope = "a";
  head.rewrite.next = { delta: true, version: 9, scope: "b", changed: [], removed: [1] };
  await head.app.fetchCloudCalls();
  await wait(200);
  assert.equal(head.app.calls.length, 1);
  assert.ok(!head.urls.at(-1).includes("delta=1"));
});

test("only the Reporting Head can delete a ticket", () => {
  const calls = [{ id: 1, district: "Salem" }];
  const op = [{ op: "del", id: 1, district: "Salem" }];
  const rules = { allowed: () => true, districtKey: (d) => String(d || "").toLowerCase() };
  const engineer = applyChanges(calls, op, { ...rules, canDelete: false });
  assert.equal(engineer.calls.length, 1);
  assert.equal(engineer.refused, 1);
  assert.equal(applyChanges(calls, op, { ...rules, canDelete: true }).calls.length, 0);
});
