/**
 * Server-side auth for the Field Call Tracker Worker.
 *
 * Secrets / bindings (wrangler secret put ...):
 *   AUTH_SECRET     HMAC key for session tokens and OTP hashes (required)
 *   SEED_SECRET     one-time bootstrap secret for /api/admin/seed
 *   RESEND_API_KEY  email delivery for OTP
 *   AUTH_ENFORCE    "1" turns on protection of /api/calls, /api/users, /api/send-otp.
 *                   Unset = legacy open behaviour (so the old client keeps working
 *                   until the client is switched over).
 *   (self-signup, timeouts, password length and lockout are Settings controlled by the Reporting Head)
 *   ALLOWED_ORIGIN  optional extra allowed CORS origin (same-origin is always allowed)
 *
 * KV (CALLS_KV): auth_users_v1, central_db_v2, otp:<userId>, rl:<bucket>
 */

import { getSettings } from "./settingsStore.js";

import { diffCalls } from "./activity.js";
import { usesD1, readList, readOwners, readHead, readSince, updateList, updateSome, readDistricts, readLoadRows, appendActivity, loadActivity, exportEntries, replaceList } from "./store.js";
import { schoolCoords } from "./schoolgeo.js";
import { cleanDefect, loadDefects, addDefects, removeDefect } from "./defects.js";
import { extractPhotos, photoRefs, readPhoto, moveToDrive, photoStore } from "./photos.js";
import { driveInfo, connectLink, finishConnect, setCurrentAccount } from "./drive.js";
import { applyChanges, repairDuplicateIds, maxCallId } from "./changes.js";
import { OWNERS_KEY, coveringEngineers, ticketKey, stripOwners, overlayOwners, autoOwnNew, ownerEvents, mayAssign, loadsByEngineer } from "./owners.js";
const USERS_KEY = "auth_users_v1";
const TOKEN_TTL_MS = 8 * 60 * 60 * 1000;
const PBKDF2_ITERATIONS = 100000; // Workers' maximum
const enc = new TextEncoder();

// ---------- generic helpers ----------
function corsHeaders(request, env, enforce) {
  if (!enforce) return { "Access-Control-Allow-Origin": "*" };
  const origin = request.headers.get("Origin");
  const self = new URL(request.url).origin;
  const h = { "Vary": "Origin" };
  if (origin && (origin === self || (env.ALLOWED_ORIGIN && origin === env.ALLOWED_ORIGIN))) {
    h["Access-Control-Allow-Origin"] = origin;
  }
  return h;
}

export function json(request, env, data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      ...corsHeaders(request, env, env.AUTH_ENFORCE === "1")
    }
  });
}

const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const b64url = (buf) => b64(buf).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64url = (s) => unb64(s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4));

async function hmacKey(env, usage) {
  if (!env.AUTH_SECRET) throw new Error("AUTH_SECRET is not configured");
  return crypto.subtle.importKey("raw", enc.encode(env.AUTH_SECRET), { name: "HMAC", hash: "SHA-256" }, false, usage);
}

// ---------- passwords ----------
export async function hashPassword(password, saltBytes) {
  const salt = saltBytes || crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: PBKDF2_ITERATIONS }, key, 256);
  return `pbkdf2$${PBKDF2_ITERATIONS}$${b64(salt)}$${b64(bits)}`;
}

export async function verifyPassword(password, stored) {
  if (typeof stored !== "string") return false;
  const [scheme, iters, salt, hash] = stored.split("$");
  if (scheme !== "pbkdf2" || parseInt(iters, 10) !== PBKDF2_ITERATIONS) return false;
  const again = await hashPassword(password, unb64(salt));
  return timingSafeEqual(again.split("$")[3], hash);
}

export function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

// ---------- tokens ----------
export async function signToken(env, user, hours) {
  const ttl = hours ? hours * 60 * 60 * 1000 : TOKEN_TTL_MS;
  const payload = { uid: user.id, role: user.role, district: user.district || "", exp: Date.now() + ttl };
  const body = b64url(enc.encode(JSON.stringify(payload)));
  const sig = await crypto.subtle.sign("HMAC", await hmacKey(env, ["sign"]), enc.encode(body));
  return `${body}.${b64url(sig)}`;
}

export async function verifyToken(env, token) {
  try {
    const [body, sig] = (token || "").split(".");
    if (!body || !sig) return null;
    const ok = await crypto.subtle.verify("HMAC", await hmacKey(env, ["verify"]), unb64url(sig), enc.encode(body));
    if (!ok) return null;
    const payload = JSON.parse(new TextDecoder().decode(unb64url(body)));
    return payload.exp > Date.now() ? payload : null;
  } catch (e) {
    return null;
  }
}

// Accounts the Reporting Head has switched off are refused at once (the list is re-read at most every 15 seconds).
let disabledCache = { at: 0, ids: new Set() };
export function forgetDisabledCache() { disabledCache = { at: 0, ids: new Set() }; }
async function disabledIds(env) {
  if (Date.now() - disabledCache.at < 15000) return disabledCache.ids;
  const users = (await env.CALLS_KV.get(USERS_KEY, { type: "json" })) || [];
  disabledCache = { at: Date.now(), ids: new Set(users.filter((u) => u.disabled).map((u) => u.id)) };
  return disabledCache.ids;
}

