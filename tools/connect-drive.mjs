// Connects the app to your Google Drive. Run it yourself: you sign in to Google in your own browser.
//   node tools/connect-drive.mjs "C:/path/to/client_secret_....json"
// The JSON file is the "Desktop app" OAuth client downloaded from Google Cloud. The sign-in only lets the app see
// files the app itself creates (drive.file). The three values go straight into Cloudflare Worker secrets; nothing
// is printed or saved on this computer.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import crypto from "node:crypto";
import { spawn, execSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const file = process.argv[2];
if (!file || !fs.existsSync(file)) { console.error("Give the path of the client_secret JSON file downloaded from Google Cloud."); process.exit(1); }
const json = JSON.parse(fs.readFileSync(file, "utf8"));
const client = json.installed;
if (!client) { console.error("That is not a \"Desktop app\" client. Create one of type Desktop app."); process.exit(1); }

const state = crypto.randomBytes(16).toString("hex");
const verifier = crypto.randomBytes(48).toString("base64url");
let redirect = "";

const putSecret = (name, value) => new Promise((resolve, reject) => {
  const wrangler = path.join(execSync("npm root -g").toString().trim(), "wrangler", "bin", "wrangler.js");
  const child = spawn(process.execPath, [wrangler, "secret", "put", name], { cwd: ROOT, stdio: ["pipe", "ignore", "inherit"] });
  child.on("close", (code) => (code === 0 ? resolve() : reject(new Error("Could not save " + name))));
  child.stdin.end(value);
});

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, redirect);
  if (url.searchParams.get("state") !== state) { res.writeHead(404).end(); return; }
  const done = (text, code) => { res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" }).end(text); server.close(); process.exitCode = code; };
  try {
    const code = url.searchParams.get("code");
    if (!code) throw new Error("Google did not give permission: " + url.searchParams.get("error"));
    const answer = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      body: new URLSearchParams({ code, client_id: client.client_id, client_secret: client.client_secret, redirect_uri: redirect, grant_type: "authorization_code", code_verifier: verifier })
    });
    const data = await answer.json();
    if (!data.refresh_token) throw new Error("No lasting token received: " + (data.error || answer.status));
    console.log("Signed in. Saving to Cloudflare...");
    await putSecret("GOOGLE_CLIENT_ID", client.client_id);
    await putSecret("GOOGLE_CLIENT_SECRET", client.client_secret);
    await putSecret("GOOGLE_REFRESH_TOKEN", data.refresh_token);
    console.log("Done. Google Drive is connected. Check App settings > Photo storage.");
    done("Connected. You can close this page.", 0);
  } catch (e) {
    console.error(e.message);
    done("Not connected: " + e.message, 1);
  }
});
server.listen(0, "127.0.0.1", () => {
  redirect = "http://127.0.0.1:" + server.address().port;
  const link = "https://accounts.google.com/o/oauth2/v2/auth?" + new URLSearchParams({
    client_id: client.client_id, redirect_uri: redirect, response_type: "code", scope: "https://www.googleapis.com/auth/drive.file",
    access_type: "offline", prompt: "consent", state, code_challenge: crypto.createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256"
  });
  console.log("\nOpen this link in your browser and allow access:\n\n" + link + "\n\nWaiting...");
});
