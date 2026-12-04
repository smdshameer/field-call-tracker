// ONE-TIME setup by the developer: gives the app its Google "client ID". After this the Reporting Head connects and
// changes Google accounts with the button in App settings > Photo storage.
//   node tools/connect-drive.mjs "C:/path/to/client_secret_....json"
// The JSON is a "Web application" OAuth client whose redirect address is <app address>/api/drive/callback.
import fs from "node:fs";
import path from "node:path";
import { spawn, execSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const CALLBACK = "https://field-call-tracker.smssiddiq2011.workers.dev/api/drive/callback";
const file = process.argv[2];
if (!file || !fs.existsSync(file)) { console.error("Give the path of the client_secret JSON file downloaded from Google Cloud."); process.exit(1); }
const client = JSON.parse(fs.readFileSync(file, "utf8")).web;
if (!client) { console.error('That is not a "Web application" client. Create one of that type.'); process.exit(1); }
if (!(client.redirect_uris || []).includes(CALLBACK)) { console.error("Add this redirect address to the client in Google Cloud, download the file again:\n" + CALLBACK); process.exit(1); }

const wrangler = path.join(execSync("npm root -g").toString().trim(), "wrangler", "bin", "wrangler.js");
for (const [name, value] of [["GOOGLE_CLIENT_ID", client.client_id], ["GOOGLE_CLIENT_SECRET", client.client_secret]]) {
  await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [wrangler, "secret", "put", name], { cwd: ROOT, stdio: ["pipe", "ignore", "inherit"] });
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error("Could not save " + name))));
    child.stdin.end(value);
  });
}
console.log("Done. Now open App settings > Photo storage and press Connect Google Drive.");