export async function authenticate(request, env) {
  const h = request.headers.get("Authorization") || "";
  const m = h.match(/^Bearer (.+)$/);
  const payload = m ? await verifyToken(env, m[1]) : null;
  if (payload && (await disabledIds(env)).has(payload.uid)) return null;
  return payload;
}

// ---------- storage ----------
async function loadUsers(env) {
  return (await env.CALLS_KV.get(USERS_KEY, { type: "json" })) || [];
}
const saveUsers = (env, users) => { forgetDisabledCache(); districtsCache = { at: 0, map: new Map() }; return env.CALLS_KV.put(USERS_KEY, JSON.stringify(users)); };

/** "lat,lng" inside Tamil Nadu, normalised to 6 decimals; "" clears it; null = invalid. */
export function cleanGps(v) {
  const t = String(v == null ? "" : v).trim();
  if (t === "") return "";
  const m = t.match(/^(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{2,3}(?:\.\d+)?)$/);
  if (!m) return null;
  const lat = parseFloat(m[1]), lng = parseFloat(m[2]);
  if (!(lat > 7.9 && lat < 13.7 && lng > 76.1 && lng < 80.5)) return null;
  return (Math.round(lat * 1e6) / 1e6) + "," + (Math.round(lng * 1e6) / 1e6);
}

const digits = (s) => String(s || "").replace(/\D/g, "");
function findUser(users, identifier) {
  const id = String(identifier || "").trim().toLowerCase();
  if (!id) return null;
  return users.find((u) =>
    (u.email && u.email.toLowerCase() === id) ||
    (u.empId && String(u.empId).toLowerCase() === id) ||
    (digits(id).length >= 10 && (digits(u.contactNo) === digits(id) || digits(u.alternatePhone) === digits(id)))
  ) || null;
}

function publicUser(u) {
  const { passHash, ...rest } = u;
  return rest;
}

const SELF_EDITABLE = ["name", "contactNo", "alternatePhone", "designation", "companyName", "projectName",
  "reportingHeadName", "reportingHeadPhone", "homeBaseLocation", "homeGps", "homePincode", "vehicleType",
  "vehicleNo", "conveyanceRate", "dailyTargetGoal", "gmapsApiKey"];

// ---------- rate limiting (KV, best effort) ----------
async function rateLimited(env, bucket, max, windowSec) {
  const key = `rl:${bucket}`;
  const n = parseInt((await env.CALLS_KV.get(key)) || "0", 10);
  if (n >= max) return true;
  await env.CALLS_KV.put(key, String(n + 1), { expirationTtl: Math.max(60, windowSec) });
  return false;
}
const clientIp = (request) => request.headers.get("CF-Connecting-IP") || "unknown";

/** Failed-attempt counters: read-only check + explicit increment (successful logins never count). */
async function attemptsExceeded(env, bucket, max) {
  return parseInt((await env.CALLS_KV.get("rl:" + bucket)) || "0", 10) >= max;
}
async function recordFailure(env, bucket, windowSec) {
  const key = "rl:" + bucket;
  const n = parseInt((await env.CALLS_KV.get(key)) || "0", 10);
  await env.CALLS_KV.put(key, String(n + 1), { expirationTtl: Math.max(60, windowSec) });
}

// ---------- OTP ----------
async function otpHash(env, userId, otp) {
  const sig = await crypto.subtle.sign("HMAC", await hmacKey(env, ["sign"]), enc.encode(`otp:${userId}:${otp}`));
  return b64url(sig);
}

async function sendOtpEmail(env, user, otp) {
  if (!env.RESEND_API_KEY) throw new Error("RESEND_API_KEY is not configured");
  const name = String(user.name || "").replace(/[<>&"]/g, "");
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { "Authorization": "Bearer " + env.RESEND_API_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: "KS Smart Portal <onboarding@resend.dev>",
      to: [user.email],
      subject: "KS Smart Solutions - Password Reset Code",
      html: `<div style="font-family:sans-serif;max-width:480px;margin:0 auto">
        <h2>Password reset code</h2><p>Hello ${name},</p>
        <p style="font-size:32px;font-weight:800;letter-spacing:8px">${otp}</p>
        <p>Valid for 10 minutes. If you did not request this, ignore this email.</p></div>`
    })
  });
  if (!res.ok) throw new Error("Email delivery failed");
}

