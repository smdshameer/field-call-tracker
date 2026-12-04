/**
 * Headmaster (HM) contact directory API - same rules as the AI directory:
 * stored in KV, served only after login, engineers receive only their own district, loading needs SEED_SECRET.
 * KV keys: hm_dir:index, hm_dir:<DISTRICT>
 */
import { authenticate, json, timingSafeEqual, coversDistrict } from "./auth.js";
import { norm, pickDistrict } from "./ai.js";
import { getSettings } from "./settings.js";

export async function handleHmRoutes(request, env, url) {
  const p = url.pathname;
  if (p !== "/api/hm-directory" && p !== "/api/admin/hm-directory" && p !== "/api/hm-directory/fix") return null;
  const J = (data, status) => json(request, env, data, status);
  if (!env.CALLS_KV || !env.AUTH_SECRET) return J({ success: false, error: "Not configured" }, 500);
  try {
    if (p === "/api/admin/hm-directory" && request.method === "POST") {
      if (!env.SEED_SECRET || !timingSafeEqual(request.headers.get("X-Seed-Secret") || "", env.SEED_SECRET)) return J({ success: false, error: "Forbidden" }, 403);
      const body = await request.json();
      if (Array.isArray(body.index)) { await env.CALLS_KV.put("hm_dir:index", JSON.stringify(body.index)); return J({ success: true, index: body.index.length }); }
      if (body.district && Array.isArray(body.data)) {
        await env.CALLS_KV.put("hm_dir:" + norm(body.district), JSON.stringify({ district: body.district, cols: body.cols, data: body.data }));
        return J({ success: true, district: body.district, schools: body.data.length });
      }
      return J({ success: false, error: "Bad request" }, 400);
    }
    if (p === "/api/hm-directory" && request.method === "GET") {
      const session = await authenticate(request, env);
      if (!session) return J({ success: false, error: "Unauthorized" }, 401);
      const index = (await env.CALLS_KV.get("hm_dir:index", { type: "json" })) || [];
      const isHead = session.role === "REPORTING_HEAD";
      const asked = url.searchParams.get("district");
      if (isHead && !asked) return J({ success: true, districts: index.map((d) => ({ district: d.district, schools: d.schools })) });
      const st = (await getSettings(env)).values;
      if (!isHead && (!st.contacts.engineersSeeHm || !st.features.hmContacts)) return J({ success: false, error: "HM contacts are switched off for engineers" }, 403);
      const wanted = !isHead && asked ? pickDistrict(index, asked) : null;
      const may = !!wanted && (st.contacts.engineersOtherDistricts || await coversDistrict(env, session, wanted.district));
      const hit = isHead ? pickDistrict(index, asked) : may ? wanted : pickDistrict(index, session.district);
      if (!hit) return J({ success: false, error: "No HM directory for this district" }, 404);
      const doc = await env.CALLS_KV.get("hm_dir:" + norm(hit.district), { type: "json" });
      if (!doc) return J({ success: false, error: "No HM directory for this district" }, 404);
      const fixes = (await env.CALLS_KV.get("hm_fix:" + norm(hit.district), { type: "json" })) || {};
      return J({ success: true, ...doc, fixes });
    }
    // Reporting Head corrects a headmaster's number or name (history kept; empty phone removes the number)
    if (p === "/api/hm-directory/fix" && request.method === "POST") {
      const session = await authenticate(request, env);
      if (!session) return J({ success: false, error: "Unauthorized" }, 401);
      const isHead = session.role === "REPORTING_HEAD";
      if (!isHead && !(await getSettings(env)).values.contacts.engineersCanEdit) return J({ success: false, error: "Only the Reporting Head can change numbers" }, 403);
      const b = await request.json();
      const index = (await env.CALLS_KV.get("hm_dir:index", { type: "json" })) || [];
      const hit = pickDistrict(index, b.district);
      const udise = String(b.udise || "");
      if (!hit || !/^\d{11}$/.test(udise)) return J({ success: false, error: "Bad request" }, 400);
      if (!isHead) { const own = pickDistrict(index, session.district); if (!own || own.district !== hit.district) return J({ success: false, error: "You can change numbers of your own district only" }, 403); }
      const d = String(b.phone == null ? "" : b.phone).replace(/\D/g, "").slice(-10);
      if (d !== "" && !/^[6-9]\d{9}$/.test(d)) return J({ success: false, error: "Phone must be a 10-digit mobile number" }, 400);
      const users = (await env.CALLS_KV.get("auth_users_v1", { type: "json" })) || [];
      const u = users.find((x) => x.id === session.uid);
      const key = "hm_fix:" + norm(hit.district);
      const all = (await env.CALLS_KV.get(key, { type: "json" })) || {};
      const prev = all[udise] || { history: [] };
      const entry = { phone: d, name: String(b.name || "").replace(/[<>]/g, "").trim().slice(0, 80), note: String(b.note || "").replace(/[<>]/g, "").trim().slice(0, 200), at: Date.now(), by: session.uid, byName: (u && u.name) || "unknown" };
      all[udise] = { ...entry, history: [entry, ...(prev.history || [])].slice(0, 20) };
      await env.CALLS_KV.put(key, JSON.stringify(all));
      return J({ success: true, fix: all[udise] });
    }
    return J({ success: false, error: "Method not allowed" }, 405);
  } catch (e) {
    return J({ success: false, error: "Server error" }, 500);
  }
}
