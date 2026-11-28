/**
 * One call that gathers every correction made inside the app (AI numbers, AI assignments, headmaster numbers,
 * school locations) so the Reporting Head can carry them back into the Excel files. Reporting Head only.
 */
import { authenticate, json } from "./auth.js";
import { norm } from "./ai.js";

export async function handleCorrectionRoutes(request, env, url) {
  if (url.pathname !== "/api/corrections") return null;
  const J = (data, status) => json(request, env, data, status);
  if (!env.CALLS_KV || !env.AUTH_SECRET) return J({ success: false, error: "Not configured" }, 500);
  try {
    const session = await authenticate(request, env);
    if (!session) return J({ success: false, error: "Unauthorized" }, 401);
    if (session.role !== "REPORTING_HEAD") return J({ success: false, error: "Forbidden" }, 403);
    const kv = env.CALLS_KV;
    const out = { ai: [], assignments: [], hm: [], gps: [] };

    // ---- AI numbers/names and assignments ----
    const aiIndex = (await kv.get("ai_dir:index", { type: "json" })) || [];
    for (const d of aiIndex) {
      const fixes = (await kv.get("ai_fix:" + norm(d.district), { type: "json" })) || {};
      const assigns = (await kv.get("ai_assign:" + norm(d.district), { type: "json" })) || {};
      if (!Object.keys(fixes).length && !Object.keys(assigns).length) continue;
      const doc = await kv.get("ai_dir:" + norm(d.district), { type: "json" });
      const rows = new Map(((doc && doc.data) || []).map((r) => [r[0] + "|" + r[3], { id: r[0], name: r[1], phone: r[2], hub: r[3], hubName: r[4], block: r[5] }]));
      for (const [key, f] of Object.entries(fixes)) {
        const o = rows.get(key) || {};
        out.ai.push({ district: d.district, id: o.id || key.split("|")[0], hub: o.hub || key.split("|")[1], hubName: o.hubName || "", block: o.block || "", oldName: o.name || "", oldPhone: o.phone || "", newName: f.name || o.name || "", newPhone: f.phone, note: f.note, at: f.at, byName: f.byName });
      }
      for (const [udise, a] of Object.entries(assigns)) {
        const o = rows.get(a.id + "|" + a.hub) || {};
        const fx = fixes[a.id + "|" + a.hub];
        out.assignments.push({ district: d.district, udise, aiId: a.id, aiName: (fx && fx.name) || o.name || "", aiPhone: fx && fx.phone !== undefined ? fx.phone : o.phone || "", hub: a.hub, hubName: o.hubName || "", at: a.at, byName: a.byName });
      }
    }

    // ---- headmaster numbers/names ----
    const hmIndex = (await kv.get("hm_dir:index", { type: "json" })) || [];
    for (const d of hmIndex) {
      const fixes = (await kv.get("hm_fix:" + norm(d.district), { type: "json" })) || {};
      if (!Object.keys(fixes).length) continue;
      const doc = await kv.get("hm_dir:" + norm(d.district), { type: "json" });
      const rows = new Map(((doc && doc.data) || []).map((r) => [r[0], { name: r[1], phone: r[2] }]));
      for (const [udise, f] of Object.entries(fixes)) {
        const o = rows.get(udise) || {};
        out.hm.push({ district: d.district, udise, oldName: o.name || "", oldPhone: o.phone || "", newName: f.name || o.name || "", newPhone: f.phone, note: f.note, at: f.at, byName: f.byName });
      }
    }

    // ---- school locations ----
    const gps = (await kv.get("gps_fix", { type: "json" })) || {};
    for (const [udise, f] of Object.entries(gps)) if (f.lat !== null) out.gps.push({ udise, lat: f.lat, lng: f.lng, note: f.note, at: f.at, byName: f.byName });

    return J({ success: true, ...out });
  } catch (e) {
    return J({ success: false, error: "Server error" }, 500);
  }
}
