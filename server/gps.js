/**
 * School GPS corrections. School coordinates come from the Excel data (public file); the Reporting Head can
 * correct a wrong location here. Corrections are not secret, but only signed-in users read them.
 * KV key: gps_fix  ->  { "<UDISE>": { lat, lng, note, at, by, byName, history[] } }
 */
import { authenticate, json } from "./auth.js";

const inTN = (lat, lng) => Number.isFinite(lat) && Number.isFinite(lng) && lat > 7.9 && lat < 13.7 && lng > 76.1 && lng < 80.5;

export async function handleGpsRoutes(request, env, url) {
  const p = url.pathname;
  if (p !== "/api/gps-fixes" && p !== "/api/gps-fixes/fix") return null;
  const J = (data, status) => json(request, env, data, status);
  if (!env.CALLS_KV || !env.AUTH_SECRET) return J({ success: false, error: "Not configured" }, 500);
  try {
    const session = await authenticate(request, env);
    if (!session) return J({ success: false, error: "Unauthorized" }, 401);
    const all = (await env.CALLS_KV.get("gps_fix", { type: "json" })) || {};

    if (p === "/api/gps-fixes" && request.method === "GET") {
      const fixes = {};
      for (const [u, f] of Object.entries(all)) if (f.lat !== null) fixes[u] = { lat: f.lat, lng: f.lng, note: f.note, at: f.at, byName: f.byName };
      return J({ success: true, fixes });
    }

    if (p === "/api/gps-fixes/fix" && request.method === "POST") {
      if (session.role !== "REPORTING_HEAD") return J({ success: false, error: "Forbidden" }, 403);
      const b = await request.json();
      const udise = String(b.udise || "");
      if (!/^\d{11}$/.test(udise)) return J({ success: false, error: "Bad school code" }, 400);
      const remove = b.lat === null || b.lat === undefined || b.lat === "";
      const lat = Number(b.lat), lng = Number(b.lng);
      if (!remove && !inTN(lat, lng)) return J({ success: false, error: "That location is outside Tamil Nadu" }, 400);
      const users = (await env.CALLS_KV.get("auth_users_v1", { type: "json" })) || [];
      const u = users.find((x) => x.id === session.uid);
      const prev = all[udise] || { history: [] };
      const entry = { lat: remove ? null : Math.round(lat * 1e6) / 1e6, lng: remove ? null : Math.round(lng * 1e6) / 1e6, note: String(b.note || "").replace(/[<>]/g, "").trim().slice(0, 200), at: Date.now(), by: session.uid, byName: (u && u.name) || "unknown" };
      all[udise] = { ...entry, history: [entry, ...(prev.history || [])].slice(0, 20) };
      await env.CALLS_KV.put("gps_fix", JSON.stringify(all));
      return J({ success: true, fix: remove ? null : { lat: entry.lat, lng: entry.lng, note: entry.note, at: entry.at, byName: entry.byName } });
    }
    return J({ success: false, error: "Method not allowed" }, 405);
  } catch (e) {
    return J({ success: false, error: "Server error" }, 500);
  }
}
