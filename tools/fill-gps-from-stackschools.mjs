// Fills schools that have NO GPS in public/data/schools.json from stackschools.com (one polite request each).
// A value is accepted only if it is inside Tamil Nadu and within 60 km of the school's block centre (or district centre when the block is too small).
// Usage: node tools/fill-gps-from-stackschools.mjs   -> prints the accepted rows as CSV lines for tools/gps-corrections.csv
import fs from "node:fs";

const data = JSON.parse(fs.readFileSync("public/data/schools.json", "utf8"));
const all = data.data;
const rad = (x) => (x * Math.PI) / 180;
const km = (a, b, c, d) => 2 * 6371 * Math.asin(Math.sqrt(Math.sin(rad(c - a) / 2) ** 2 + Math.cos(rad(a)) * Math.cos(rad(c)) * Math.sin(rad(d - b) / 2) ** 2));
const med = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1];
const centre = (rows) => (rows.length >= 5 ? [med(rows.map((r) => r[5])), med(rows.map((r) => r[6]))] : null);

const missing = all.filter((r) => r[5] === null);
console.error(`schools without GPS: ${missing.length}`);
const out = [], rejected = [], none = [];
for (const r of missing) {
  const u = r[0];
  let rec = null;
  try {
    const res = await fetch(`https://stackschools.com/schools/${u}/`, { headers: { "User-Agent": "Mozilla/5.0 (school GPS data check)" } });
    if (res.status === 503) { console.error("site closed (503), stopping"); break; }
    const m = (await res.text()).match(/latLng\(\s*(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)\s*\)/);
    if (m) rec = [parseFloat(m[1]), parseFloat(m[2])];
  } catch (e) { /* skip */ }
  if (!rec) none.push(u);
  else {
    const [la, lo] = rec;
    const inTN = la > 7.9 && la < 13.7 && lo > 76.1 && lo < 80.5;
    const blockRows = all.filter((x) => x[0].slice(0, 6) === u.slice(0, 6) && x[5] !== null);
    const c = centre(blockRows) || centre(all.filter((x) => x[2] === r[2] && x[5] !== null));
    const d = c ? km(la, lo, c[0], c[1]) : 999;
    if (inTN && d <= 60) out.push(`${u},${la},${lo},"${r[1].replace(/"/g, "'")}","StackSchools (${d.toFixed(0)} km from block centre)",verified on StackSchools`);
    else rejected.push(`${u} ${r[1].slice(0, 30)} stack=${la},${lo} (${d.toFixed(0)} km from centre)`);
  }
  await new Promise((r) => setTimeout(r, 1500));
}
console.error(`accepted ${out.length}, rejected ${rejected.length}, no coordinates on StackSchools ${none.length}`);
rejected.forEach((x) => console.error("  rejected: " + x));
console.log(out.join("\n"));
