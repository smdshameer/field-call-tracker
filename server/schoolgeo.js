// School GPS for the server (the same public/data/schools.json the browser uses), loaded once per Worker instance.
// Needs the assets binding: [assets] binding = "ASSETS" in wrangler.toml (the dev server provides a stand-in).
let cache = null;

/** Map of UDISE code -> {lat, lng}. Empty (and not cached) when the file cannot be read. */
export async function schoolCoords(env, origin) {
  if (cache) return cache;
  const m = new Map();
  try {
    if (env.ASSETS) {
      const res = await env.ASSETS.fetch(new Request(new URL("/data/schools.json", origin)));
      const data = await res.json();
      for (const r of (data && data.data) || []) if (typeof r[5] === "number" && typeof r[6] === "number") m.set(String(r[0]), { lat: r[5], lng: r[6] });
    }
  } catch (e) { /* fall back to load-based allocation */ }
  if (m.size) cache = m;
  return m;
}
