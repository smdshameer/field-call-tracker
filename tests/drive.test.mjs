// Google Drive photo storage, against a pretend Drive.
import test from "node:test";
import assert from "node:assert";
import { createHash } from "node:crypto";
import { ticketPlace, indiaDate, forgetDriveMemory, connectLink, finishConnect, driveInfo, setCurrentAccount } from "../server/drive.js";
import { extractPhotos, readPhoto, moveToDrive } from "../server/photos.js";
import { handleAuthRoutes } from "../server/auth.js";

const PHOTO = "data:image/jpeg;base64," + Buffer.from("hello photo").toString("base64");
const SHEET = "data:image/jpeg;base64," + Buffer.from("signed sheet").toString("base64");
const call = { id: 7, ticketId: "10452", udise: "33190100101", schoolName: "GHSS A/B", district: "Nagapattinam", status: "Completed", dateClosed: "2026-12-04", sitePhoto: PHOTO, sitePhotos: [PHOTO], hmSignedSheet: SHEET };

function world(broken = false) {
  const kv = new Map(), files = [], log = { requests: 0 };
  const reply = (data, status = 200) => new Response(JSON.stringify(data), { status });
  const env = {
    GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "secret", GOOGLE_REFRESH_TOKEN: "t" + Math.random(),
    CALLS_KV: {
      get: async (k, o) => { const v = kv.get(k); return v === undefined ? null : o && o.type === "json" ? JSON.parse(v) : v; },
      put: async (k, v) => { kv.set(k, v); }, delete: async (k) => { kv.delete(k); },
      list: async ({ prefix }) => ({ keys: [...kv.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })) })
    },
    DRIVE_FETCH: async (url, init = {}) => {
      log.requests++;
      if (url.includes("oauth2")) return broken ? reply({ error: "invalid_grant" }, 400) : reply({ access_token: "a", expires_in: 3600 });
      if (url.includes("alt=media")) return new Response(files.find((f) => url.includes("/" + f.id + "?")).bytes);
      if (url.includes("uploadType=multipart")) {
        const text = Buffer.from(init.body).toString("latin1"), parts = text.split("\r\n\r\n");
        const meta = JSON.parse(parts[1].split("\r\n--")[0]);
        const bytes = Buffer.from(parts[2].slice(0, parts[2].lastIndexOf("\r\n--")), "latin1");
        const f = { id: "f" + files.length, ...meta, bytes, size: String(bytes.length), md5Checksum: createHash("md5").update(bytes).digest("hex") };
        files.push(f);
        return reply(f);
      }
      const copy = /files\/([a-z0-9]+)\/copy/.exec(url);
      if (copy) { const f = { ...files.find((x) => x.id === copy[1]), ...JSON.parse(init.body), id: "c" + files.length }; files.push(f); return reply(f); }
      if (init.method === "POST") { const f = { id: "d" + files.length, ...JSON.parse(init.body) }; files.push(f); return reply(f); }
      const q = new URL(url).searchParams.get("q"), m = /key='(\w+)' and value='(\w+)'/.exec(q);
      const parent = /'([a-z0-9-]+)' in parents/.exec(q);
      return reply({ files: files.filter((f) => f.appProperties[m[1]] === m[2] && (!parent || (f.parents || []).includes(parent[1]))) });
    }
  };
  forgetDriveMemory();
  return { env, kv, files, log };
}
const names = (w) => { const byId = new Map(w.files.map((f) => [f.id, f])); const path = (f) => (f.parents ? path(byId.get(f.parents[0])) + "/" : "") + f.name; return w.files.filter((f) => f.bytes).map(path).sort(); };

