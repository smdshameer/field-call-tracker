// Builds public/data/schools.json (compact school directory with GPS) from the Excel files.
// Usage: node tools/build-schools.mjs "D:/School Datas"
// Only non-personal fields are exported (no phone numbers, no teacher/HM names).
import fs from "node:fs";
import path from "node:path";
import { readWorkbook } from "./xlsx-lite.mjs";

const dir = process.argv[2] || "D:/School Datas";
const outFile = "public/data/schools.json";

const TN = { latMin: 7.9, latMax: 13.7, lngMin: 76.1, lngMax: 80.5 };
const inTN = (lat, lng) => lat >= TN.latMin && lat <= TN.latMax && lng >= TN.lngMin && lng <= TN.lngMax;
const normUdise = (v) => {
  const s = String(v ?? "").trim();
  if (/^\d{11}$/.test(s)) return s;
  if (/e\+?\d+$/i.test(s)) {
    const n = Math.round(Number(s));
    return /^\d{11}$/.test(String(n)) ? String(n) : "";
  }
  return "";
};
const num = (v) => {
  const n = parseFloat(String(v ?? "").trim());
  return Number.isFinite(n) ? n : NaN;
};
const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const title = (s) => clean(s).toLowerCase().replace(/(^|[\s(.-])([a-z])/g, (_, a, b) => a + b.toUpperCase());

const stats = { rows: 0, noCoord: 0, badCoord: 0, swapped: 0, fromSecondary: 0, pincodeAdded: 0 };
const db = new Map(); // udise -> record

function pickCoords(latRaw, lngRaw) {
  let lat = num(latRaw), lng = num(lngRaw);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) return null;
  if (!inTN(lat, lng) && inTN(lng, lat)) { [lat, lng] = [lng, lat]; stats.swapped++; }
  if (!inTN(lat, lng)) return null;
  return [Math.round(lat * 1e6) / 1e6, Math.round(lng * 1e6) / 1e6];
}

// ---- 1. Master list (HTL + SB, ~35k schools) ----
const f2 = readWorkbook(path.join(dir, "HTL and SB contact details.xlsx"));
{
  const rows = f2.rows("School List of HTL & SB");
  const h = rows[0].map((x) => clean(x).toLowerCase());
  const ix = (name) => h.findIndex((x) => x.startsWith(name));
  const c = { u: ix("udise"), d: ix("district name"), b: ix("block"), n: ix("school name"), t: ix("school type"), la: ix("lat"), lo: ix("long"), sb: ix("no. of smart") };
  for (const r of rows.slice(1)) {
    const udise = normUdise(r[c.u]);
    if (!udise) continue;
    stats.rows++;
    const xy = pickCoords(r[c.la], r[c.lo]);
    if (!xy) stats.noCoord++;
    db.set(udise, {
      u: udise, n: clean(r[c.n]), d: clean(r[c.d]), b: clean(r[c.b]),
      t: clean(r[c.t]).toUpperCase(), la: xy ? xy[0] : null, lo: xy ? xy[1] : null,
      sb: parseInt(r[c.sb], 10) || 0, p: "",
    });
  }
}
f2.cleanup();

// ---- 2. Second source: fill missing GPS + pincode ----
const f4 = readWorkbook(path.join(dir, "SB HTL school address details.xlsx"));
for (const sheet of ["1670 HTL (1016+654)", "22931 SC", "5732 SC"]) {
  const rows = f4.rows(sheet);
  const h = rows[0].map((x) => clean(x).toLowerCase());
  const ix = (name) => h.findIndex((x) => x === name);
  const c = { u: ix("udise code"), la: ix("latitude"), lo: ix("longitude"), d: ix("district"), b: ix("block"), n: ix("school name") };
  const pin = h.findIndex((x) => x.startsWith("pincode") || x === "pin code");
  for (const r of rows.slice(1)) {
    const udise = normUdise(r[c.u]);
    if (!udise) continue;
    const xy = pickCoords(r[c.la], r[c.lo]);
    let rec = db.get(udise);
    if (!rec) {
      rec = { u: udise, n: clean(r[c.n]), d: clean(r[c.d]), b: clean(r[c.b]), t: sheet.includes("HTL") ? "HTL" : "SC", la: null, lo: null, sb: 0, p: "" };
      db.set(udise, rec);
    }
    if (rec.la === null && xy) { rec.la = xy[0]; rec.lo = xy[1]; stats.fromSecondary++; }
    if (!rec.p && pin >= 0 && /^\d{6}$/.test(clean(r[pin]))) { rec.p = clean(r[pin]); stats.pincodeAdded++; }
  }
}
{
  const rows = f4.rows("8209 HTL");
  const h = rows[0].map((x) => clean(x).toLowerCase());
  const u = h.findIndex((x) => x.startsWith("udise")), p = h.findIndex((x) => x.startsWith("pincode"));
  for (const r of rows.slice(1)) {
    const rec = db.get(normUdise(r[u]));
    if (rec && !rec.p && /^\d{6}$/.test(clean(r[p]))) { rec.p = clean(r[p]); stats.pincodeAdded++; }
  }
}
f4.cleanup();

// ---- 2a. Apply reviewed GPS corrections (tools/gps-corrections.csv) ----
stats.correctionsApplied = 0;
if (fs.existsSync("tools/gps-corrections.csv")) {
  for (const line of fs.readFileSync("tools/gps-corrections.csv", "utf8").split(/\r?\n/).slice(1)) {
    const [udise, lat, lng] = line.trim().split(",");
    const rec = db.get((udise || "").trim());
    const xy = rec && pickCoords(lat, lng);
    if (xy) { rec.la = xy[0]; rec.lo = xy[1]; stats.correctionsApplied++; }
  }
}

// ---- 2b. Drop GPS that is >150 km from its district's median (bad source data) ----
{
  const med = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1];
  const rad = (x) => (x * Math.PI) / 180;
  const km = (a, b, c, d) => 2 * 6371 * Math.asin(Math.sqrt(Math.sin(rad(c - a) / 2) ** 2 + Math.cos(rad(a)) * Math.cos(rad(c)) * Math.sin(rad(d - b) / 2) ** 2));
  const byDist = new Map();
  for (const s of db.values()) if (s.la !== null) (byDist.get(s.d) || byDist.set(s.d, []).get(s.d)).push(s);
  stats.outliersDropped = 0;
  for (const rs of byDist.values()) {
    const la = med(rs.map((r) => r.la)), lo = med(rs.map((r) => r.lo));
    for (const r of rs) if (km(la, lo, r.la, r.lo) > 150) { r.la = r.lo = null; stats.outliersDropped++; }
  }
}

// ---- 3. Write compact file: columns + row arrays ----
const cols = ["udise", "name", "district", "block", "type", "lat", "lng", "smartboards", "pincode"];
const list = [...db.values()].sort((a, b) => (a.u < b.u ? -1 : 1));
const data = list.map((s) => [s.u, s.n, s.d, s.b, s.t, s.la, s.lo, s.sb, s.p]);
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, JSON.stringify({ version: new Date().toISOString().slice(0, 10), cols, data }));

const withGps = list.filter((s) => s.la !== null).length;
console.log({ ...stats, schools: list.length, withGps, withoutGps: list.length - withGps, bytes: fs.statSync(outFile).size });
