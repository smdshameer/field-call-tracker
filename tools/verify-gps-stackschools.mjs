// Checks school GPS in public/data/schools.json against stackschools.com (a sample, politely: 1 request per 1.5 s).
// Usage: node tools/verify-gps-stackschools.mjs [randomPerDistrict=7] [outDir]
// Reads:  public/data/schools.json, reports/school-gps-issues.csv (the schools flagged earlier), tools/gps-corrections.csv
// Writes: reports/stackschools-check.csv (every difference over 300 m) and <outDir>/stack-results.jsonl (resume-safe cache)
import fs from "node:fs";
import path from "node:path";

const perDistrict = parseInt(process.argv[2] || "7", 10);
const outDir = process.argv[3] || ".";
const cache = path.join(outDir, "stack-results.jsonl");
const DELAY_MS = 1500;

const data = JSON.parse(fs.readFileSync("public/data/schools.json", "utf8"));
const ours = new Map(data.data.map((r) => [r[0], { udise: r[0], name: r[1], district: r[2], block: r[3], lat: r[5], lng: r[6] }]));

// schools flagged earlier (+ the original Excel values for them)
const flagged = new Map();
if (fs.existsSync("reports/school-gps-issues.csv")) {
  for (const line of fs.readFileSync("reports/school-gps-issues.csv", "utf8").split("\n").slice(1)) {
    const m = line.match(/^(\d{11}),/);
    if (!m) continue;
    const parts = line.split('",');
    const nums = parts[parts.length - 1].split(",");
    if (!flagged.has(m[1])) flagged.set(m[1], { cur: [parseFloat(nums[0]), parseFloat(nums[1])], reason: parts[parts.length - 2] ? parts[parts.length - 2].split('"').pop() : "" });
  }
}
const corrected = new Set();
if (fs.existsSync("tools/gps-corrections.csv")) for (const l of fs.readFileSync("tools/gps-corrections.csv", "utf8").split("\n").slice(1)) { const u = l.split(",")[0]; if (/^\d{11}$/.test(u)) corrected.add(u); }

// seeded random sample, the same schools every run
let seed = 20261128;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const byDistrict = new Map();
for (const s of ours.values()) if (s.lat !== null) (byDistrict.get(s.district) || byDistrict.set(s.district, []).get(s.district)).push(s);
const sample = new Set([...flagged.keys(), ...corrected]);
for (const list of byDistrict.values()) for (let i = 0; i < perDistrict; i++) sample.add(list[Math.floor(rnd() * list.length)].udise);
const todo = [...sample].filter((u) => ours.has(u));

const done = new Map();
if (fs.existsSync(cache)) for (const l of fs.readFileSync(cache, "utf8").split("\n")) if (l.trim()) { const r = JSON.parse(l); done.set(r.udise, r); }

const rad = (x) => (x * Math.PI) / 180;
const km = (a, b, c, d) => 2 * 6371 * Math.asin(Math.sqrt(Math.sin(rad(c - a) / 2) ** 2 + Math.cos(rad(a)) * Math.cos(rad(c)) * Math.sin(rad(d - b) / 2) ** 2));

console.log(`sample: ${todo.length} schools (${flagged.size} flagged earlier, ${corrected.size} corrected, ${perDistrict} random per district); already fetched: ${done.size}`);
let n = 0;
for (const udise of todo) {
  if (done.has(udise)) continue;
  let rec = { udise, status: "error" };
  try {
    const res = await fetch(`https://stackschools.com/schools/${udise}/`, { headers: { "User-Agent": "Mozilla/5.0 (school GPS data check)" }, redirect: "follow" });
    if (res.status === 503) { console.log("site returned 503 (closed?) - stopping; run again later"); break; }
    const html = await res.text();
    const m = html.match(/latLng\(\s*(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)\s*\)/);
    rec = m ? { udise, status: "ok", lat: parseFloat(m[1]), lng: parseFloat(m[2]) } : { udise, status: res.status === 404 ? "not found" : "no coordinates" };
  } catch (e) { rec = { udise, status: "error", err: String(e.message).slice(0, 60) }; }
  fs.appendFileSync(cache, JSON.stringify(rec) + "\n");
  done.set(udise, rec);
  if (++n % 25 === 0) console.log(`fetched ${n} / ${todo.length - 0}`);
  await new Promise((r) => setTimeout(r, DELAY_MS));
}

// ---- compare ----
const stats = { checked: 0, ok: 0, within300m: 0, differ: 0, notFound: 0, noCoords: 0, error: 0, flaggedCheckedOurOk: 0, flaggedChecked: 0 };
const out = ["UDISE,School,District,Block,App lat,App lng,StackSchools lat,StackSchools lng,Difference km,Corrected in app,Flagged earlier"];
for (const udise of todo) {
  const r = done.get(udise);
  if (!r) continue;
  stats.checked++;
  if (r.status === "not found") { stats.notFound++; continue; }
  if (r.status === "no coordinates") { stats.noCoords++; continue; }
  if (r.status !== "ok") { stats.error++; continue; }
  stats.ok++;
  const o = ours.get(udise);
  const d = km(o.lat, o.lng, r.lat, r.lng);
  const isFlagged = flagged.has(udise) || corrected.has(udise);
  if (isFlagged) { stats.flaggedChecked++; if (d <= 0.3) stats.flaggedCheckedOurOk++; }
  if (d <= 0.3) { stats.within300m++; continue; }
  stats.differ++;
  out.push([udise, '"' + o.name.replace(/"/g, "'") + '"', o.district, o.block, o.lat, o.lng, r.lat, r.lng, d.toFixed(2), corrected.has(udise) ? "yes" : "no", flagged.has(udise) ? "yes" : "no"].join(","));
}
fs.mkdirSync("reports", { recursive: true });
fs.writeFileSync("reports/stackschools-check.csv", out.join("\n"));
console.log(stats);
