// Photos are stored apart from the ticket list.
import test from "node:test";
import assert from "node:assert";
import { handleAuthRoutes } from "../server/auth.js";
import { handleBackupRoutes } from "../server/backup.js";
import { extractPhotos } from "../server/photos.js";

const PHOTO = "data:image/jpeg;base64," + Buffer.from("hello photo").toString("base64");
const ticket = (id, district, extra = {}) => ({ id, district, schoolName: "S", status: "Not Started", ...extra });

async function server(calls) {
  const m = new Map();
  const env = {
    AUTH_SECRET: "s".repeat(32), SEED_SECRET: "seed", AUTH_ENFORCE: "1",
    CALLS_KV: {
      get: async (k, o) => { const v = m.get(k); return v === undefined ? null : o && o.type === "json" ? JSON.parse(v) : v; },
      put: async (k, v) => { m.set(k, v); }, delete: async (k) => { m.delete(k); }, list: async () => ({ keys: [], list_complete: true })
    }
  };
  const send = (path, init = {}, handler = handleAuthRoutes) => { const url = new URL("https://x" + path); return handler(new Request(url, init), env, url); };
  const users = [
    { id: "h", name: "Head", email: "h@x.in", role: "REPORTING_HEAD", district: "HQ", password: "Passw0rd!" },
    { id: "a", name: "A", email: "a@x.in", role: "FIELD_ENGINEER", district: "Nagapattinam", password: "Passw0rd!" }
  ];
  await send("/api/admin/seed", { method: "POST", headers: { "X-Seed-Secret": "seed" }, body: JSON.stringify({ users }) });
  m.set("central_db_v2", JSON.stringify({ version: 5, calls }));
  const as = async (id) => ({ Authorization: "Bearer " + (await (await send("/api/login", { method: "POST", body: JSON.stringify({ identifier: id + "@x.in", password: "Passw0rd!" }) })).json()).token });
  return { m, env, send, as, list: () => JSON.parse(m.get("central_db_v2")), photoKeys: () => [...m.keys()].filter((k) => k.startsWith("photo:")) };
}

test("the same photo in two fields is stored once, and doing it again changes nothing", async () => {
  const s = await server([]);
  const first = await extractPhotos(s.env, [ticket(1, "Salem", { sitePhoto: PHOTO, sitePhotos: [PHOTO] })]);
  assert.equal(first.extracted, 2);
  assert.equal(first.calls[0].sitePhoto, first.calls[0].sitePhotos[0]);
  assert.equal(s.photoKeys().length, 1);
  assert.equal((await extractPhotos(s.env, first.calls)).extracted, 0);
});

test("an old list is moved over on the first full read", async () => {
  const s = await server([ticket(1, "Salem", { hmSignedSheet: PHOTO })]);
  const res = await (await s.send("/api/calls", { headers: await s.as("h") })).json();
  assert.equal(res.version, 6);
  assert.ok(res.calls[0].hmSignedSheet.startsWith("photo:"));
  assert.deepEqual(s.list().calls, res.calls);
});

test("saves, including from pages still on the old version, keep photos out of the list", async () => {
  const s = await server([ticket(1, "Salem")]);
  const head = await s.as("h");
  const res = await (await s.send("/api/calls/changes", { method: "POST", headers: head, body: JSON.stringify({ ops: [{ op: "set", id: 1, district: "Salem", set: { sitePhotos: [PHOTO] } }] }) })).json();
  assert.equal(res.extracted, 1);
  assert.ok(!JSON.stringify(s.list()).includes("data:"));
  await s.send("/api/calls", { method: "POST", headers: head, body: JSON.stringify({ calls: [ticket(2, "Salem", { sitePhoto: PHOTO })] }) });
  assert.ok(!JSON.stringify(s.list()).includes("data:"));
});

test("restoring an old backup keeps photos out of the list", async () => {
  const s = await server([]);
  s.m.set("backup:2026-12-01:central_db_v2", JSON.stringify({ version: 2, calls: [ticket(1, "Salem", { sitePhoto: PHOTO })] }));
  await s.send("/api/backups/restore-calls", { method: "POST", headers: await s.as("h"), body: JSON.stringify({ date: "2026-12-01" }) }, handleBackupRoutes);
  assert.ok(s.list().calls[0].sitePhoto.startsWith("photo:"));
});

test("a photo is served as an image, only to people who can see its ticket", async () => {
  const moved = await server([]);
  const { calls } = await extractPhotos(moved.env, [ticket(1, "Salem", { sitePhoto: PHOTO })]);
  moved.m.set("central_db_v2", JSON.stringify({ version: 5, calls }));
  const path = "/api/photos/" + calls[0].sitePhoto.slice(6);
  const ok = await moved.send(path, { headers: await moved.as("h") });
  assert.equal(ok.headers.get("Content-Type"), "image/jpeg");
  assert.equal(Buffer.from(await ok.arrayBuffer()).toString(), "hello photo");
  assert.equal((await moved.send(path, { headers: await moved.as("a") })).status, 404);   // Nagapattinam engineer, Salem ticket
  assert.equal((await moved.send(path)).status, 401);
});

test("a PDF sheet is kept and can be downloaded, never shown as a page", async () => {
  const s = await server([]);
  const pdf = "data:application/pdf;base64," + Buffer.from("%PDF-1.4").toString("base64");
  const { calls } = await extractPhotos(s.env, [ticket(1, "Salem", { hmSignedSheet: pdf })]);
  s.m.set("central_db_v2", JSON.stringify({ version: 5, calls }));
  const res = await s.send("/api/photos/" + calls[0].hmSignedSheet.slice(6), { headers: await s.as("h") });
  assert.equal(res.headers.get("Content-Type"), "application/octet-stream");
  assert.equal(res.headers.get("Content-Disposition"), "attachment");
});
