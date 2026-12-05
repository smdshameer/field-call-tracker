// Local test server with side-by-side comparison against the live site.
//   node tools/dev-server.mjs [liveUrl]
// - Rebuilds worker.js whenever index.html / js / css / server / public change
// - Serves the app on http://localhost:8787 with fake storage and TEST accounts (never real data)
// - http://localhost:8787/__compare shows LIVE | LOCAL side by side and reloads LOCAL after every rebuild
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const PORT = 8787;
const LIVE = process.argv[2] || "https://field-call-tracker.smssiddiq2011.workers.dev";
const root = process.cwd();

// ---- build + (re)load worker ----
let worker = null;
let buildId = 0;
async function rebuild(reason) {
  const t = Date.now();
  try {
    execFileSync(process.execPath, ["build_worker.mjs"], { cwd: root, stdio: "pipe" });
    // cache-bust the module so the new bundle is picked up
    worker = (await import(pathToFileURL(path.join(root, "worker.js")).href + "?b=" + ++buildId)).default;
    console.log(`[build #${buildId}] ${reason} -> ok in ${Date.now() - t} ms`);
    for (const c of clients) c.write("data: reload\n\n");
  } catch (e) {
    console.error(`[build] FAILED (${reason}):`, String(e.stderr || e.message).slice(0, 400));
  }
}

// ---- fake KV + test data ----
const store = new Map();
const KV = {
  async get(k, o) { const v = store.get(k); return v == null ? null : o && o.type === "json" ? JSON.parse(v) : v; },
  async put(k, v) { store.set(k, v); },
  async delete(k) { store.delete(k); },
  async list({ prefix = "" } = {}) { return { keys: [...store.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true }; },
};
const env = { ASSETS: { fetch: async () => new Response(fs.readFileSync(new URL("../public/data/schools.json", import.meta.url)), { headers: { "Content-Type": "application/json" } }) }, CALLS_KV: KV, AUTH_SECRET: "dev-only-secret-dev-only-secret!", SEED_SECRET: "dev-seed", AUTH_ENFORCE: "1", ALLOW_SIGNUP: "1", RESEND_API_KEY: "" };
const TEST_USERS = [
  { name: "Test Head", email: "head@test.local", empId: "1001", role: "REPORTING_HEAD", district: "HQ", password: "HeadPass#123" },
  { name: "Test Engineer", email: "eng@test.local", empId: "2002", contactNo: "9000000002", role: "FIELD_ENGINEER", district: "Nagapattinam", password: "EngPass#123" },
];

// TICKET_STORE=d1 node tools/dev-server.mjs: tickets in a throw-away D1 stand-in
if (process.env.TICKET_STORE === "d1") Object.assign(env, { TICKET_STORE: "d1", DB: (await import("../tests/d1-shim.mjs")).d1() });

// ---- live reload clients ----
const clients = new Set();

const comparePage = (live) => `<!doctype html><html><head><meta charset="utf-8"><title>Live vs Local</title>
<style>
 body{margin:0;font:13px system-ui;background:#0f172a;color:#e2e8f0;display:flex;flex-direction:column;height:100vh}
 header{display:flex;gap:.6rem;align-items:center;padding:.5rem .8rem;background:#1e293b;flex-wrap:wrap}
 button{background:#334155;color:#fff;border:0;border-radius:6px;padding:.35rem .7rem;cursor:pointer}
 button.on{background:#2563eb}
 main{flex:1;display:flex;gap:6px;padding:6px;min-height:0}
 section{flex:1;display:flex;flex-direction:column;min-width:0}
 h2{margin:0 0 4px;font-size:12px;letter-spacing:.06em;text-transform:uppercase}
 .wrap{flex:1;display:flex;justify-content:center;background:#020617;border-radius:8px;overflow:auto;min-height:0}
 iframe{border:0;background:#fff;height:100%;width:100%}
 .mobile iframe{width:390px}
 #st{margin-left:auto;opacity:.8}
</style></head><body>
<header>
 <strong>Side-by-side</strong>
 <button id="d" class="on">Desktop</button><button id="m">Mobile</button>
 <button id="r">Reload both</button>
 <button id="le">Local: sign in as Engineer</button><button id="lh">Local: sign in as Head</button>
 <span>Local test logins: <code>eng@test.local</code> / <code>EngPass#123</code> &middot; <code>head@test.local</code> / <code>HeadPass#123</code></span>
 <span id="st">connecting...</span>
</header>
<main id="main">
 <section><h2>Live (deployed)</h2><div class="wrap"><iframe allow="geolocation" id="live" src="${live}"></iframe></div></section>
 <section><h2>Local (this build)</h2><div class="wrap"><iframe allow="geolocation" id="local" src="/"></iframe></div></section>
</main>
<script>
 const $=id=>document.getElementById(id);
 $('d').onclick=()=>{$('main').classList.remove('mobile');$('d').className='on';$('m').className=''};
 $('m').onclick=()=>{$('main').classList.add('mobile');$('m').className='on';$('d').className=''};
 document.querySelectorAll('.wrap').forEach(w=>{});
 const sync=()=>document.querySelectorAll('.wrap').forEach(w=>w.classList.toggle('mobile',$('main').classList.contains('mobile')));
 $('d').addEventListener('click',sync);$('m').addEventListener('click',sync);
 const signIn=(u,p)=>async()=>{try{await $('local').contentWindow.authStore.login(u,p)}catch(e){$('st').textContent='login failed: '+e.message}};
 $('le').onclick=signIn('eng@test.local','EngPass#123');
 $('lh').onclick=signIn('head@test.local','HeadPass#123');
 $('r').onclick=()=>{$('live').src=$('live').src;$('local').src='/'};
 const es=new EventSource('/__events');
 es.onopen=()=>$('st').textContent='watching for builds';
 es.onmessage=()=>{$('local').src='/';$('st').textContent='local reloaded '+new Date().toLocaleTimeString()};
 es.onerror=()=>$('st').textContent='dev server disconnected';
</script></body></html>`;

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost:" + PORT);
  if (url.pathname === "/__compare") { res.writeHead(200, { "Content-Type": "text/html" }); return res.end(comparePage(LIVE)); }
  if (url.pathname === "/__events") {
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
    res.write("retry: 1000\n\n");
    clients.add(res);
    return req.on("close", () => clients.delete(res));
  }
  // optional: serve a folder of test files (set DEV_FILES_DIR) at /__files/<name> - dev only, e.g. Excel files to try the importer with
  if (process.env.DEV_FILES_DIR && url.pathname.startsWith("/__files/")) {
    const f = path.join(process.env.DEV_FILES_DIR, path.basename(decodeURIComponent(url.pathname)));
    if (fs.existsSync(f)) { res.writeHead(200, { "Content-Type": "application/octet-stream", "Access-Control-Allow-Origin": "*" }); return res.end(fs.readFileSync(f)); }
  }
  // static assets (school database)
  const file = path.join(root, "public", decodeURIComponent(url.pathname));
  if (file.startsWith(path.join(root, "public")) && fs.existsSync(file) && fs.statSync(file).isFile()) {
    res.writeHead(200, { "Content-Type": file.endsWith(".json") ? "application/json" : "application/octet-stream" });
    return res.end(fs.readFileSync(file));
  }
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const body = chunks.length ? Buffer.concat(chunks) : undefined;
  const r = new Request("http://localhost:" + PORT + req.url, { method: req.method, headers: req.headers, body: ["GET", "HEAD"].includes(req.method) ? undefined : body });
  const out = await worker.fetch(r, env, {});
  res.writeHead(out.status, Object.fromEntries(out.headers));
  res.end(Buffer.from(await out.arrayBuffer()));
});