test("photos are filed by date, district and ticket number, with nothing written to KV", async () => {
  const w = world();
  const out = await extractPhotos(w.env, [call]);
  const dir = "Field Call Photos/2026-12-04/Nagapattinam/Ticket 10452 - GHSS A B/";
  assert.deepEqual(names(w), [dir + "Completion Photos/Photo 1.jpg", dir + "HM Report/HM Report.jpg"]);
  assert.equal(w.kv.size, 0);
  assert.equal(out.calls[0].sitePhoto, out.calls[0].sitePhotos[0]);
  const back = await readPhoto(w.env, out.calls[0].sitePhoto);
  assert.equal(Buffer.from(await new Response(back.body).arrayBuffer()).toString(), "hello photo");
});

test("sending the same save again does not upload twice", async () => {
  const w = world();
  await extractPhotos(w.env, [call]);
  const count = w.files.length;
  await extractPhotos(w.env, [call]);
  assert.equal(w.files.length, count);
});

test("when Drive refuses, the photo is kept in KV and the reason noted; later it is moved", async () => {
  const w = world(true);
  const out = await extractPhotos(w.env, [call]);
  assert.equal([...w.kv.keys()].filter((k) => k.startsWith("photo:")).length, 2);
  assert.match(JSON.parse(w.kv.get("drive_status")).error, /sign-in failed/);
  const ok = world();
  for (const [k, v] of w.kv) ok.kv.set(k, v);
  assert.equal((await moveToDrive(ok.env, out.calls)).moved, 2);
  assert.equal([...ok.kv.keys()].filter((k) => k.startsWith("photo:")).length, 2);   // originals kept
  assert.equal((await moveToDrive(ok.env, out.calls)).moved, 0);
  ok.env.DRIVE_REMOVE_KV_COPIES = "1";
  await moveToDrive(ok.env, out.calls);
  assert.equal([...ok.kv.keys()].filter((k) => k.startsWith("photo:")).length, 0);
});

test("the date is India's, and a ticket without a portal number uses the app's", () => {
  const late = Date.parse("2026-12-04T23:30:00Z");   // already the 5th in India
  assert.equal(indiaDate(late), "2026-12-05");
  const place = ticketPlace({ id: 125, district: "Salem", status: "In Progress" }, late);
  assert.equal(place.number, "App-125");
  assert.equal(place.folders[1], "2026-12-05");
});

test("a large backlog is filed a few at a time and one bad file does not stop it", async () => {
  const w = world();
  const shot = (i) => "data:image/jpeg;base64," + Buffer.from("photo " + i).toString("base64");
  const ref = (i) => "photo:" + createHash("sha256").update(shot(i)).digest("hex");
  const calls = [];
  for (let i = 0; i < 50; i++) { w.kv.set(ref(i), shot(i)); calls.push({ id: i + 1, district: "Salem", sitePhoto: ref(i), sitePhotos: [ref(i)] }); }
  w.kv.set(ref(45), "data:image/jpeg;base64," + Buffer.alloc(6 * 1024 * 1024).toString("base64"));
  w.kv.set("drive_filed_v2", JSON.stringify(Array.from({ length: 45 }, (_, i) => ref(i) + "|" + (i + 1))));
  const out = await moveToDrive(w.env, calls);
  assert.equal(out.moved, 4);
  assert.equal(JSON.parse(w.kv.get("drive_filed_v2")).length, 49);
});

test("a photo that is only in another ticket's folder is copied into this ticket's folder", async () => {
  const w = world();
  const first = (await extractPhotos(w.env, [call])).calls[0];
  const second = { ...first, id: 8, ticketId: "10453" };   // carries the same references, nothing in KV
  const out = await moveToDrive(w.env, [first, second]);
  assert.equal(out.error, "");
  assert.equal(names(w).filter((n) => n.includes("Ticket 10453")).length, 2);
  assert.equal(names(w).length, 4);
});

