// One-time: create the accounts on the live Worker (POST /api/admin/seed; refused once any account exists).
// Profiles come from the old built-in list (git commit f10b765); NO old password is reused (they were public and too short).
// You type the Reporting Head's password here; engineers get a random password and the head sets real ones
// in App Settings > Engineer accounts > New password.
//   node tools/seed-live-users.mjs https://field-call-tracker.smssiddiq2011.workers.dev
import { execSync } from "node:child_process";
import crypto from "node:crypto";
import readline from "node:readline";

const url = (process.argv[2] || "").replace(/\/$/, "");
if (!/^https:\/\//.test(url)) { console.error("Usage: node tools/seed-live-users.mjs <https://worker-url>"); process.exit(1); }

function ask(q, hidden = true) {
  return new Promise((ok) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    let muted = false;
    rl._writeToOutput = (s) => { if (!muted || !hidden) rl.output.write(s); };
    rl.question(q, (a) => { rl.close(); if (hidden) process.stdout.write(String.fromCharCode(10)); ok(a.trim()); });
    muted = true;   // the question is printed; everything typed from here is hidden
  });
}

const src = execSync("git show f10b765:js/auth.js", { encoding: "utf8", maxBuffer: 1 << 24 });
const m = src.match(/INITIAL_USERS\s*=\s*(\[[\s\S]*?\n\]);/);
if (!m) { console.error("Old account list not found."); process.exit(1); }
const old = Function('"use strict";return (' + m[1] + ")")();

const seedFile = new URL("../private/seed-secret.txt", import.meta.url);
const fs = await import("node:fs");
const seed = fs.existsSync(seedFile) ? fs.readFileSync(seedFile, "utf8").trim() : await ask("SEED_SECRET (the value you set with wrangler): ", true);
const headPw = await ask("New password for the Reporting Head (at least 8 characters): ", true);
if (headPw.length < 8) { console.error("Too short."); process.exit(1); }
if ((await ask("Type it again: ", true)) !== headPw) { console.error("The two passwords differ."); process.exit(1); }

const users = old.map(({ password, ...u }) => ({
  ...u,
  password: u.role === "REPORTING_HEAD" ? headPw : crypto.randomBytes(18).toString("base64url"),
}));

const res = await fetch(url + "/api/admin/seed", {
  method: "POST",
  headers: { "Content-Type": "application/json", "X-Seed-Secret": seed },
  body: JSON.stringify({ users }),
});
const data = await res.json().catch(() => ({}));
if (!res.ok) { console.error("Failed (" + res.status + "): " + (data.error || "")); process.exit(1); }
console.log("Created " + data.count + " accounts.");
for (const u of old) console.log("  " + u.role.padEnd(16) + (u.name || "").padEnd(26) + "login: " + (u.email || u.empId));
console.log("Sign in as the Reporting Head, then set each engineer's password in App Settings > Engineer accounts > New password.");
