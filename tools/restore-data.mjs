// Puts entries from a computer backup (tools/backup-data.mjs) back into storage. It OVERWRITES what is there.
//   node tools/restore-data.mjs <backup folder>                        shows what would be written, writes nothing
//   node tools/restore-data.mjs <backup folder> --only photo: --yes    writes the entries whose name starts with "photo:"
//   node tools/restore-data.mjs <backup folder> --yes                  writes everything
// Run backup-data.mjs first, so today's data can be brought back if the restore was a mistake.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { kv, args, ROOT } from "./kv-cli.mjs";

const folder = process.argv[2];
if (!folder || !fs.existsSync(path.join(folder, "index.json"))) {
  console.error("Give a complete backup folder (one with index.json).");
  process.exit(1);
}
const index = JSON.parse(fs.readFileSync(path.join(folder, "index.json"), "utf8"));
const only = args("--only") || "";
// photos first, the ticket list last: a list must never point at photos that are not there yet
const order = (k) => (k.startsWith("photo:") ? 0 : k === "central_db_v2" ? 2 : 1);
const keys = Object.keys(index).filter((k) => k.startsWith(only)).sort((a, b) => order(a) - order(b));

for (const key of keys) {
  const value = fs.readFileSync(path.join(folder, index[key].file));
  if (crypto.createHash("sha256").update(value).digest("hex") !== index[key].sha256) {
    console.error("The file for " + key + " has changed since the backup. Nothing more was written.");
    process.exit(1);
  }
}
if (!process.argv.includes("--yes")) {
  console.log(keys.length + " entries would be written. Add --yes to do it.");
  console.log([...new Set(keys.map((k) => k.split(":")[0]))].join(", "));
  process.exit(0);
}

// tickets kept in D1 are restored through the site, not into the old KV entry
const site = args("--url") || "https://field-call-tracker.smssiddiq2011.workers.dev";
let d1 = false, headers;
if (keys.includes("central_db_v2") && (!process.argv.includes("--local") || args("--url")) && fs.existsSync(path.join(ROOT, "private", "seed-secret.txt"))) {
  headers = { "X-Seed-Secret": fs.readFileSync(path.join(ROOT, "private", "seed-secret.txt"), "utf8").trim() };
  const res = await fetch(site + "/api/admin/tickets", { headers });
  if (!res.ok && res.status !== 404) { console.error("Could not ask the site where tickets are kept (" + res.status + "). Nothing was written."); process.exit(1); }
  d1 = res.ok && (res.headers.get("content-type") || "").includes("json") && (await res.json()).store === "d1";
}

for (const key of keys) {
  if (d1 && key === "activity_v1") continue;
  if (d1 && (key === "central_db_v2" || key === "ticket_owners_v1")) {
    if (key === "ticket_owners_v1" && keys.includes("central_db_v2")) continue;   // sent with the tickets
    if (key === "central_db_v2") {
      const read = (k) => JSON.parse(fs.readFileSync(path.join(folder, index[k].file), "utf8"));
      const body = JSON.stringify({ calls: read(key).calls, owners: keys.includes("ticket_owners_v1") ? read("ticket_owners_v1") : undefined });
      const res = await fetch(site + "/api/admin/tickets", { method: "POST", headers, body });
      if (!res.ok) { console.error("The tickets were not restored (" + res.status + ")."); process.exit(1); }
      console.log("restored tickets and owners");
      continue;
    }
  }
  let file = path.join(folder, index[key].file);
  if (key === "central_db_v2") {
    // a higher version number makes every phone fetch the restored list
    const saved = JSON.parse(fs.readFileSync(file, "utf8"));
    let now = 0;
    try { const text = await kv(["get", key]); now = JSON.parse(text).version || 0; } catch (e) { /* nothing stored yet */ }
    saved.version = Math.max(saved.version || 0, now) + 1;
    saved.updatedAt = Date.now();
    file = path.join(os.tmpdir(), "restore-central-db.json");
    fs.writeFileSync(file, JSON.stringify(saved));
  }
  await kv(["put", key, "--path", file]);
  if (key === "central_db_v2") fs.rmSync(file);
  console.log("restored " + key);
}
console.log("\nDone: " + keys.length + " entries.");
