/**
 * "My phone's location": a phone with real GPS sends its precise position to the signed-in user's own account;
 * the same user's laptop (no GPS chip) can then use it as "my current location". Private to that user, kept 30 minutes.
 * KV key: liveloc:<userId> -> { lat, lng, acc, at }
 */
import { authenticate, json } from "./auth.js";

const inTN = (lat, lng) => Number.isFinite(lat) && Number.isFinite(lng) && lat > 7.9 && lat < 13.7 && lng > 76.1 && lng < 80.5;
const KEEP_S = 30 * 60;

export async function handleLiveLocRoutes(request, env, url) {
  if (url.pathname !== "/api/my-location") return null;
  const J = (data, status) => json(request, env, data, status);
  if (!env.CALLS_KV || !env.AUTH_SECRET) return J({ success: false, error: "Not configured" }, 500);
  try {
    const session = await authenticate(request, env);
    if (!session) return J({ success: false, error: "Unauthorized" }, 401);
    const key = "liveloc:" + session.uid;
    if (request.method === "GET") {
      const loc = await env.CALLS_KV.get(key, { type: "json" });
      return J({ success: true, loc: loc && Date.now() - loc.at < KEEP_S * 1000 ? loc : null });
    }
    if (request.method === "POST") {
      const b = await request.json();
      const lat = Number(b.lat), lng = Number(b.lng), acc = Number(b.acc);
      if (!inTN(lat, lng)) return J({ success: false, error: "Location must be inside Tamil Nadu" }, 400);
      if (!Number.isFinite(acc) || acc < 0 || acc > 100) return J({ success: false, error: "Only a precise (phone GPS) location is shared" }, 400);
      const loc = { lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6, acc: Math.round(acc), at: Date.now() };
      await env.CALLS_KV.put(key, JSON.stringify(loc), { expirationTtl: KEEP_S });
      return J({ success: true, loc });
    }
    return J({ success: false, error: "Method not allowed" }, 405);
  } catch (e) {
    return J({ success: false, error: "Bad request" }, 400);
  }
}
