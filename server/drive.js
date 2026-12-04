// Photos in the Reporting Head's Google Drive:
//   Field Call Photos / date / district / Ticket <no> - school / "HM Report" and "Completion Photos"
// Needs the Worker secrets GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET once (tools/connect-drive.mjs); after that the
// Reporting Head connects or changes the Google account with a button. Tokens are stored encrypted in KV drive_accounts.
// Earlier accounts are remembered so their photos still open. Without an account, or when Drive fails, photos stay in KV.
// Free-plan rules: no KV write per photo (files are found again by a hash tag), and at most 50 outside requests a run.
// The drive.file permission lets the app see only the files it made itself.
import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";

const API = "https://www.googleapis.com/drive/v3/files";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,size,md5Checksum";
const FOLDER = "application/vnd.google-apps.folder";
const ROOT_NAME = "Field Call Photos";
const MAX_UPLOAD = 5 * 1024 * 1024;   // Google's limit for a one-request upload
// where a photo goes inside its ticket folder: label "HM-report" or "photo-N"
const slot = (label) => (label === "HM-report" ? { folder: "HM Report", name: "HM Report" } : { folder: "Completion Photos", name: label.replace("photo-", "Photo ") });

export const driveAppReady = (env) => !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);

// ---------- connected accounts ----------
const ACCOUNTS = "drive_accounts";   // { current: email | "", list: [{ email, token (encrypted), at }] }
const b64 = (bytes) => Buffer.from(bytes).toString("base64url");
const secretKey = async (env) => crypto.subtle.importKey("raw", await crypto.subtle.digest("SHA-256", new TextEncoder().encode("drive:" + env.AUTH_SECRET)), "AES-GCM", false, ["encrypt", "decrypt"]);
async function seal(env, text) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return b64(iv) + "." + b64(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await secretKey(env), new TextEncoder().encode(text)));
}
async function unseal(env, sealed) {
  const [iv, data] = sealed.split(".").map((p) => Buffer.from(p, "base64url"));
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv }, await secretKey(env), data));
}
const readAccounts = async (env) => (await env.CALLS_KV.get(ACCOUNTS, { type: "json" })) || { current: "", list: [] };

export async function driveInfo(env) {
  const a = await readAccounts(env);
  return { ready: driveAppReady(env), email: a.current, earlier: a.list.map((x) => x.email).filter((e) => e !== a.current) };
}

/** Where new photos go from now on ("" = nowhere: keep them in Cloudflare). Old accounts stay readable. */
export async function setCurrentAccount(env, email, refreshToken) {
  const a = await readAccounts(env);
  if (refreshToken) {
    a.list = [{ email, token: await seal(env, refreshToken), at: Date.now() }, ...a.list.filter((x) => x.email !== email)];
  }
  a.current = email;
  await env.CALLS_KV.put(ACCOUNTS, JSON.stringify(a));
  await env.CALLS_KV.delete("drive_status");
}

// ---------- Google's sign-in page ----------
const sign = async (env, text) => {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(env.AUTH_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode("drive-connect:" + text)));
};

export async function connectLink(env, origin, hint) {
  const until = String(Date.now() + 10 * 60 * 1000);
  return "https://accounts.google.com/o/oauth2/v2/auth?" + new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID, redirect_uri: origin + "/api/drive/callback", response_type: "code",
    scope: "openid email https://www.googleapis.com/auth/drive.file", access_type: "offline", prompt: "consent select_account",
    state: until + "." + (await sign(env, until)), ...(hint ? { login_hint: hint } : {})
  });
}

