// Shared by backup-data.mjs and restore-data.mjs: runs "wrangler kv key ..." on the app's storage.
import { execFile, execSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const WRANGLER = path.join(execSync("npm root -g").toString().trim(), "wrangler", "bin", "wrangler.js");
const where = process.argv.includes("--local") ? "--local" : "--remote";   // --local: wrangler's test storage on this computer

export const args = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : null; };
export const fileFor = (key) => encodeURIComponent(key);

/** Runs wrangler without a shell (key names are passed as they are). Returns text, or the exact bytes when raw. */
export function kv(command, raw = false) {
  return new Promise((resolve, reject) => {
    execFile(process.execPath, [WRANGLER, "kv", "key", ...command, "--binding", "CALLS_KV", where],
      { cwd: ROOT, maxBuffer: 64 * 1024 * 1024, encoding: raw ? "buffer" : "utf8" },
      (err, stdout, stderr) => (err ? reject(new Error(String(stderr || err.message))) : resolve(stdout)));
  });
}
