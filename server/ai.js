/**
 * AI (Administrator cum Instructor, hired by the government) directory API. Phone numbers are personal data:
 *  - stored in KV, never in the repo or the app bundle
 *  - GET needs a login token; engineers only receive their own district, the Reporting Head any district
 *  - loading data needs the SEED_SECRET (done by tools/upload-ai-directory.mjs)
 * KV keys: ai_dir:index  (list of {district, file, ais}),  ai_dir:<DISTRICT>  ({district, cols, data})
 */
import { authenticate, json, timingSafeEqual, districtKey, extraDistrictsOf } from "./auth.js";
import { getSettings } from "./settings.js";

export const norm = (s) => String(s || "").toUpperCase().replace(/\([^)]*\)/g, "").replace(/[^A-Z]/g, "").replace(/^THE/, "").replace(/KKUDI/g, "KUDI").replace(/KANCHEEPURAM/g, "KANCHIPURAM").replace(/VILLUPURAM|VILUPPURAM/g, "VILUPPURAM");

export function pickDistrict(index, wanted) {
  const dk = districtKey(wanted);
  const w = norm(wanted);
  if (!w && !dk) return null;
  return index.find((d) => districtKey(d.district) === dk || norm(d.district) === w) ||
         index.find((d) => norm(d.district).includes(w) || w.includes(norm(d.district))) || null;
}

export async function engineerDistrictHits(env, index, session, asked) {
  const own = [session.district, ...(await extraDistrictsOf(env, session.uid))].map((d) => pickDistrict(index, d)).filter(Boolean);
  if (asked) {
    const reqHit = pickDistrict(index, asked);
    if (reqHit && own.some((h) => h.district === reqHit.district)) return { hit: reqHit, own };
  }
  return { hit: own[0] || pickDistrict(index, session.district), own };
}