// ---------- calls: who sees which ticket ----------
// One key per district, whatever the spelling (the school list says THE NILGIRIS / KANNIYAKUMARI, accounts say Nilgiris / Kanyakumari).
// Keep in step with districtKey() in js/districts.js (tests/district.test.mjs checks they agree).
const DISTRICT_ALIAS = { thenilgiris: "nilgiris", kancheepuram: "kanchipuram", kanniyakumari: "kanyakumari", thoothukkudi: "thoothukudi", villupuram: "viluppuram", tirupattur: "tirupathur", tiruchirapalli: "tiruchirappalli", trichy: "tiruchirappalli", pudukottai: "pudukkottai", chengalpet: "chengalpattu", sivagangai: "sivaganga" };
export function districtKey(name) {
  let s = String(name || "").toLowerCase().replace(/\([^)]*\)/g, "").replace(/[^a-z]/g, "");
  s = s.replace(/^thiru/, "tiru");
  return DISTRICT_ALIAS[s] || s;
}
/** The tickets a signed-in person may see: everything for the Reporting Head, their own district for an engineer. */
/** An engineer's districts: their profile district plus any extra ones the Reporting Head assigned (user.districts). */
function districtKeys(district, extra) {
  return new Set([district].concat(Array.isArray(extra) ? extra : []).map(districtKey).filter(Boolean));
}
function cleanDistricts(list) {
  return [...new Set((Array.isArray(list) ? list : []).map((d) => String(d || "").trim().slice(0, 40)).filter(Boolean))].slice(0, 20);
}
export function callsForSession(calls, session, isHead, extraDistricts) {
  if (isHead) return calls;
  const mine = districtKeys(session && session.district, extraDistricts);
  return calls.filter((c) => mine.has(districtKey(c.district)));
}
export function mergeCallsForEngineer(existing, submitted, district, extraDistricts) {
  const keys = districtKeys(district, extraDistricts);
  const mine = (c) => keys.has(districtKey(c.district));
  // a ticket missing from an engineer's list is kept: only the Reporting Head deletes
  const sent = new Set(submitted.map((c) => String(c.id)));
  return existing.filter((c) => !mine(c) || !sent.has(String(c.id))).concat(submitted.filter(mine));
}
let districtsCache = { at: 0, map: new Map() };
async function extraDistrictsOf(env, uid) {
  if (Date.now() - districtsCache.at > 15000) {
    const users = (await env.CALLS_KV.get(USERS_KEY, { type: "json" })) || [];
    districtsCache = { at: Date.now(), map: new Map(users.map((u) => [u.id, u.districts])), names: new Map(users.map((u) => [u.id, u.name])) };
  }
  return districtsCache.map.get(uid) || [];
}
/** May this engineer see contacts of the district? Their own, or an extra one the Reporting Head assigned. */
export async function coversDistrict(env, session, district) {
  return districtKeys(session.district, await extraDistrictsOf(env, session.uid)).has(districtKey(district));
}
async function nameOf(env, uid) { await extraDistrictsOf(env, uid); return (districtsCache.names && districtsCache.names.get(uid)) || ""; }

/** Activity feed and automatic owners for new tickets, after the list has been saved. Never fails the save. */
async function afterSave(env, request, session, before, calls) {
  try {
    const now = Date.now(), who = await nameOf(env, session.uid);
    await appendActivity(env, diffCalls(before, calls, who, session.uid, now));
    // new tickets in a district shared by several engineers get an owner straight away (fewest open tickets)
    const known = new Set(before.map((c) => c.id));
    const fresh = calls.filter((c) => !known.has(c.id));
    if (fresh.length && (await getSettings(env)).values.allocation.auto) {
      const users = await loadUsers(env);
      const geo = await schoolCoords(env, request.url);
      const shared = fresh.filter((c) => coveringEngineers(users, c.district, districtKey).length > 1);
      if (!shared.length) return;
      const peers = usesD1(env) ? await readDistricts(env, [...new Set(shared.map((c) => c.district || ""))]) : null;
      const change = (mutate) => (usesD1(env) ? updateSome(env, { ids: fresh.map((c) => c.id), keys: [] }, mutate) : updateList(env, mutate));
      const done = await change((db, owners) => {
        const given = autoOwnNew(fresh, peers || db.calls, owners, users, districtKey, (u) => geo.get(String(u || "").trim()) || null);
        // KV: the version stays as before, phones see the owners on their next full fetch of this same save
        return { given, skip: !usesD1(env) || !given.length, ownersChanged: true, touch: fresh.map((c) => c.id), owners };
      });
      if (done.given.length) {
        if (!usesD1(env)) await env.CALLS_KV.put(OWNERS_KEY, JSON.stringify(done.owners));
        await appendActivity(env, ownerEvents(done.given, "Auto", "", now));
      }
    }
  } catch (e) {}
}

