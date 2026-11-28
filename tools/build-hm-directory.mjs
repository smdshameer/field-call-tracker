// Builds the headmaster (HM) contact directory: one private JSON file per district.
// Usage: node tools/build-hm-directory.mjs "D:/School Datas"
// Output: private/hm-directory/<DISTRICT>.json + _index.json   (git-ignored: contains phone numbers)
// Only the HM's name and mobile are exported (no teacher numbers).
import fs from "node:fs";
import path from "node:path";
import { readWorkbook } from "./xlsx-lite.mjs";

const dir = process.argv[2] || "D:/School Datas";
const outDir = "private/hm-directory";
const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const udiseOf = (v) => { const s = clean(v); return /^\d{11}$/.test(s) ? s : ""; };
const phoneOf = (v) => { const d = String(v ?? "").replace(/\D/g, "").slice(-10); return /^[6-9]\d{9}$/.test(d) ? d : ""; };
const pretty = (s) => clean(s).toLowerCase().replace(/(^|[\s.(-])([a-z])/g, (_, a, b) => a + b.toUpperCase());
const junkName = (s) => !s || /^(na|n\/a|nil|-|none)$/i.test(s.trim());

const hm = new Map();   // udise -> { name, phone, district, src }
const stats = { fromMaster: 0, fromAddressSheets: 0, noName: 0 };

// 1. master list: "NAME - 9876543210"
const f2 = readWorkbook(path.join(dir, "HTL and SB contact details.xlsx"));
const m = f2.rows("School List of HTL & SB"); f2.cleanup();
const h = m[0].map((x) => clean(x).toLowerCase());
const iU = h.findIndex((x) => x.startsWith("udise")), iD = h.findIndex((x) => x.startsWith("district name")), iHM = h.findIndex((x) => x.startsWith("hm contact"));
const districtOf = new Map();
for (const r of m.slice(1)) {
  const u = udiseOf(r[iU]); if (!u) continue;
  districtOf.set(u, clean(r[iD]));
  const raw = clean(r[iHM]); const phone = phoneOf(raw); if (!phone) continue;
  const name = clean(raw.replace(/[-\u2013]?\s*\+?\d[\d\s]{8,}\s*$/, ""));
  hm.set(u, { name: junkName(name) ? "" : pretty(name), phone, district: districtOf.get(u) });
  stats.fromMaster++;
}

// 2. address sheets: fill schools the master has no HM number for
const f4 = readWorkbook(path.join(dir, "SB HTL school address details.xlsx"));
for (const sheet of ["22931 SC", "5732 SC", "1670 HTL (1016+654)"]) {
  const rows = f4.rows(sheet);
  const hh = rows[0].map((x) => clean(x).toLowerCase());
  const iu = hh.findIndex((x) => x === "udise code"), iname = hh.findIndex((x) => x === "hm name"), iph = hh.findIndex((x) => x === "hm mobile number"), id = hh.findIndex((x) => x === "district");
  for (const r of rows.slice(1)) {
    const u = udiseOf(r[iu]); const phone = phoneOf(r[iph]);
    if (!u || !phone || hm.has(u)) continue;
    const name = clean(r[iname]);
    hm.set(u, { name: junkName(name) ? "" : pretty(name), phone, district: districtOf.get(u) || clean(r[id]) });
    stats.fromAddressSheets++;
  }
}
f4.cleanup();

// 3. write per district
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });
const byD = new Map();
for (const [u, v] of hm) { if (!v.name) stats.noName++; const k = clean(v.district).toUpperCase(); (byD.get(k) || byD.set(k, []).get(k)).push([u, v.name, v.phone]); }
const index = [];
for (const [d, rows] of [...byD].sort()) {
  rows.sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const file = d.replace(/[^A-Z0-9]+/g, "_") + ".json";
  fs.writeFileSync(path.join(outDir, file), JSON.stringify({ district: d, cols: ["udise", "name", "phone"], data: rows }));
  index.push({ district: d, file, schools: rows.length });
}
fs.writeFileSync(path.join(outDir, "_index.json"), JSON.stringify(index));
console.log({ ...stats, schoolsWithHm: hm.size, districts: index.length });
