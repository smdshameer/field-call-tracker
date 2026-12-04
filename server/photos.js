// Site photos and HM sheets live outside the ticket list (one phone photo is several MB).
// A ticket field holds "photo:<sha-256 of the data URL>". The photo itself is in Google Drive when it is connected
// (server/drive.js), otherwise, or when Drive fails, under the KV key of the same name.
// Photos are never changed or deleted, so older backups keep pointing at real photos.
import { Buffer } from "node:buffer";
import { openDrive, ticketPlace, noteDriveError } from "./drive.js";

const REF = /^photo:[0-9a-f]{64}$/;
const isData = (v) => typeof v === "string" && v.startsWith("data:");
const FIELDS = ["hmSignedSheet", "sitePhoto"];

export const photoRefs = (call) => [...FIELDS.map((f) => call[f]), ...(Array.isArray(call.sitePhotos) ? call.sitePhotos : [])].filter((v) => REF.test(v));
const hasData = (c) => !!c && (FIELDS.some((f) => isData(c[f])) || (Array.isArray(c.sitePhotos) && c.sitePhotos.some(isData)));

/**
 * Replace every inline photo in the list with a reference. Returns { calls, extracted, done }.
 * `done` (data URL -> reference) from an earlier pass means those photos are already stored.
 */
export async function extractPhotos(env, calls, done = new Map()) {
  let extracted = 0;
  let drive = null, opened = false;
  const connect = async () => { if (!opened) { opened = true; const d = await openDrive(env); drive = d && d.canSave ? d : null; } };
  const store = async (data, call, label) => {
    if (!isData(data)) return data;
    let ref = done.get(data);
    if (!ref) {
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(data));
      const hash = Buffer.from(digest).toString("hex");
      ref = "photo:" + hash;
      let inDrive = false;
      await connect();
      if (drive) {
        try { await drive.put(hash, data, ticketPlace(call), label); inDrive = true; }
        catch (e) { await noteDriveError(env, e.message); }
      }
      if (!inDrive) await env.CALLS_KV.put(ref, data);   // stored before the list stops carrying it
      done.set(data, ref);
    }
    extracted++;
    return ref;
  };
  const out = [];
  for (const c of calls) {
    if (!hasData(c)) { out.push(c); continue; }
    const next = { ...c };
    // the numbered photos first, so a picture held in two fields is filed as photo-N
    if (Array.isArray(c.sitePhotos)) {
      next.sitePhotos = [];
      for (const [i, v] of c.sitePhotos.entries()) next.sitePhotos.push(await store(v, c, "photo-" + (i + 1)));
    }
    next.sitePhoto = await store(c.sitePhoto, c, "photo-1");
    if (c.sitePhoto === undefined) delete next.sitePhoto;
    next.hmSignedSheet = await store(c.hmSignedSheet, c, "HM-report");
    if (c.hmSignedSheet === undefined) delete next.hmSignedSheet;
    out.push(next);
  }
  return { calls: out, extracted, done };
}

const IMAGES = ["image/jpeg", "image/png", "image/webp", "image/gif", "image/heic", "image/heif", "image/bmp"];
// only images are shown in the page; anything else (a PDF sheet) is a download
const served = (mime, body) => ({ type: IMAGES.includes(mime) ? mime : "application/octet-stream", attachment: !IMAGES.includes(mime), mime, body });

/** The stored file ({type, attachment, body}), or null. */
export async function readPhoto(env, ref) {
  if (!REF.test(ref)) return null;
  const data = await env.CALLS_KV.get(ref);
  if (data) {
    const m = /^data:([^;,]*)[^,]*;base64,/.exec(data);
    return m ? served(m[1], Buffer.from(data.slice(m[0].length), "base64")) : null;
  }
  try {
    const drive = await openDrive(env);
    const file = drive && await drive.get(ref.slice(6));
    return file ? served(file.type, file.body) : null;
  } catch (e) {
    await noteDriveError(env, e.message);
    return null;
  }
}

const COPIED = "drive_copied";   // photos already in Drive whose KV copy is being kept
const PER_FILE = /too large|Not a photo|does not match/;   // only this file is the problem: carry on with the others

/** Photos in KV: all of them, and those that already have a checked copy in Drive. */
export async function photoStore(env) {
  const all = (await env.CALLS_KV.list({ prefix: "photo:" })).keys.map((k) => k.name);
  const copied = new Set((await env.CALLS_KV.get(COPIED, { type: "json" })) || []);
  return { all, copied };
}

/**
 * Copy photos still in KV into Drive, a few at a time (daily, and from App settings).
 * The KV copy is deleted only when DRIVE_REMOVE_KV_COPIES is "1" and Drive's size and checksum have matched.
 */
export async function moveToDrive(env, calls, limit = 6) {
  const drive = await openDrive(env);
  if (!drive || !drive.canSave) return { moved: 0, connected: false };
  const { all, copied } = await photoStore(env);
  const remove = env.DRIVE_REMOVE_KV_COPIES === "1";
  const owner = new Map();
  for (const c of calls) for (const ref of photoRefs(c)) if (!owner.has(ref)) owner.set(ref, c);
  let moved = 0, added = 0, error = "";
  for (const ref of all) {
    if (moved >= limit) break;
    const call = owner.get(ref);
    if (!call || (!remove && copied.has(ref))) continue;
    try {
      const data = await env.CALLS_KV.get(ref);
      if (!data) continue;
      const label = call.hmSignedSheet === ref ? "HM-report" : "photo-" + (Math.max(0, (call.sitePhotos || []).indexOf(ref)) + 1);
      await drive.put(ref.slice(6), data, ticketPlace(call), label);   // throws unless Drive holds exactly these bytes
      if (remove) await env.CALLS_KV.delete(ref);
      else { copied.add(ref); added++; }
      moved++;
    } catch (e) {
      error = e.message;
      if (!PER_FILE.test(error)) break;
    }
  }
  if (added) await env.CALLS_KV.put(COPIED, JSON.stringify([...copied].filter((r) => all.includes(r))));
  if (error) await noteDriveError(env, error);
  return { moved, connected: true, error };
}
