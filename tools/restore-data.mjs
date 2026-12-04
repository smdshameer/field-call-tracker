// Puts entries from a computer backup (tools/backup-data.mjs) back into storage. It OVERWRITES what is there.
//   node tools/restore-data.mjs <backup folder>                        shows what would be written, writes nothing
//   node tools/restore-data.mjs <backup folder> --only photo: --yes    writes the entries whose name starts with "photo:"
//   node tools/restore-data.mjs <backup folder> --yes                  writes everything
// Run backup-data.mjs first, so today's data can be brought back if the restore was a mistake.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { kv, args } from "./kv-cli.mjs";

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

for (const key of keys) {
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
