// Photos in the Reporting Head's Google Drive, filed by date, district and ticket.
// Switched on only when the Worker secrets GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and GOOGLE_REFRESH_TOKEN exist
// (tools/connect-drive.mjs). Without them, or whenever Drive fails, photos stay in KV exactly as before.
// Free-plan rules: no KV write per photo (files are found again by a hash tag), and at most 50 outside requests a run.
// The drive.file permission lets the app see only the files it made itself.
import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";

const API = "https://www.googleapis.com/drive/v3/files";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,size,md5Checksum";
const FOLDER = "application/vnd.google-apps.folder";
const ROOT_NAME = "Field Call Photos";
const MAX_UPLOAD = 5 * 1024 * 1024;   // Google's limit for a one-request upload
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export const driveConfigured = (env) => !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.GOOGLE_REFRESH_TOKEN);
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
  const [year, month] = date.split("-");
  return {
    number,
    folders: [ROOT_NAME, year, month + " " + MONTHS[Number(month) - 1], date, clean(call.district, 40) || "No district",
      ["Ticket " + number, clean(call.udise, 11), clean(call.schoolName, 60)].filter(Boolean).join(" - ")]
  };
}

const folderIds = new Map();   // memory of this Worker instance only
let token = { for: "", value: "", until: 0 };
export function forgetDriveMemory() { folderIds.clear(); token = { for: "", value: "", until: 0 }; }

/** One run's connection to Drive. `budget` keeps within the free plan's outside requests. */
export function openDrive(env, budget = 40) {
  const send = env.DRIVE_FETCH || ((url, init) => fetch(url, init));
  let used = 0;
  async function call(url, init = {}) {
    if (++used > budget) throw new Error("Too many photos in one save: the rest will be moved later");
    if (token.for !== env.GOOGLE_REFRESH_TOKEN || Date.now() > token.until) {
      used++;
      const res = await send("https://oauth2.googleapis.com/token", {
        method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, refresh_token: env.GOOGLE_REFRESH_TOKEN, grant_type: "refresh_token" }).toString()
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.access_token) throw new Error("Google sign-in failed: " + (data.error || res.status) + ". Connect Drive again.");
      token = { for: env.GOOGLE_REFRESH_TOKEN, value: data.access_token, until: Date.now() + ((data.expires_in || 3600) - 120) * 1000 };
    }
    const res = await send(url, { ...init, headers: { ...(init.headers || {}), Authorization: "Bearer " + token.value } });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error("Google Drive: " + ((data.error && data.error.message) || res.status));
    }
    return res;
  }
  const search = async (q) => (await (await call(API + "?fields=files(id,size,md5Checksum,mimeType)&pageSize=1&q=" + encodeURIComponent(q + " and trashed=false"))).json()).files[0] || null;
  const byTag = (key, value) => search("appProperties has { key='" + key + "' and value='" + value + "' }");

  async function folder(path) {
    const id = tag(path.join("/"));
    if (folderIds.has(id)) return folderIds.get(id);
    let found = await byTag("path", id);
    if (!found) {
      const parent = path.length > 1 ? await folder(path.slice(0, -1)) : null;
      const res = await call(API + "?fields=id", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: path[path.length - 1], mimeType: FOLDER, appProperties: { path: id }, ...(parent ? { parents: [parent] } : {}) })
      });
      found = await res.json();
    }
    folderIds.set(id, found.id);
    return found.id;
  }

  return {
    find: (hash) => byTag("sha256", hash),
    /** Stores one photo and checks that Drive holds exactly these bytes. `hash` is the one in the ticket's reference. */
    async put(hash, data, place, label) {
      const m = /^data:([^;,]*)[^,]*;base64,/.exec(data);
      if (!m) throw new Error("Not a photo");
      const mime = m[1] || "application/octet-stream";
      const bytes = Buffer.from(data.slice(m[0].length), "base64");
      if (bytes.length > MAX_UPLOAD) throw new Error("File too large for Drive upload");
      let file = await byTag("sha256", hash);   // a save that is sent again must not upload twice
      if (!file) {
        const parent = await folder(place.folders);
        const ext = mime === "application/pdf" ? "pdf" : (mime.split("/")[1] || "bin").replace("jpeg", "jpg");
        const meta = { name: clean(place.number + "_" + label, 80) + "." + ext, mimeType: mime, parents: [parent], appProperties: { sha256: hash } };
        const b = "fct" + hash.slice(0, 24);
        const body = Buffer.concat([
          Buffer.from("--" + b + "\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n" + JSON.stringify(meta) + "\r\n--" + b + "\r\nContent-Type: " + mime + "\r\n\r\n"),
          bytes, Buffer.from("\r\n--" + b + "--")
        ]);
        file = await (await call(UPLOAD, { method: "POST", headers: { "Content-Type": "multipart/related; boundary=" + b }, body })).json();
      }
      if (Number(file.size) !== bytes.length || file.md5Checksum !== md5(bytes)) throw new Error("Google Drive copy does not match the photo");
      return file.id;
    },
    /** The stored file as a streaming response, or null. */
    async get(hash) {
      const file = await byTag("sha256", hash);
      if (!file) return null;
      const res = await call(API + "/" + file.id + "?alt=media");
      return { type: file.mimeType || "application/octet-stream", body: res.body };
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