// ---------- router ----------
/** Returns a Response if this module handles the request, otherwise null. */
export async function handleAuthRoutes(request, env, url) {
  const enforce = env.AUTH_ENFORCE === "1";
  const p = url.pathname;
  const m = request.method;
  const newRoutes = ["/api/login", "/api/signup", "/api/me", "/api/reset-password", "/api/admin/seed", "/api/admin/set-password", "/api/activity", "/api/team", "/api/owners", "/api/allocate", "/api/defects", "/api/calls/changes", "/api/admin/tickets", "/api/admin/tickets/to-kv"];
  const guarded = ["/api/calls", "/api/users", "/api/send-otp"];

  if (m === "OPTIONS" && enforce && p.startsWith("/api/")) {
    return new Response(null, {
      status: 204,
      headers: {
        ...corsHeaders(request, env, true),
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Authorization"
      }
    });
  }
  if (!newRoutes.includes(p) && !p.startsWith("/api/photos/") && !p.startsWith("/api/drive/") && !p.startsWith("/api/admin/photo/") && !(enforce && guarded.includes(p))) return null;

  const J = (data, status) => json(request, env, data, status);
  if (!env.CALLS_KV) return J({ success: false, error: "Storage not configured" }, 500);
  if (!env.AUTH_SECRET) return J({ success: false, error: "Auth not configured" }, 500);

  try {
    // ----- bootstrap: create initial users once -----
    if (p === "/api/admin/seed" && m === "POST") {
      if (!env.SEED_SECRET || !timingSafeEqual(request.headers.get("X-Seed-Secret") || "", env.SEED_SECRET)) {
        return J({ success: false, error: "Forbidden" }, 403);
      }
      if ((await loadUsers(env)).length > 0) return J({ success: false, error: "Already seeded" }, 409);
      const body = await request.json();
      const out = [];
      for (const u of body.users || []) {
        if (!u.password || String(u.password).length < 8) return J({ success: false, error: "Password min 8 chars" }, 400);
        const { password, ...rest } = u;
        out.push({ ...rest, id: rest.id || "user_" + crypto.randomUUID(), passHash: await hashPassword(String(password)) });
      }
      if (!out.some((u) => u.role === "REPORTING_HEAD")) return J({ success: false, error: "Need a REPORTING_HEAD" }, 400);
      await saveUsers(env, out);
      return J({ success: true, count: out.length });
    }

    // ----- ticket storage, for the computer tools (seed secret): check the D1 copy, back it up, restore it, go back to KV -----
    if (p === "/api/admin/tickets" || p === "/api/admin/tickets/to-kv") {
      if (!env.SEED_SECRET || !timingSafeEqual(request.headers.get("X-Seed-Secret") || "", env.SEED_SECRET)) return J({ success: false, error: "Forbidden" }, 403);
      if (p === "/api/admin/tickets" && m === "POST") {
        const body = await request.json();
        if (!body || !Array.isArray(body.calls)) return J({ success: false, error: "No ticket list in the request" }, 400);
        return J({ success: true, count: body.calls.length, version: await replaceList(env, body.calls, body.owners) });
      }
      if (!usesD1(env)) return J({ success: true, store: "kv" });
      const entries = await exportEntries(env);
      if (p === "/api/admin/tickets/to-kv" && m === "POST") {
        for (const [k, v] of Object.entries(entries)) await env.CALLS_KV.put(k, v);
        return J({ success: true, count: JSON.parse(entries.central_db_v2).calls.length });
      }
      if (url.searchParams.get("compare") !== "1") return J({ success: true, store: "d1", entries });
      const calls = JSON.parse(entries.central_db_v2).calls;
      const kv = (await env.CALLS_KV.get("central_db_v2", { type: "json" })) || { calls: [] };
      const old = kv.calls;
      const byId = new Map(old.map((c) => [c.id, JSON.stringify(c)]));
      const different = calls.filter((c) => byId.get(c.id) !== JSON.stringify(c)).length + old.filter((c) => !calls.some((n) => n.id === c.id)).length;
      return J({ success: true, store: "d1", count: calls.length, kvCount: old.length, different, copiedKvVersion: (await readHead(env)).kvVersion, kvVersion: kv.version, entries });
    }

    // ----- Google sends the browser back here after the sign-in (protected by the signed, 10-minute state) -----
    if (p === "/api/drive/callback" && m === "GET") {
      let title = "Google Drive connected", text;
      try { text = "New photos will be saved to " + (await finishConnect(env, url)) + "."; }
      catch (e) { title = "Not connected"; text = e.message; }
      const esc = (v) => String(v).replace(/[<>&"]/g, "");
      return new Response('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + title + '</title><body style="font:18px/1.5 system-ui;padding:2rem;max-width:30rem;margin:auto"><h2>' + title + '</h2><p>' + esc(text) + '</p><p><a href="/">Back to the app</a></p>', { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
    }

    // ----- the computer backup tool fetches photos that live in Drive (seed secret) -----
    if (p.startsWith("/api/admin/photo/") && m === "GET") {
      if (!env.SEED_SECRET || !timingSafeEqual(request.headers.get("X-Seed-Secret") || "", env.SEED_SECRET)) return J({ success: false, error: "Forbidden" }, 403);
      const photo = await readPhoto(env, "photo:" + p.slice("/api/admin/photo/".length));
      if (!photo) return J({ success: false, error: "No such photo" }, 404);
      return new Response(photo.body, { headers: { "Content-Type": photo.type, "X-Photo-Type": photo.mime, "Cache-Control": "no-store" } });
    }

    // ----- emergency: set one account's password with the seed secret (also clears its lockout) -----
    if (p === "/api/admin/set-password" && m === "POST") {
      if (!env.SEED_SECRET || !timingSafeEqual(request.headers.get("X-Seed-Secret") || "", env.SEED_SECRET)) {
        return J({ success: false, error: "Forbidden" }, 403);
      }
      const { identifier, password } = await request.json();
      if (!password || String(password).length < 8) return J({ success: false, error: "Password min 8 chars" }, 400);
      const users = await loadUsers(env);
      const user = findUser(users, identifier);
      if (!user) return J({ success: false, error: "No such account" }, 404);
      user.passHash = await hashPassword(String(password));
      await saveUsers(env, users);
      await env.CALLS_KV.delete("rl:loginacct:" + user.id);
      return J({ success: true, name: user.name });
    }

    // ----- login -----
    if (p === "/api/login" && m === "POST") {
      const { identifier, password } = await request.json();
      const ip = clientIp(request);
      const acc = (await getSettings(env)).values.accounts;
      if (await attemptsExceeded(env, `login:${ip}`, Math.max(30, acc.maxFailedLogins * 3))) return J({ success: false, error: "Too many attempts. Try later." }, 429);
      const users = await loadUsers(env);
      const user = findUser(users, identifier);
      if (user && (await attemptsExceeded(env, `loginacct:${user.id}`, acc.maxFailedLogins))) {
        return J({ success: false, error: "Too many attempts. Try later." }, 429);
      }
      // Always hash once so unknown users and wrong passwords cost the same.
      const ok = user ? await verifyPassword(String(password || ""), user.passHash)
                      : (await hashPassword("x"), false);
      if (!ok) {
        await recordFailure(env, `login:${ip}`, 900);
        if (user) await recordFailure(env, `loginacct:${user.id}`, 900);
        return J({ success: false, error: "Invalid credentials" }, 401);
      }
      if (user.disabled) return J({ success: false, error: "This account has been switched off. Please ask your Reporting Head." }, 403);
      return J({ success: true, token: await signToken(env, user, acc.tokenHours), user: publicUser(user) });
    }

    // ----- public self-signup (a Setting, off by default); always a FIELD_ENGINEER -----
    if (p === "/api/signup" && m === "POST") {
      const acc = (await getSettings(env)).values.accounts;
      if (!acc.allowSignup) return J({ success: false, error: "Signup is disabled. Ask your Reporting Head to create your account." }, 403);
      if (await rateLimited(env, `signup:${clientIp(request)}`, 5, 3600)) return J({ success: false, error: "Too many requests" }, 429);
      const b = await request.json();
      const email = String(b.email || "").trim().toLowerCase();
      const empId = String(b.empId || "").trim();
      const phone = String(b.contactNo || "").trim();
      if (!String(b.name || "").trim() || !email || !empId || !phone || !String(b.district || "").trim()) {
        return J({ success: false, error: "All fields are required" }, 400);
      }
      if (!b.password || String(b.password).length < acc.minPasswordLength) return J({ success: false, error: "Password must be at least " + acc.minPasswordLength + " characters" }, 400);
      const users = await loadUsers(env);
      if (users.some((u) => (u.email || "").toLowerCase() === email || String(u.empId) === empId || (digits(phone) && digits(u.contactNo) === digits(phone)))) {
        return J({ success: false, error: "Account already exists" }, 409);
      }
      const district = String(b.district).trim();
      const user = {
        id: "user_" + crypto.randomUUID(), name: String(b.name).trim(), email, contactNo: phone, empId, district,
        homeBaseLocation: String(b.homeBaseLocation || "").trim() || district + " Base", homePincode: "",
        designation: "Field Service Engineer", role: "FIELD_ENGINEER", passHash: await hashPassword(String(b.password))
      };
      users.push(user);
      await saveUsers(env, users);
      return J({ success: true, token: await signToken(env, user, acc.tokenHours), user: publicUser(user) });
    }

    if (p === "/api/me" && (m === "GET" || m === "POST")) {
      const s = await authenticate(request, env);
      if (!s) return J({ success: false, error: "Unauthorized" }, 401);
      const users = await loadUsers(env);
      const user = users.find((u) => u.id === s.uid);
      if (!user) return J({ success: false, error: "Unauthorized" }, 401);
      if (m === "POST") {
        const b = await request.json();
        if (b.homeGps !== undefined) {
          const g = cleanGps(b.homeGps);
          if (g === null) return J({ success: false, error: "Base location must be coordinates inside Tamil Nadu, like 10.8658, 79.7966" }, 400);
          b.homeGps = g;
        }
        for (const k of SELF_EDITABLE) if (b[k] !== undefined) user[k] = typeof b[k] === "string" ? b[k].trim() : b[k];
        await saveUsers(env, users);
      }
      return J({ success: true, user: publicUser(user) });
    }

    // ----- OTP request: generic response, email only to the address on file -----
    if (p === "/api/send-otp" && m === "POST") {
      const { identifier } = await request.json();
      const generic = { success: true, message: "If the account exists, a code was emailed to the address on file." };
      if (await rateLimited(env, `otpip:${clientIp(request)}`, 10, 3600)) return J({ success: false, error: "Too many requests" }, 429);
      const user = findUser(await loadUsers(env), identifier);
      if (user && user.email && !(await rateLimited(env, `otpacct:${user.id}`, 3, 3600))) {
        const otp = String(100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000));
        await env.CALLS_KV.put(`otp:${user.id}`, JSON.stringify({ h: await otpHash(env, user.id, otp), tries: 0 }), { expirationTtl: 600 });
        await sendOtpEmail(env, user, otp);
      }
      return J(generic);
    }

    if (p === "/api/reset-password" && m === "POST") {
      const { identifier, otp, newPassword } = await request.json();
      if (await rateLimited(env, `resetip:${clientIp(request)}`, 20, 3600)) return J({ success: false, error: "Too many requests" }, 429);
      const minLen = (await getSettings(env)).values.accounts.minPasswordLength;
      if (!newPassword || String(newPassword).length < minLen) return J({ success: false, error: "Password must be at least " + minLen + " characters" }, 400);
      const users = await loadUsers(env);
      const user = findUser(users, identifier);
      const bad = () => J({ success: false, error: "Invalid or expired code" }, 400);
      if (!user) return bad();
      const rec = await env.CALLS_KV.get(`otp:${user.id}`, { type: "json" });
      if (!rec) return bad();
      if (rec.tries >= 5) { await env.CALLS_KV.delete(`otp:${user.id}`); return bad(); }
      const good = timingSafeEqual(await otpHash(env, user.id, digits(otp)), rec.h);
      if (!good) {
        await env.CALLS_KV.put(`otp:${user.id}`, JSON.stringify({ ...rec, tries: rec.tries + 1 }), { expirationTtl: 600 });
        return bad();
      }
      user.passHash = await hashPassword(String(newPassword));
      await saveUsers(env, users);
      await env.CALLS_KV.delete(`otp:${user.id}`);
      return J({ success: true });
    }

    // ----- everything below needs a valid token (only reached when enforced) -----
    const session = await authenticate(request, env);
    if (!session) return J({ success: false, error: "Unauthorized" }, 401);
    const isHead = session.role === "REPORTING_HEAD";

    if (p === "/api/users") {
      if (!isHead) return J({ success: false, error: "Forbidden" }, 403);
      const users = await loadUsers(env);
      if (m === "GET") return J({ success: true, users: users.map(publicUser) });
      if (m === "POST") {
        const body = await request.json();
        const incoming = Array.isArray(body) ? body : body.users || [];
        // a saved base only changes when the head sets that engineer's base: an older copy of the list must not move or clear it
        const setBaseOf = new Set((Array.isArray(body.setBaseOf) ? body.setBaseOf : []).map(String));
        const byId = new Map(users.map((u) => [u.id, u]));
        const next = [];
        const minLen = (await getSettings(env)).values.accounts.minPasswordLength;
        for (const u of incoming) {
          const { password, passHash, ...rest } = u;
          if (rest.homeGps !== undefined) {
            const g = cleanGps(rest.homeGps);
            if (g === null) return J({ success: false, error: "Base location must be coordinates inside Tamil Nadu, like 10.8658, 79.7966" }, 400);
            rest.homeGps = g;
          }
          if (rest.districts !== undefined) rest.districts = cleanDistricts(rest.districts);
          const prev = byId.get(rest.id);
          if (prev && !setBaseOf.has(String(rest.empId))) rest.homeGps = prev.homeGps || "";
          let hash = prev && prev.passHash;
          if (password) {
            if (String(password).length < minLen) return J({ success: false, error: "Password must be at least " + minLen + " characters" }, 400);
            hash = await hashPassword(String(password));
          }
          if (!hash) return J({ success: false, error: "New users need a password" }, 400);
          next.push({ ...rest, id: rest.id || "user_" + crypto.randomUUID(), passHash: hash });
        }
        if (!next.some((u) => u.id === session.uid && u.role === "REPORTING_HEAD")) {
          return J({ success: false, error: "Cannot remove or demote yourself" }, 400);
        }
        await saveUsers(env, next);
        return J({ success: true, count: next.length });
      }
    }

    if (p === "/api/activity" && m === "GET") {
      const all = await loadActivity(env);
      const keys = isHead ? null : districtKeys(session.district, await extraDistrictsOf(env, session.uid));
      const events = all.filter((e) => !keys || keys.has(districtKey(e.district))).slice(-100).reverse();
      return J({ success: true, events, now: Date.now() });
    }

    if (p === "/api/defects") {
      // shared hardware defect log: the head sees every district, an engineer the districts they cover
      const keys = isHead ? null : districtKeys(session.district, await extraDistrictsOf(env, session.uid));
      const visible = (r) => !keys || keys.has(districtKey(r.district));
      if (m === "GET") {
        const all = await loadDefects(env);
        return J({ success: true, defects: all.filter(visible) });
      }
      if (m === "POST") {
        const body = await request.json();
        if (body && body.remove) {
          if (!isHead) return J({ success: false, error: "Only the Reporting Head can delete a defect entry." }, 403);
          return J({ success: true, removed: await removeDefect(env, String(body.remove)) });
        }
        const list = (Array.isArray(body && body.defects) ? body.defects : body && body.defect ? [body.defect] : []).slice(0, 50);
        const who = await nameOf(env, session.uid);
        const records = [], refused = [];
        for (const d of list) {
          const rec = cleanDefect(d, who);
          if (!rec.district) rec.district = session.district || "";
          if (keys && !keys.has(districtKey(rec.district))) { refused.push(rec.id); continue; }   // an engineer reports only in their own districts
          records.push(rec);
        }
        if (records.length) await addDefects(env, records);
        return J({ success: refused.length === 0, saved: records.map((r) => r.id), refused });
      }
    }

    if (p === "/api/team" && m === "GET") {
      // colleagues who share a district with the caller (the head gets every engineer): who can be given tickets
      const users = await loadUsers(env);
      const mine = isHead ? null : districtKeys(session.district, await extraDistrictsOf(env, session.uid));
      const open = await readLoadRows(env);
      const owners = await readOwners(env);
      const loads = loadsByEngineer(open, owners, users, districtKey);   // open tickets per district key, worked out here: a phone cannot see a colleague's other districts
      const team = users.filter((u) => u.role === "FIELD_ENGINEER" && !u.disabled && (!mine || [u.district].concat(u.districts || []).some((d) => mine.has(districtKey(d)))))
        .map((u) => ({ id: u.id, name: u.name, empId: u.empId, homeGps: u.homeGps || "", districts: [...new Set([u.district].concat(u.districts || []).filter(Boolean))], load: loads[u.id] || {} }));
      return J({ success: true, team, schoolGps: (await schoolCoords(env, request.url)).size > 0 });
    }

    if (p === "/api/allocate" && m === "POST") {
      // Reporting Head: give every open, still unowned ticket of a shared district to the engineer with the nearest base
      if (!isHead) return J({ success: false, error: "Forbidden" }, 403);
      const users = await loadUsers(env);
      const geo = await schoolCoords(env, request.url);
      const { given } = await updateList(env, (db, owners) => {
        const pending = db.calls.filter((c) => c.status !== "Completed" && !owners[ticketKey(c)]);
        const given = autoOwnNew(pending, db.calls, owners, users, districtKey, (u) => geo.get(String(u || "").trim()) || null);
        const keys = new Set(given.length ? pending.map(ticketKey) : []);
        return { given, skip: !given.length, ownersChanged: true, touch: db.calls.filter((c) => keys.has(ticketKey(c))).map((c) => c.id) };
      });
      if (given.length) {
        try { await appendActivity(env, ownerEvents(given, await nameOf(env, session.uid), session.uid, Date.now())); } catch (e) {}
      }
      const per = {};
      given.forEach((g) => { per[g.name] = (per[g.name] || 0) + 1; });
      return J({ success: true, allocated: given.length, per, schoolGps: geo.size > 0 });
    }

    if (p === "/api/owners" && m === "POST") {
      const body = await request.json();
      const changes = Array.isArray(body.changes) ? body.changes.slice(0, 2000) : [];
      const users = await loadUsers(env);
      const byUser = new Map(users.map((u) => [u.id, u]));
      const out = await updateList(env, (db, owners) => {
        const byCall = new Map(db.calls.map((c) => [c.id, c]));
        const done = [], keys = new Set();
        let refused = 0;
        for (const ch of changes) {
          const call = byCall.get(ch.callId);
          const target = ch.uid === null || ch.uid === undefined || ch.uid === "" ? null : ch.uid;
          const tu = target && byUser.get(target);
          if (!call || (target && (!tu || tu.role !== "FIELD_ENGINEER" || tu.disabled)) || !mayAssign(session, isHead, users, call, target, districtKey)) { refused++; continue; }
          keys.add(ticketKey(call));
          if (target) { owners[ticketKey(call)] = { uid: target, name: tu.name, by: session.uid, at: Date.now() }; done.push({ call, name: tu.name }); }
          else delete owners[ticketKey(call)];
        }
        const changed = changes.length - refused;
        // a new version so every phone fetches the owners
        return { done, refused, changed, skip: changed <= 0, ownersChanged: true, touch: db.calls.filter((c) => keys.has(ticketKey(c))).map((c) => c.id) };
      });
      if (out.changed > 0) {
        try { await appendActivity(env, ownerEvents(out.done, await nameOf(env, session.uid), session.uid, Date.now())); } catch (e) {}
        return J({ success: true, version: out.version, changed: out.changed, refused: out.refused });
      }
      return J({ success: out.refused === 0, version: out.version, changed: 0, refused: out.refused });
    }

    if (p.startsWith("/api/photos/") && m === "GET") {
      // an engineer sees a photo only when a ticket of one of their districts carries it
      const ref = "photo:" + p.slice("/api/photos/".length);
      const db = await readList(env);
      const mine = callsForSession(db.calls, session, isHead, isHead ? [] : await extraDistrictsOf(env, session.uid));
      const photo = mine.some((c) => photoRefs(c).includes(ref)) ? await readPhoto(env, ref) : null;
      if (!photo) return J({ success: false, error: "No such photo" }, 404);
      const headers = { "Content-Type": photo.type, "Cache-Control": "private, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff" };
      if (photo.attachment) headers["Content-Disposition"] = "attachment";
      return new Response(photo.body, { headers });
    }

    if (p.startsWith("/api/drive/")) {
      if (!isHead) return J({ success: false, error: "Forbidden" }, 403);
      if (p === "/api/drive/status" && m === "GET") {
        const store = await photoStore(env);
        const done = new Set([...store.filed].map((m) => m.split("|")[0]));
        const copied = store.all.filter((r) => done.has(r)).length;
        const last = await env.CALLS_KV.get("drive_status", { type: "json" });
        const info = await driveInfo(env);
        return J({ success: true, connected: !!info.email, ...info, waiting: store.all.length - copied, copied, keepingCopies: env.DRIVE_REMOVE_KV_COPIES !== "1", error: last ? last.error : "", errorAt: last ? last.at : 0 });
      }
      if (p === "/api/drive/connect" && m === "POST") {
        const info = await driveInfo(env);
        if (!info.ready) return J({ success: false, error: "The one-time Google setup has not been done yet." }, 400);
        const body = await request.json().catch(() => ({}));
        return J({ success: true, url: await connectLink(env, url.origin, String(body.email || "").trim().slice(0, 120)) });
      }
      if (p === "/api/drive/disconnect" && m === "POST") {
        await setCurrentAccount(env, "");
        return J({ success: true });
      }
      if (p === "/api/drive/move" && m === "POST") {
        const db = await readList(env);
        return J({ success: true, ...(await moveToDrive(env, db.calls)) });
      }
    }

    if (p === "/api/calls/changes" && m === "POST") {
      const body = await request.json();
      if (!body || !Array.isArray(body.ops)) return J({ success: false, error: "No changes in the request" }, 400);
      const keys = isHead ? null : districtKeys(session.district, await extraDistrictsOf(env, session.uid));
      const rules = { allowed: (d) => !keys || keys.has(districtKey(d)), districtKey, canDelete: isHead };
      // D1: only the tickets named in the request are read and rewritten
      const named = { ids: [], keys: [] };
      for (const op of body.ops) {
        const call = (op && op.op === "add" && op.call) || null;
        const id = Number(call ? call.id : op && op.id), key = call ? call.clientKey : op && op.key;
        if (Number.isSafeInteger(id) && id > 0) named.ids.push(id);
        if (key) named.keys.push(String(key));
      }
      const d1 = usesD1(env);
      const change = (mutate) => (d1 ? updateSome(env, named, mutate) : updateList(env, mutate));
      let stored;
      if (JSON.stringify(body.ops).includes('"data:')) {
        let current;
        if (d1) await updateSome(env, named, (db) => { current = db; return { skip: true }; });
        else current = await readList(env);
        const preview = applyChanges(current.calls, structuredClone(body.ops), { ...rules, maxId: current.maxId });
        stored = (await extractPhotos(env, preview.calls)).done;
      }
      const users = await loadUsers(env);
      const out = await change(async (db, owners) => {
        const done = applyChanges(db.calls, structuredClone(body.ops), { ...rules, maxId: db.maxId });
        // in D1 two tickets cannot share a number, so there is nothing to repair
        const fix = d1 ? { calls: done.calls, repaired: 0, ownersChanged: false } : repairDuplicateIds(done.calls, owners, (uid, d) => coveringEngineers(users, d, districtKey).some((u) => u.id === uid));
        const photos = await extractPhotos(env, fix.calls, stored);
        return { calls: photos.calls, ownersChanged: fix.ownersChanged, renumbered: done.renumbered, refused: done.refused, missing: done.missing, repaired: fix.repaired, extracted: photos.extracted };
      });
      await afterSave(env, request, session, out.before, out.calls);
      return J({ success: true, version: out.version, maxId: d1 ? out.maxId : maxCallId(out.calls), renumbered: out.renumbered, refused: out.refused, missing: out.missing, repaired: out.repaired, extracted: out.extracted });
    }

    if (p === "/api/calls") {
      if (m === "GET") {
        const v = parseInt(url.searchParams.get("v") || "-1", 10);
        const extra = isHead ? [] : await extraDistrictsOf(env, session.uid);
        const visible = async (calls) => {
          const mine = callsForSession(calls, session, isHead, extra);
          const owners = await readOwners(env);
          return Object.keys(owners).length ? overlayOwners(mine, owners, await loadUsers(env), districtKey) : mine;
        };
        const d1 = usesD1(env);
        // what this person may see: when it changes, the phone must download everything again
        const scope = !d1 ? undefined : isHead ? "all" : [...districtKeys(session.district, extra)].sort().join(",");
        if (d1) {
          const head = await readHead(env);   // no ticket is read when nothing changed
          if (v > 0 && v === head.version) return J({ success: true, modified: false, version: head.version, maxId: head.maxId });
          if (url.searchParams.get("delta") === "1" && v >= head.floor && v < head.version) {
            const since = await readSince(env, v);
            const changed = callsForSession(since.changed, session, isHead, extra);
            const shown = new Set(changed.map((c) => c.id));
            // deleted, or moved out of this person's districts
            const removed = since.deleted.concat(since.changed.filter((c) => !shown.has(c.id)).map((c) => c.id));
            return J({ success: true, modified: true, delta: true, scope, version: since.version, changed: await visible(changed), removed, updatedAt: since.updatedAt, maxId: since.maxId });
          }
        }
        let db = await readList(env);
        if (!d1 && v > 0 && v === db.version) return J({ success: true, modified: false, version: db.version, maxId: maxCallId(db.calls) });
        // lists saved before photos had their own keys are moved over on the first full read
        if ((await extractPhotos(env, db.calls)).extracted) {
          await updateList(env, async (cur) => ({ calls: (await extractPhotos(env, cur.calls)).calls }));
          db = await readList(env);
        }
        return J({ success: true, modified: true, scope, version: db.version, calls: await visible(db.calls), updatedAt: db.updatedAt, maxId: maxCallId(db.calls) });
      }
      if (m === "POST") {
        const body = await request.json();
        const list = Array.isArray(body) ? body : body && body.calls;
        if (!Array.isArray(list)) return J({ success: false, error: "No ticket list in the request" }, 400);
        const submitted = stripOwners(list);
        const extra = isHead ? [] : await extraDistrictsOf(env, session.uid);
        const out = await updateList(env, async (db) => {
          let merged = isHead ? submitted : mergeCallsForEngineer(db.calls, submitted, session.district, extra);
          if (isHead && usesD1(env)) {   // in D1 a ticket missing from the list is never deleted
            const sent = new Set(submitted.map((c) => String(c.id)));
            merged = submitted.concat(db.calls.filter((c) => !sent.has(String(c.id))));
          }
          return { calls: (await extractPhotos(env, merged)).calls };
        });
        await afterSave(env, request, session, out.before, out.calls);
        return J({ success: true, version: out.version, count: out.calls.length, updatedAt: out.updatedAt });
      }
    }

    return J({ success: false, error: "Method not allowed" }, 405);
  } catch (e) {
    return J({ success: false, error: "Server error" }, 500);
  }
}