test("the backup tool can fetch a Drive photo with the seed secret and rebuild it exactly", async () => {
  const w = world();
  Object.assign(w.env, { SEED_SECRET: "seed", AUTH_SECRET: "s".repeat(32), AUTH_ENFORCE: "1" });
  const pdf = "data:application/pdf;base64," + Buffer.from("%PDF-1.4").toString("base64");
  const { calls } = await extractPhotos(w.env, [{ id: 1, district: "Salem", hmSignedSheet: pdf }]);
  const ref = calls[0].hmSignedSheet;
  const get = (headers) => { const url = new URL("https://x/api/admin/photo/" + ref.slice(6)); return handleAuthRoutes(new Request(url, { headers }), w.env, url); };
  assert.equal((await get({})).status, 403);
  assert.equal((await get({ "X-Seed-Secret": "wrong" })).status, 403);
  const res = await get({ "X-Seed-Secret": "seed" });
  const rebuilt = "data:" + res.headers.get("X-Photo-Type") + ";base64," + Buffer.from(await res.arrayBuffer()).toString("base64");
  assert.equal("photo:" + createHash("sha256").update(rebuilt).digest("hex"), ref);
});

test("the head connects with a button; changing account keeps older photos readable", async () => {
  const drives = { one: world(), two: world() };
  const w = drives.one;
  delete w.env.GOOGLE_REFRESH_TOKEN;
  w.env.AUTH_SECRET = "s".repeat(32);
  const idToken = (email) => "x." + Buffer.from(JSON.stringify({ email })).toString("base64url") + ".y";
  const first = w.env.DRIVE_FETCH;
  w.env.DRIVE_FETCH = async (url, init = {}) => {
    const body = String(init.body || "");
    if (url.includes("oauth2") && body.includes("authorization_code")) {
      const who = new URLSearchParams(body).get("code");
      return new Response(JSON.stringify({ refresh_token: "r-" + who, scope: "https://www.googleapis.com/auth/drive.file", id_token: idToken(who + "@gmail.com") }));
    }
    if (url.includes("oauth2")) return new Response(JSON.stringify({ access_token: "a-" + new URLSearchParams(body).get("refresh_token").slice(2), expires_in: 3600 }));
    const who = String(init.headers.Authorization).slice(9);   // each account has its own files
    return (who === "two" ? drives.two.env.DRIVE_FETCH : first)(url, init);
  };
  const back = async (who, state) => finishConnect(w.env, new URL("https://x/api/drive/callback?code=" + who + "&state=" + state));
  const state = async () => new URL(await connectLink(w.env, "https://x")).searchParams.get("state");
  await assert.rejects(back("one", "1.bad"), /expired/);
  assert.equal(await back("one", await state()), "one@gmail.com");
  assert.ok(!w.kv.get("drive_accounts").includes("r-one"));   // token is not stored in the clear
  const old = (await extractPhotos(w.env, [{ id: 1, district: "Salem", sitePhoto: PHOTO }])).calls[0].sitePhoto;
  await back("two", await state());
  await extractPhotos(w.env, [{ id: 2, district: "Salem", sitePhoto: SHEET }]);
  assert.equal(drives.two.files.filter((f) => f.bytes).length, 1);
  const read = await readPhoto(w.env, old);
  assert.equal(Buffer.from(await new Response(read.body).arrayBuffer()).toString(), "hello photo");
  assert.deepEqual((await driveInfo(w.env)).earlier, ["one@gmail.com"]);
  await setCurrentAccount(w.env, "");
  await extractPhotos(w.env, [{ id: 3, district: "Salem", sitePhoto: "data:image/jpeg;base64,eno=" }]);
  assert.equal([...w.kv.keys()].filter((k) => k.startsWith("photo:")).length, 1);
});

test("the same picture on two tickets is filed in both ticket folders", async () => {
  const w = world();
  const second = { ...call, id: 8, ticketId: "10453" };
  const out = await extractPhotos(w.env, [call, second]);
  assert.equal(out.calls[0].sitePhoto, out.calls[1].sitePhoto);   // one reference
  assert.equal(names(w).filter((n) => n.includes("Ticket 10452")).length, 2);
  assert.equal(names(w).filter((n) => n.includes("Ticket 10453")).length, 2);
  await extractPhotos(w.env, [call, second]);
  assert.equal(names(w).length, 4);
});
