/**
 * App settings controlled by the Reporting Head (one set for everyone).
 *   GET  /api/settings   any signed-in user: the current settings
 *   POST /api/settings   Reporting Head only: change some settings (validated, history kept)
 * KV key: app_settings -> { values, updatedAt, updatedBy, history[] }
 * Rules that protect data (who can read AI/HM numbers, who may report) are enforced on the server through getSettings().
 */
import { authenticate, json } from "./auth.js";
import { DEFAULTS, getSettings, validateChange } from "./settingsStore.js";

export { DEFAULTS, getSettings, validateChange };   // same names as before for the other server files and the tests
const clone = (o) => JSON.parse(JSON.stringify(o));

export async function handleSettingsRoutes(request, env, url) {
  // Public: only what the login screen must know before anyone is signed in.
  if (url.pathname === "/api/public-settings" && request.method === "GET") {
    if (!env.CALLS_KV) return json(request, env, { success: true, allowSignup: false, minPasswordLength: 8 });
    const st = (await getSettings(env)).values.accounts;
    // googleMapsKey: a browser key (public by design, locked to this site in Google Cloud) set as Worker secret GOOGLE_MAPS_KEY
    return json(request, env, { success: true, allowSignup: st.allowSignup, minPasswordLength: st.minPasswordLength, googleMapsKey: env.GOOGLE_MAPS_KEY || "" });
  }
  if (url.pathname !== "/api/settings") return null;
  const J = (data, status) => json(request, env, data, status);
  if (!env.CALLS_KV || !env.AUTH_SECRET) return J({ success: false, error: "Not configured" }, 500);
  try {
    const session = await authenticate(request, env);
    if (!session) return J({ success: false, error: "Unauthorized" }, 401);
    const isHead = session.role === "REPORTING_HEAD";

    if (request.method === "GET") {
      const s = await getSettings(env);
      return J({ success: true, values: s.values, updatedAt: s.updatedAt, updatedBy: s.updatedBy, defaults: DEFAULTS, history: isHead ? s.history : undefined });
    }

    if (request.method === "POST") {
      if (!isHead) return J({ success: false, error: "Forbidden" }, 403);
      const body = await request.json();
      const cur = await getSettings(env);
      let change = body.change;
      if (body.reset === true) change = clone(DEFAULTS);                       // back to the standard values
      const { clean, errors } = validateChange(change);
      if (errors.length) return J({ success: false, error: errors[0] }, 400);
      const users = (await env.CALLS_KV.get("auth_users_v1", { type: "json" })) || [];
      const u = users.find((x) => x.id === session.uid);
      const next = clone(cur.values);
      const diff = [];
      for (const [g, fields] of Object.entries(clean)) for (const [k, v] of Object.entries(fields)) {
        if (next[g][k] !== v) { diff.push({ key: g + "." + k, from: next[g][k], to: v }); next[g][k] = v; }
      }
      const by = { by: session.uid, byName: (u && u.name) || "unknown" };
      const history = diff.length ? [{ at: Date.now(), ...by, reset: body.reset === true, diff }, ...cur.history].slice(0, 30) : cur.history;
      const doc = { values: next, updatedAt: diff.length ? Date.now() : cur.updatedAt, updatedBy: diff.length ? by.byName : cur.updatedBy, history };
      await env.CALLS_KV.put("app_settings", JSON.stringify(doc));
      return J({ success: true, values: next, updatedAt: doc.updatedAt, updatedBy: doc.updatedBy, changed: diff.length, history });
    }
    return J({ success: false, error: "Method not allowed" }, 405);
  } catch (e) {
    return J({ success: false, error: "Server error" }, 500);
  }
}
