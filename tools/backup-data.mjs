// Full copy of the live data on this computer, photos included. The daily backups inside Cloudflare sit next to
// the live data, so this is the copy that survives losing the Cloudflare account or its storage.
//   node tools/backup-data.mjs [--copy-to "E:/FieldCallBackups"] [--local]
// Writes private/backups/full-<date-time>/ (git-ignored). It holds phone numbers and accounts: keep it private.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { kv, args, fileFor, ROOT } from "./kv-cli.mjs";

const SKIP = /^(backup:|backup_index$|rl:|otp:|liveloc:)/;   // Cloudflare's own copies and short-lived entries
const sha = (text) => crypto.createHash("sha256").update(text).digest("hex");

const base = path.join(ROOT, "private", "backups");
const stamp = new Date().toLocaleString("sv-SE").replace(/[: ]/g, "-");
const folder = path.join(base, "full-" + stamp);
const earlier = fs.existsSync(base) ? fs.readdirSync(base).filter((d) => d.startsWith("full-") && fs.existsSync(path.join(base, d, "index.json"))).sort().pop() : null;
fs.mkdirSync(folder, { recursive: true });

const keys = JSON.parse(await kv(["list"])).map((k) => k.name).filter((n) => !SKIP.test(n));
console.log("Copying " + keys.length + " entries...");
const index = {}, failed = [];
let next = 0;
async function worker() {
  while (next < keys.length) {
    const key = keys[next++], name = fileFor(key), target = path.join(folder, name);
    try {
      // a photo never changes, so one already downloaded is copied instead of fetched again
      const old = key.startsWith("photo:") && earlier ? path.join(base, earlier, name) : null;
      const value = old && fs.existsSync(old) ? fs.readFileSync(old) : await kv(["get", key], true);
      fs.writeFileSync(target, value);
      if (key.startsWith("photo:") && "photo:" + sha(value) !== key) throw new Error("damaged copy");
      index[key] = { file: name, bytes: value.length, sha256: sha(value) };
    } catch (e) {
      failed.push(key + " (" + String(e.message).split("\n")[0] + ")");
    }
  }
}
await Promise.all([worker(), worker(), worker(), worker()]);

const URL_ = args("--url") || "https://field-call-tracker.smssiddiq2011.workers.dev";
// (a site without this route answers with the page itself, which means KV)
// when the live site keeps tickets in D1, the KV entries are old: take them from the site instead
const secretFile = path.join(ROOT, "private", "seed-secret.txt");
if ((!process.argv.includes("--local") || args("--url")) && fs.existsSync(secretFile)) {
  try {
    const res = await fetch(URL_ + "/api/admin/tickets", { headers: { "X-Seed-Secret": fs.readFileSync(secretFile, "utf8").trim() } });
    const json = (res.headers.get("content-type") || "").includes("json");
    if (!res.ok && res.status !== 404) throw new Error("the site answered " + res.status);
    const data = res.ok && json ? await res.json() : {};
    for (const [key, value] of Object.entries((data.store === "d1" && data.entries) || {})) {
      fs.writeFileSync(path.join(folder, fileFor(key)), value);
      index[key] = { file: fileFor(key), bytes: Buffer.byteLength(value), sha256: sha(value) };
    }
  } catch (e) {
    failed.push("tickets from the site (" + e.message + ")");
  }
}

// check the copy is complete: the ticket list reads, and every photo it mentions is here
let tickets = 0, missingPhotos = 0;
const LIVE = args("--url") || "https://field-call-tracker.smssiddiq2011.workers.dev";
async function fromDrive(ref) {
  const name = fileFor(ref), target = path.join(folder, name);
  const old = earlier ? path.join(base, earlier, name) : null;
  let value = old && fs.existsSync(old) ? fs.readFileSync(old) : null;
  if (!value) {
    if (process.argv.includes("--local") && !args("--url")) throw new Error("practice run: not fetched from the live site");
    const secret = fs.readFileSync(path.join(ROOT, "private", "seed-secret.txt"), "utf8").trim();
    const res = await fetch(LIVE + "/api/admin/photo/" + ref.slice(6), { headers: { "X-Seed-Secret": secret } });
    if (!res.ok) throw new Error("photo " + res.status);
    const bytes = Buffer.from(await res.arrayBuffer());
    value = Buffer.from("data:" + res.headers.get("x-photo-type") + ";base64," + bytes.toString("base64"));
  }
  if ("photo:" + sha(value) !== ref) throw new Error("damaged copy");
  fs.writeFileSync(target, value);
  index[ref] = { file: name, bytes: value.length, sha256: sha(value) };
}
if (index.central_db_v2) {
  const db = JSON.parse(fs.readFileSync(path.join(folder, index.central_db_v2.file), "utf8"));
  tickets = db.calls.length;
  const refs = new Set(JSON.stringify(db.calls).match(/photo:[0-9a-f]{64}/g) || []);
  for (const ref of [...refs].filter((r) => !index[r])) {
    try { await fromDrive(ref); } catch (e) { missingPhotos++; }
  }
}
const photos = Object.keys(index).filter((k) => k.startsWith("photo:")).length;
const ok = !failed.length && !missingPhotos && !!index.central_db_v2;
if (ok) fs.writeFileSync(path.join(folder, "index.json"), JSON.stringify(index, null, 1));

console.log("\nTickets: " + tickets + "   Photos: " + photos + "   Entries: " + Object.keys(index).length);
if (!ok) {
  console.error("BACKUP IS NOT COMPLETE. " + (index.central_db_v2 ? "" : "No ticket list. ") + (missingPhotos ? missingPhotos + " photo(s) missing. " : "") + failed.join("; "));
  process.exit(1);
}
console.log("Saved and checked: " + folder);
const dest = args("--copy-to");
if (dest) {
  fs.cpSync(folder, path.join(dest, path.basename(folder)), { recursive: true });
  console.log("Second copy: " + path.join(dest, path.basename(folder)));
}