await rebuild("startup");
server.listen(PORT, async () => {
  const seed = await fetch(`http://localhost:${PORT}/api/admin/seed`, { method: "POST", headers: { "X-Seed-Secret": "dev-seed", "Content-Type": "application/json" }, body: JSON.stringify({ users: TEST_USERS }) });
  // load the private AI directory (phone numbers) into the fake KV, if it has been built
  let aiNote = "AI directory: not built (run node tools/build-ai-directory.mjs)";
  const aiDir = path.join(root, "private", "ai-directory");
  if (fs.existsSync(path.join(aiDir, "_index.json"))) {
    const post = (body) => fetch(`http://localhost:${PORT}/api/admin/ai-directory`, { method: "POST", headers: { "X-Seed-Secret": "dev-seed", "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const index = JSON.parse(fs.readFileSync(path.join(aiDir, "_index.json"), "utf8"));
    let n = 0;
    for (const d of index) { const doc = JSON.parse(fs.readFileSync(path.join(aiDir, d.file), "utf8")); await post(doc); n += doc.data.length; }
    await post({ index });
    aiNote = "AI directory: " + n + " AIs loaded";
  }
  // same for the headmaster (HM) directory
  const hmDir = path.join(root, "private", "hm-directory");
  if (fs.existsSync(path.join(hmDir, "_index.json"))) {
    const post = (body) => fetch(`http://localhost:${PORT}/api/admin/hm-directory`, { method: "POST", headers: { "X-Seed-Secret": "dev-seed", "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const index = JSON.parse(fs.readFileSync(path.join(hmDir, "_index.json"), "utf8"));
    let n = 0;
    for (const d of index) { const doc = JSON.parse(fs.readFileSync(path.join(hmDir, d.file), "utf8")); await post(doc); n += doc.data.length; }
    await post({ index });
    aiNote += "\nHM directory: " + n + " headmasters loaded";
  }
  // try changes on a copy of real tickets: DEV_CALLS_FILE=private/backups/<file>.json
  if (process.env.DEV_CALLS_FILE) {
    const text = fs.readFileSync(process.env.DEV_CALLS_FILE, "utf8");
    await KV.put("central_db_v2", text.slice(text.indexOf("{")));
    console.log("Tickets loaded from " + process.env.DEV_CALLS_FILE);
  }
  console.log(`\nLocal build : http://localhost:${PORT}/\nSide-by-side: http://localhost:${PORT}/__compare   (live = ${LIVE})\nTest users seeded: ${seed.status === 200 ? "yes" : "no (" + seed.status + ")"}\n${aiNote}\n`);
});

// ---- watch sources ----
let timer = null;
for (const p of ["index.html", "js", "css", "server", "public"]) {
  const full = path.join(root, p);
  if (!fs.existsSync(full)) continue;
  fs.watch(full, { recursive: true }, (_e, f) => {
    if (f && /worker/.test(f)) return;
    if (p === "server") console.log("[note] server/ changed: restart this dev server to load it (Node caches imported modules)");
    clearTimeout(timer);
    timer = setTimeout(() => rebuild("changed " + (f || p)), 400);
  });
}
