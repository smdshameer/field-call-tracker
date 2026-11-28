// Cross-checks school GPS in the Excel files without any website.
// Usage: node tools/validate-schools.mjs "D:/School Datas"
// Writes reports/school-gps-issues.csv (UDISE, reason, current GPS, suggested GPS).
import fs from "node:fs";
import path from "node:path";
import { readWorkbook } from "./xlsx-lite.mjs";

const dir = process.argv[2] || "D:/School Datas";
const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const num = (v) => { const n = parseFloat(String(v ?? "").trim()); return Number.isFinite(n) ? n : NaN; };
const udiseOf = (v) => { const s = clean(v); if (/^\d{11}$/.test(s)) return s; if (/e\+?\d+$/i.test(s)) { const n = String(Math.round(Number(s))); return /^\d{11}$/.test(n) ? n : ""; } return ""; };
const rad = (x) => (x * Math.PI) / 180;
const km = (a, b, c, d) => 2 * 6371 * Math.asin(Math.sqrt(Math.sin(rad(c - a) / 2) ** 2 + Math.cos(rad(a)) * Math.cos(rad(c)) * Math.sin(rad(d - b) / 2) ** 2));
const med = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1];
const decimals = (v) => { const s = String(v).split("."); return s[1] ? s[1].length : 0; };
const valid = (la, lo) => la > 7.9 && la < 13.7 && lo > 76.1 && lo < 80.5;

// source id -> Map(udise -> {la, lo, name, district, block})
const sources = new Map();
function add(src, udise, la, lo, name, district, block) {
  if (!udise || !Number.isFinite(la) || !Number.isFinite(lo)) return;
  if (!sources.has(src)) sources.set(src, new Map());
  sources.get(src).set(udise, { la, lo, name, district, block });
}

const f2 = readWorkbook(path.join(dir, "HTL and SB contact details.xlsx"));
{
  const rows = f2.rows("School List of HTL & SB");
  const h = rows[0].map((x) => clean(x).toLowerCase());
  const ix = (n) => h.findIndex((x) => x.startsWith(n));
  const c = { u: ix("udise"), d: ix("district name"), b: ix("block"), n: ix("school name"), la: ix("lat"), lo: ix("long") };
  for (const r of rows.slice(1)) add("master", udiseOf(r[c.u]), num(r[c.la]), num(r[c.lo]), clean(r[c.n]), clean(r[c.d]), clean(r[c.b]));
}
f2.cleanup();
const f4 = readWorkbook(path.join(dir, "SB HTL school address details.xlsx"));
for (const sheet of ["1670 HTL (1016+654)", "22931 SC", "5732 SC"]) {
  const rows = f4.rows(sheet);
  const h = rows[0].map((x) => clean(x).toLowerCase());
  const ix = (n) => h.findIndex((x) => x === n);
  const c = { u: ix("udise code"), la: ix("latitude"), lo: ix("longitude"), d: ix("district"), b: ix("block"), n: ix("school name") };
  for (const r of rows.slice(1)) add("addr:" + sheet, udiseOf(r[c.u]), num(r[c.la]), num(r[c.lo]), clean(r[c.n]), clean(r[c.d]), clean(r[c.b]));
}
f4.cleanup();

// Union of schools; primary = master else first other source
const schools = new Map();
for (const [src, m] of sources) for (const [u, v] of m) {
  const e = schools.get(u) || { u, name: v.name, district: v.district, block: v.block, coords: {} };
  e.coords[src] = [v.la, v.lo];
  schools.set(u, e);
}
const primary = (e) => e.coords.master || Object.values(e.coords)[0];

// Block-code median (UDISE digits 1-6 = state+district+block) from all values (robust to a few bad rows)
const byBlock = new Map();
for (const e of schools.values()) {
  const p = primary(e);
  if (!valid(p[0], p[1])) continue;
  const k = e.u.slice(0, 6);
  (byBlock.get(k) || byBlock.set(k, []).get(k)).push(p);
}
const blockMed = new Map();
for (const [k, pts] of byBlock) if (pts.length >= 5) blockMed.set(k, [med(pts.map((p) => p[0])), med(pts.map((p) => p[1]))]);

const issues = [];
const push = (e, reason, cur, sug) => issues.push({ udise: e.u, name: e.name, district: e.district, block: e.block, reason, cur, sug });

// Duplicate coordinates shared by many different schools
const coordCount = new Map();
for (const e of schools.values()) { const p = primary(e); const k = p[0].toFixed(5) + "," + p[1].toFixed(5); coordCount.set(k, (coordCount.get(k) || 0) + 1); }

for (const e of schools.values()) {
  const p = primary(e);
  if (!valid(p[0], p[1])) {
    const swapped = valid(p[1], p[0]);
    push(e, swapped ? "lat/lng swapped" : "outside Tamil Nadu", p, swapped ? [p[1], p[0]] : null);
    continue;
  }
  const bm = blockMed.get(e.u.slice(0, 6));
  // 1. far from the rest of its block
  if (bm) {
    const d = km(p[0], p[1], bm[0], bm[1]);
    if (d > 40) push(e, `far from block centre (${d.toFixed(0)} km)`, p, null);
  }
  // 2. two sources disagree
  const vals = Object.entries(e.coords);
  if (vals.length > 1) {
    for (let i = 1; i < vals.length; i++) {
      const dd = km(vals[0][1][0], vals[0][1][1], vals[i][1][0], vals[i][1][1]);
      if (dd > 1) {
        let sug = vals[i][1];
        if (bm && km(vals[0][1][0], vals[0][1][1], bm[0], bm[1]) < km(sug[0], sug[1], bm[0], bm[1])) sug = vals[0][1];
        push(e, `sources disagree by ${dd.toFixed(1)} km (${vals[0][0]} vs ${vals[i][0]})`, vals[0][1], sug);
        break;
      }
    }
  }
  // 3. placeholder coordinates shared by many schools
  const k = p[0].toFixed(5) + "," + p[1].toFixed(5);
  if (coordCount.get(k) >= 4) push(e, `same GPS used by ${coordCount.get(k)} schools`, p, null);
  // 4. very low precision (>~1 km granularity)
  if (decimals(p[0]) <= 2 && decimals(p[1]) <= 2) push(e, "low-precision GPS (2 decimals)", p, null);
}

fs.mkdirSync("reports", { recursive: true });
const q = (s) => `"${String(s ?? "").replace(/"/g, '""')}"`;
const csv = ["UDISE,School,District,Block,Reason,Current lat,Current lng,Suggested lat,Suggested lng"]
  .concat(issues.map((i) => [i.udise, q(i.name), q(i.district), q(i.block), q(i.reason), i.cur ? i.cur[0] : "", i.cur ? i.cur[1] : "", i.sug ? i.sug[0] : "", i.sug ? i.sug[1] : ""].join(",")));
fs.writeFileSync("reports/school-gps-issues.csv", csv.join("\n"));

const byReason = {};
for (const i of issues) { const r = i.reason.replace(/\(.*\)|\d+(\.\d+)? km|\d+ schools/g, "").trim(); byReason[r] = (byReason[r] || 0) + 1; }
console.log({ schoolsChecked: schools.size, blocksWithCentre: blockMed.size, flagged: new Set(issues.map((i) => i.udise)).size, byReason });
