// Set a new password for one live account (uses the seed secret in private/seed-secret.txt; also clears its lockout).
//   node tools/reset-live-password.mjs https://field-call-tracker.smssiddiq2011.workers.dev [login, default reportinghead@kssmart.co]
import fs from "node:fs";
import readline from "node:readline";

const url = (process.argv[2] || "").replace(/\/$/, "");
const login = process.argv.slice(3).find(a => !a.startsWith("--")) || "reportinghead@kssmart.co";
if (!/^https:\/\//.test(url)) { console.error("Usage: node tools/reset-live-password.mjs <https://worker-url> [login]"); process.exit(1); }
const seedFile = new URL("../private/seed-secret.txt", import.meta.url);
if (!fs.existsSync(seedFile)) { console.error("private/seed-secret.txt not found."); process.exit(1); }
const seed = fs.readFileSync(seedFile, "utf8").trim();

function ask(q, hidden = true) {
  return new Promise((ok) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    let muted = false;
    rl._writeToOutput = (s) => { if (!muted || !hidden) rl.output.write(s); };
    rl.question(q, (a) => { rl.close(); if (hidden) process.stdout.write(String.fromCharCode(10)); ok(a.trim()); });
    muted = true;   // the question is printed; everything typed from here is hidden
  });
}

console.log("Account: " + login);
const show = process.argv.includes("--show");   // show the password while typing (no typing mistakes); the screen is cleared after
const pw = await ask("New password (at least 8 characters" + (show ? "" : ", nothing shows while you type") + "): ", !show);
if (pw.length < 8) { console.error("Too short."); process.exit(1); }
if (!show && (await ask("Type it again: ")) !== pw) { console.error("The two passwords differ."); process.exit(1); }
if (show) process.stdout.write("\x1b[2J\x1b[3J\x1b[H");

const res = await fetch(url + "/api/admin/set-password", {
  method: "POST",
  headers: { "Content-Type": "application/json", "X-Seed-Secret": seed },
  body: JSON.stringify({ identifier: login, password: pw }),
});
const data = await res.json().catch(() => ({}));
if (!res.ok) { console.error("Failed (" + res.status + "): " + (data.error || "")); process.exit(1); }
console.log("Password changed for " + data.name + ". Sign in with " + login + " and this password.");