/** Returns a Response when the path is an AI-directory route, otherwise null. */
export async function handleAiRoutes(request, env, url) {
  const p = url.pathname;
  if (p !== "/api/ai-directory" && p !== "/api/admin/ai-directory" && !p.startsWith("/api/ai-directory/")) return null;
  const J = (data, status) => json(request, env, data, status);
  if (!env.CALLS_KV || !env.AUTH_SECRET) return J({ success: false, error: "Not configured" }, 500);

  try {
    // ----- loading (seed secret) -----
    if (p === "/api/admin/ai-directory" && request.method === "POST") {
      if (!env.SEED_SECRET || !timingSafeEqual(request.headers.get("X-Seed-Secret") || "", env.SEED_SECRET)) {
        return J({ success: false, error: "Forbidden" }, 403);
      }
      const body = await request.json();
      if (Array.isArray(body.index)) { await env.CALLS_KV.put("ai_dir:index", JSON.stringify(body.index)); return J({ success: true, index: body.index.length }); }
      if (body.district && Array.isArray(body.data)) {
        await env.CALLS_KV.put("ai_dir:" + norm(body.district), JSON.stringify({ district: body.district, cols: body.cols, data: body.data }));
        return J({ success: true, district: body.district, ais: body.data.length });
      }
      return J({ success: false, error: "Bad request" }, 400);
    }

    // ----- reading (login required) -----
    if (p === "/api/ai-directory" && request.method === "GET") {
      const session = await authenticate(request, env);
      if (!session) return J({ success: false, error: "Unauthorized" }, 401);
      const index = (await env.CALLS_KV.get("ai_dir:index", { type: "json" })) || [];
      const isHead = session.role === "REPORTING_HEAD";
      const asked = url.searchParams.get("district");
      if (isHead && !asked) return J({ success: true, districts: index.map((d) => ({ district: d.district, ais: d.ais, noPhone: d.noPhone, uncovered: d.uncovered })) });
      // engineers: only if the Reporting Head allows it, and (unless allowed otherwise) only their own district
      const st = (await getSettings(env)).values;
      if (!isHead && (!st.contacts.engineersSeeAi || !st.features.aiContacts)) return J({ success: false, error: "AI contacts are switched off for engineers" }, 403);
      const hit = isHead ? pickDistrict(index, asked)
        : (st.contacts.engineersOtherDistricts && asked ? pickDistrict(index, asked) : (await engineerDistrictHits(env, index, session, asked)).hit);
      if (!hit) return J({ success: false, error: "No AI directory for this district" }, 404);
      const doc = await env.CALLS_KV.get("ai_dir:" + norm(hit.district), { type: "json" });
      if (!doc) return J({ success: false, error: "No AI directory for this district" }, 404);
      const fixes = (await env.CALLS_KV.get("ai_fix:" + norm(hit.district), { type: "json" })) || {};
      const assignments = (await env.CALLS_KV.get("ai_assign:" + norm(hit.district), { type: "json" })) || {};
      return J({ success: true, ...doc, fixes, assignments });
    }

    // ----- corrections and reports (login required) -----
    if (p.startsWith("/api/ai-directory/")) {
      const session = await authenticate(request, env);
      if (!session) return J({ success: false, error: "Unauthorized" }, 401);
      const isHead = session.role === "REPORTING_HEAD";
      const who = async () => {
        const users = (await env.CALLS_KV.get("auth_users_v1", { type: "json" })) || [];
        const u = users.find((x) => x.id === session.uid);
        return { by: session.uid, byName: (u && u.name) || "unknown" };
      };
      const cleanPhone = (v) => { const d = String(v == null ? "" : v).replace(/\D/g, "").slice(-10); return d === "" ? "" : /^[6-9]\d{9}$/.test(d) ? d : null; };
      const text = (v, n) => String(v == null ? "" : v).replace(/[<>]/g, "").trim().slice(0, n);
      const keyOf = (id, hub) => text(id, 40) + "|" + text(hub, 20);

      // Reporting Head corrects a phone number / name; history is kept
      if (p === "/api/ai-directory/fix" && request.method === "POST") {
        if (!isHead && !(await getSettings(env)).values.contacts.engineersCanEdit) return J({ success: false, error: "Only the Reporting Head can change numbers" }, 403);
        const b = await request.json();
        const index = (await env.CALLS_KV.get("ai_dir:index", { type: "json" })) || [];
        const hit = pickDistrict(index, b.district);
        if (!hit || !b.id || !b.hub) return J({ success: false, error: "Bad request" }, 400);
        if (!isHead) { const { own } = await engineerDistrictHits(env, index, session); if (!own.some((h) => h.district === hit.district)) return J({ success: false, error: "You can change numbers of your own district only" }, 403); }
        const phone = cleanPhone(b.phone);
        if (phone === null) return J({ success: false, error: "Phone must be a 10-digit mobile number" }, 400);
        const fkey = "ai_fix:" + norm(hit.district);
        const all = (await env.CALLS_KV.get(fkey, { type: "json" })) || {};
        const k = keyOf(b.id, b.hub);
        const prev = all[k] || { history: [] };
        const w = await who();
        const entry = { phone, name: text(b.name, 80), note: text(b.note, 200), at: Date.now(), ...w };
        all[k] = { ...entry, history: [entry, ...(prev.history || [])].slice(0, 20) };
        await env.CALLS_KV.put(fkey, JSON.stringify(all));
        return J({ success: true, key: k, fix: all[k] });
      }

      // Reporting Head: make an AI responsible for a school that has none (empty id = remove the assignment)
      if (p === "/api/ai-directory/assign" && request.method === "POST") {
        if (!isHead) return J({ success: false, error: "Forbidden" }, 403);
        const b = await request.json();
        const udise = text(b.udise, 11);
        if (!/^\d{11}$/.test(udise)) return J({ success: false, error: "Bad school code" }, 400);
        const index = (await env.CALLS_KV.get("ai_dir:index", { type: "json" })) || [];
        const hit = pickDistrict(index, b.district);
        if (!hit) return J({ success: false, error: "Bad request" }, 400);
        const akey = "ai_assign:" + norm(hit.district);
        const all = (await env.CALLS_KV.get(akey, { type: "json" })) || {};
        if (!b.id) {
          delete all[udise];
        } else {
          const doc = await env.CALLS_KV.get("ai_dir:" + norm(hit.district), { type: "json" });
          const exists = doc && doc.data.some((r) => r[0] === b.id && r[3] === b.hub);
          if (!exists) return J({ success: false, error: "That AI is not in this district" }, 400);
          all[udise] = { id: text(b.id, 40), hub: text(b.hub, 20), at: Date.now(), ...(await who()) };
        }
        await env.CALLS_KV.put(akey, JSON.stringify(all));
        return J({ success: true, assignments: all });
      }

      // Anyone signed in can report a wrong or missing number
      if (p === "/api/ai-directory/report" && request.method === "POST") {
        if (!isHead && !(await getSettings(env)).values.contacts.engineersCanReport) return J({ success: false, error: "Reporting is switched off" }, 403);
        const b = await request.json();
        const note = text(b.note, 300);
        const suggested = cleanPhone(b.suggestedPhone);
        const kind = ["ai", "hm", "gps"].includes(b.kind) ? b.kind : "ai";
        const sLat = Number(b.suggestedLat), sLng = Number(b.suggestedLng);
        const hasPlace = Number.isFinite(sLat) && Number.isFinite(sLng) && sLat > 7.9 && sLat < 13.7 && sLng > 76.1 && sLng < 80.5;
        if (!b.id || !b.hub || (!note && !suggested && !hasPlace)) return J({ success: false, error: "Please add a note or the correct value" }, 400);
        if (suggested === null) return J({ success: false, error: "Phone must be a 10-digit mobile number" }, 400);
        const w = await who();
        const day = "rl:aireport:" + session.uid + ":" + new Date().toISOString().slice(0, 10);
        const n = parseInt((await env.CALLS_KV.get(day)) || "0", 10);
        if (n >= 20) return J({ success: false, error: "Too many reports today" }, 429);
        await env.CALLS_KV.put(day, String(n + 1), { expirationTtl: 90000 });
        const list = (await env.CALLS_KV.get("ai_reports", { type: "json" })) || [];
        const rep = { id: crypto.randomUUID(), district: text(b.district, 40), aiId: text(b.id, 40), hub: text(b.hub, 20), aiName: text(b.aiName, 80), note, suggestedPhone: suggested || "", kind, suggestedLat: hasPlace ? sLat : null, suggestedLng: hasPlace ? sLng : null, at: Date.now(), status: "open", ...w };
        await env.CALLS_KV.put("ai_reports", JSON.stringify([rep, ...list].slice(0, 300)));
        return J({ success: true });
      }

      if (p === "/api/ai-directory/reports" && request.method === "GET") {
        if (!isHead) return J({ success: false, error: "Forbidden" }, 403);
        const list = (await env.CALLS_KV.get("ai_reports", { type: "json" })) || [];
        return J({ success: true, reports: list.filter((r) => r.status === "open") });
      }

      if (p === "/api/ai-directory/resolve" && request.method === "POST") {
        if (!isHead) return J({ success: false, error: "Forbidden" }, 403);
        const b = await request.json();
        const list = (await env.CALLS_KV.get("ai_reports", { type: "json" })) || [];
        const r = list.find((x) => x.id === b.reportId);
        if (!r) return J({ success: false, error: "Not found" }, 404);
        r.status = "done"; r.resolvedAt = Date.now();
        await env.CALLS_KV.put("ai_reports", JSON.stringify(list));
        return J({ success: true });
      }
    }
    return J({ success: false, error: "Method not allowed" }, 405);
  } catch (e) {
    return J({ success: false, error: "Server error" }, 500);
  }
}