/** Google sends the person back here. Returns the connected email, or throws with a readable reason. */
export async function finishConnect(env, url) {
  const [until, mac] = String(url.searchParams.get("state") || "").split(".");
  if (!(Number(until) > Date.now()) || mac !== (await sign(env, until))) throw new Error("This sign-in link has expired. Press Connect again.");
  const code = url.searchParams.get("code");
  if (!code) throw new Error("Google did not give permission.");
  const send = env.DRIVE_FETCH || ((u, init) => fetch(u, init));
  const res = await send("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, redirect_uri: url.origin + "/api/drive/callback", grant_type: "authorization_code" }).toString()
  });
  const data = await res.json().catch(() => ({}));
  if (!data.refresh_token) throw new Error("Google did not complete the sign-in (" + (data.error || res.status) + ").");
  if (!String(data.scope || "").includes("drive.file")) throw new Error("Permission for Google Drive was not ticked. Press Connect again and allow it.");
  let email = "";
  try { email = JSON.parse(Buffer.from(String(data.id_token).split(".")[1], "base64url").toString()).email || ""; } catch (e) {}
  if (!email) throw new Error("Google did not say which account this is.");
  await setCurrentAccount(env, email, data.refresh_token);
  return email;
}
const md5 = (bytes) => createHash("md5").update(bytes).digest("hex");
const tag = (text) => createHash("sha1").update(text).digest("hex");
const clean = (v, n) => String(v || "").replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);

