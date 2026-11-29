// Cuts free OpenStreetMap vector maps (Protomaps) out of the world file for offline use:
//   public/maps/tn.pmtiles          Tamil Nadu overview (zoom 0-10, for the whole state)
//   public/maps/<district>.pmtiles  one file per district (zoom up to 15, falls back to 14/13 if the file would be over 24 MiB)
// Usage: node tools/build-offline-maps.mjs <path-to-pmtiles.exe> [YYYYMMDD build date, default: newest found] [district slug to redo]
// Tool: https://github.com/protomaps/go-pmtiles   Data: (c) OpenStreetMap contributors (ODbL), basemap by Protomaps.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const exe = process.argv[2];
if (!exe || !fs.existsSync(exe)) { console.error("Usage: node tools/build-offline-maps.mjs <pmtiles.exe> [YYYYMMDD] [district-slug]"); process.exit(1); }

async function newestBuild() {
  for (let i = 1; i < 15; i++) {
    const d = new Date(Date.now() - i * 864e5).toISOString().slice(0, 10).replace(/-/g, "");
    const r = await fetch(`https://build.protomaps.com/${d}.pmtiles`, { method: "HEAD" });
    if (r.ok) return d;
  }
  throw new Error("No recent Protomaps build found");
}
const build = process.argv[3] && /^\d{8}$/.test(process.argv[3]) ? process.argv[3] : await newestBuild();
const only = process.argv[4] || (process.argv[3] && !/^\d{8}$/.test(process.argv[3]) ? process.argv[3] : "");
const SRC = `https://build.protomaps.com/${build}.pmtiles`;
console.log("Source build:", build);

const payload = JSON.parse(fs.readFileSync("public/data/schools.json", "utf8"));
const iD = payload.cols.indexOf("district"), iLat = payload.cols.indexOf("lat"), iLng = payload.cols.indexOf("lng");
const box = new Map();
for (const r of payload.data) {
  const lat = r[iLat], lng = r[iLng];
  if (lat == null || lng == null) continue;
  const b = box.get(r[iD]) || { w: 999, s: 999, e: -999, n: -999 };
  b.w = Math.min(b.w, lng); b.e = Math.max(b.e, lng); b.s = Math.min(b.s, lat); b.n = Math.max(b.n, lat);
  box.set(r[iD], b);
}
const slug = (d) => d.toLowerCase().replace(/[^a-z]+/g, "-").replace(/^-|-$/g, "");
fs.mkdirSync("public/maps", { recursive: true });
const MAX = 24 * 1024 * 1024;

function extract(out, bbox, maxzoom) {
  const tmp = out + ".tmp";
  if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
  execFileSync(exe, ["extract", SRC, tmp, `--bbox=${bbox}`, `--maxzoom=${maxzoom}`], { stdio: "pipe", maxBuffer: 1 << 26 });
  fs.renameSync(tmp, out);
  return fs.statSync(out).size;
}

const index = {};
if (!only) {
  const size = extract("public/maps/tn.pmtiles", "76.1,7.9,80.5,13.7", 10);
  console.log("tn.pmtiles", (size / 1048576).toFixed(1), "MB");
}
for (const [district, b] of [...box].sort()) {
  const s = slug(district);
  if (only && s !== only) continue;
  const pad = 0.12;   // keep the map around the border schools too
  const bbox = [b.w - pad, b.s - pad, b.e + pad, b.n + pad].map((x) => x.toFixed(4)).join(",");
  let z = 15, size;
  for (; z >= 12; z--) { size = extract(`public/maps/${s}.pmtiles`, bbox, z); if (size <= MAX) break; }
  index[s] = { district, bbox: bbox.split(",").map(Number), maxzoom: z, bytes: size };
  console.log(s.padEnd(18), "z" + z, (size / 1048576).toFixed(1) + " MB");
}
const idxFile = "public/maps/index.json";
const old = fs.existsSync(idxFile) ? JSON.parse(fs.readFileSync(idxFile, "utf8")) : { districts: {} };
fs.writeFileSync(idxFile, JSON.stringify({ build, attribution: "© OpenStreetMap contributors, Protomaps", overview: { file: "tn.pmtiles", maxzoom: 10 }, districts: { ...old.districts, ...index } }, null, 1));
console.log("Done. Files in public/maps/");