/** Today in India (the Worker's clock is UTC). */
export const indiaDate = (now = Date.now()) => new Date(now + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

/** Folder path and file-name prefix for one ticket's photos. */
export function ticketPlace(call, now = Date.now()) {
  const closed = call.status === "Completed" && /^\d{4}-\d{2}-\d{2}$/.test(call.dateClosed || "") ? call.dateClosed : "";
  const date = closed || indiaDate(now);
  const number = clean(call.ticketId, 30) || "App-" + call.id;
  return {
    number,
    folders: [ROOT_NAME, date, clean(call.district, 40) || "No district", ["Ticket " + number, clean(call.schoolName, 60)].filter(Boolean).join(" - ")]
  };
}

const folderIds = new Map();   // memory of this Worker instance only
const tokens = new Map();
export function forgetDriveMemory() { folderIds.clear(); tokens.clear(); }

/**
 * One run's connection to Drive, or null when no account was ever connected. `budget` keeps within the free plan's
 * outside requests. New photos go to the current account; reading looks in the earlier ones too.
 */
export async function openDrive(env, budget = 40) {
  if (!driveAppReady(env)) return null;
  const a = await readAccounts(env);
  const list = [];
  for (const x of [...a.list].sort((p, q) => (q.email === a.current) - (p.email === a.current))) {
    try { list.push({ email: x.email, refresh: await unseal(env, x.token) }); } catch (e) { /* AUTH_SECRET changed: connect again */ }
  }
  if (env.GOOGLE_REFRESH_TOKEN) list.push({ email: "", refresh: env.GOOGLE_REFRESH_TOKEN });
  if (!list.length) return null;
  const writer = list.find((x) => x.email === a.current) || (env.GOOGLE_REFRESH_TOKEN && !a.list.length ? list[0] : null);
  const send = env.DRIVE_FETCH || ((url, init) => fetch(url, init));
  let used = 0;
  async function call(account, url, init = {}) {
    if (++used > budget) throw new Error("Too many photos in one save: the rest will be moved later");
    let token = tokens.get(account.refresh);
    if (!token || Date.now() > token.until) {
      used++;
      const res = await send("https://oauth2.googleapis.com/token", {
        method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, refresh_token: account.refresh, grant_type: "refresh_token" }).toString()
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.access_token) throw new Error("Google sign-in failed: " + (data.error || res.status) + ". Connect Drive again.");
      token = { value: data.access_token, until: Date.now() + ((data.expires_in || 3600) - 120) * 1000 };
      tokens.set(account.refresh, token);
    }
    const res = await send(url, { ...init, headers: { ...(init.headers || {}), Authorization: "Bearer " + token.value } });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error("Google Drive: " + ((data.error && data.error.message) || res.status));
    }
    return res;
  }
  const search = async (account, q) => (await (await call(account, API + "?fields=files(id,size,md5Checksum,mimeType)&pageSize=1&q=" + encodeURIComponent(q + " and trashed=false"))).json()).files[0] || null;
  const byTag = (account, key, value) => search(account, "appProperties has { key='" + key + "' and value='" + value + "' }");

  async function folder(path) {
    const id = tag(path.join("/")), memo = writer.refresh + id;
    if (folderIds.has(memo)) return folderIds.get(memo);
    let found = await byTag(writer, "path", id);
    if (!found) {
      const parent = path.length > 1 ? await folder(path.slice(0, -1)) : null;
      const res = await call(writer, API + "?fields=id", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: path[path.length - 1], mimeType: FOLDER, appProperties: { path: id }, ...(parent ? { parents: [parent] } : {}) })
      });
      found = await res.json();
    }
    folderIds.set(memo, found.id);
    return found.id;
  }

  const extension = (mime) => (mime === "application/pdf" ? "pdf" : (mime.split("/")[1] || "bin").replace("jpeg", "jpg"));
  const inFolder = (hash, parent) => search(writer, "appProperties has { key='sha256' and value='" + hash + "' } and '" + parent + "' in parents");
  // a picture is "already there" only within the same folder: every ticket folder holds all its own photos
  const folderFor = (place, label) => folder([...place.folders, slot(label).folder]);

  /** Upload one data URL and check that Drive holds exactly these bytes. */
  async function upload(hash, data, parent, label) {
    const m = /^data:([^;,]*)[^,]*;base64,/.exec(data);
    if (!m) throw new Error("Not a photo");
    const mime = m[1] || "application/octet-stream";
    const bytes = Buffer.from(data.slice(m[0].length), "base64");
    if (bytes.length > MAX_UPLOAD) throw new Error("File too large for Drive upload");
    let file = await inFolder(hash, parent);   // a save that is sent again must not upload twice
    if (!file) {
      const meta = { name: slot(label).name + "." + extension(mime), mimeType: mime, parents: [parent], appProperties: { sha256: hash } };
      const b = "fct" + hash.slice(0, 24);
      const body = Buffer.concat([
        Buffer.from("--" + b + "\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n" + JSON.stringify(meta) + "\r\n--" + b + "\r\nContent-Type: " + mime + "\r\n\r\n"),
        bytes, Buffer.from("\r\n--" + b + "--")
      ]);
      file = await (await call(writer, UPLOAD, { method: "POST", headers: { "Content-Type": "multipart/related; boundary=" + b }, body })).json();
    }
    if (Number(file.size) !== bytes.length || file.md5Checksum !== md5(bytes)) throw new Error("Google Drive copy does not match the photo");
    return file.id;
  }

  return {
    canSave: !!writer,
    /** Stores one photo in its ticket folder. `hash` is the one in the ticket's reference. */
    async put(hash, data, place, label) {
      if (!writer) throw new Error("No Google Drive account is chosen");
      return upload(hash, data, await folderFor(place, label), label);
    },
    /** Make sure the ticket folder has this photo: already there, else uploaded from `getData()`, else copied within Drive. */
    async file(hash, place, label, getData) {
      if (!writer) throw new Error("No Google Drive account is chosen");
      const parent = await folderFor(place, label);
      const there = await inFolder(hash, parent);
      if (there) return there.id;
      const data = await getData();
      if (data) return upload(hash, data, parent, label);
      const other = await byTag(writer, "sha256", hash);
      if (!other) throw new Error("Photo does not match any file in this Google account");
      const res = await call(writer, API + "/" + other.id + "/copy?fields=id", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: slot(label).name + "." + extension(other.mimeType || "image/jpeg"), parents: [parent], appProperties: { sha256: hash } })
      });
      return (await res.json()).id;
    },
    /** The stored file as a streaming response, or null. */
    async get(hash) {
      let problem = null;
      for (const account of list) {
        try {
          const file = await byTag(account, "sha256", hash);
          if (!file) continue;
          const res = await call(account, API + "/" + file.id + "?alt=media");
          return { type: file.mimeType || "application/octet-stream", body: res.body };
        } catch (e) { problem = e; }
      }
      if (problem) throw problem;
      return null;
    }
  };
}

/** Remember the last problem so the Reporting Head can see it. Written at most once an hour (KV writes are limited). */
export async function noteDriveError(env, message) {
  try {
    const old = await env.CALLS_KV.get("drive_status", { type: "json" });
    if (old && Date.now() - old.at < 60 * 60 * 1000) return;
    await env.CALLS_KV.put("drive_status", JSON.stringify({ error: String(message).slice(0, 200), at: Date.now() }));
  } catch (e) { /* only a note */ }
}
