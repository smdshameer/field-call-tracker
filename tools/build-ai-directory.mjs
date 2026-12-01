// Builds the AI (Administrator cum Instructor, hired by the government) directory from the Excel files, one private JSON file per district.
// Usage: node tools/build-ai-directory.mjs "D:/School Datas"
// Output: private/ai-directory/<DISTRICT>.json + private/ai-directory/_index.json   (git-ignored: contains phone numbers)
import fs from "node:fs";
import path from "node:path";
import { readWorkbook } from "./xlsx-lite.mjs";

const dir = process.argv[2] || "D:/School Datas";
const outDir = "private/ai-directory";

const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const udiseOf = (v) => { const s = clean(v); if (/^\d{11}$/.test(s)) return s; if (/e\+?\d+$/i.test(s)) { const n = String(Math.round(Number(s))); return /^\d{11}$/.test(n) ? n : ""; } return ""; };
const phoneOf = (v) => { const d = String(v ?? "").replace(/\D/g, ""); const t = d.slice(-10); return /^[6-9]\d{9}$/.test(t) ? t : ""; };
const nameKey = (s) => clean(s).toLowerCase().replace(/[^a-z]/g, "");
const pretty = (s) => clean(s).toLowerCase().replace(/(^|[\s.(-])([a-z])/g, (_, a, b) => a + b.toUpperCase());
const distKey = (s) => clean(s).toUpperCase().replace(/^THE /, "").replace(/KKUDI/g, "KUDI").replace(/KANCHEEPURAM/g, "KANCHIPURAM").replace(/VILLUPURAM|VILUPPURAM/g, "VILUPPURAM");

// ---- read sources ----
const f1 = readWorkbook(path.join(dir, "AI's Contact Details - 2025.xlsx"));
const fileRows = f1.rows("Sheet1").slice(1); f1.cleanup();
const f4 = readWorkbook(path.join(dir, "SB HTL school address details.xlsx"));
const sheetRows = f4.rows("AI").slice(1); f4.cleanup();
const f2 = readWorkbook(path.join(dir, "HTL and SB contact details.xlsx"));
const master = f2.rows("School List of HTL & SB"); f2.cleanup();
const mh = master[0].map((x) => clean(x).toLowerCase());
const mU = mh.findIndex((x) => x.startsWith("udise")), mD = mh.findIndex((x) => x.startsWith("district name")), mB = mh.findIndex((x) => x.startsWith("block")), mN = mh.findIndex((x) => x.startsWith("school name")), mAI = mh.findIndex((x) => x.startsWith("ai contact"));
const masterInfo = new Map();
for (const r of master.slice(1)) { const u = udiseOf(r[mU]); if (u) masterInfo.set(u, { district: clean(r[mD]), block: clean(r[mB]), name: clean(r[mN]), aiPhone: phoneOf(r[mAI]) }); }

// A: contact list (the people with phone numbers)
const A = fileRows.map((r) => ({ id: clean(r[1]), district: clean(r[2]), udise: udiseOf(r[3]), school: clean(r[4]), name: clean(r[5]), phone: phoneOf(r[6]) })).filter((a) => a.id);
const aByUdise = new Map();
for (const a of A) { if (!a.udise) continue; (aByUdise.get(a.udise) || aByUdise.set(a.udise, []).get(a.udise)).push(a); }
const aByDistName = new Map();
for (const a of A) { const k = distKey(a.district) + "|" + nameKey(a.name); (aByDistName.get(k) || aByDistName.set(k, []).get(k)).push(a); }

// H: hub/spoke assignment sheet
const H = sheetRows.map((r) => ({
  district: clean(r[1]), block: clean(r[3]), hub: udiseOf(r[4]), sheetId: clean(r[5]), name: clean(r[6]),
  spokes: [...new Set(r.slice(8).map(udiseOf).filter(Boolean))],
})).filter((h) => h.hub || h.name);

// ---- link H -> A ----
const used = new Set();
const stats = { assignmentRows: H.length, linkedByHubAndName: 0, linkedByHubOnly: 0, linkedByNameInDistrict: 0, unlinked: 0, unlinkedPhoneFromMaster: 0 };
const ais = new Map(); // key -> ai
const ensure = (a) => { if (!ais.has(a.id)) ais.set(a.id, { id: a.id, name: pretty(a.name), phone: a.phone, district: a.district, hub: a.udise, hubName: a.school, block: "", spokes: [], linked: false }); return ais.get(a.id); };

for (const h of H) {
  let hit = null;
  const cands = (aByUdise.get(h.hub) || []).filter((a) => !used.has(a.id));
  if (cands.length) {
    hit = cands.find((a) => nameKey(a.name) === nameKey(h.name));
    if (hit) stats.linkedByHubAndName++;
    else if (cands.length === 1) { hit = cands[0]; stats.linkedByHubOnly++; }
  }
  if (!hit) {
    const byName = (aByDistName.get(distKey(h.district) + "|" + nameKey(h.name)) || []).filter((a) => !used.has(a.id));
    if (byName.length === 1) { hit = byName[0]; stats.linkedByNameInDistrict++; }
  }
  if (hit) {
    used.add(hit.id);
    const ai = ensure(hit);
    ai.hub = h.hub || ai.hub; ai.block = h.block; ai.spokes = h.spokes; ai.linked = true;
  } else {
    stats.unlinked++;
    const m = masterInfo.get(h.hub);
    ais.set("H" + h.sheetId + "-" + h.hub, { id: h.sheetId, name: pretty(h.name), phone: "", district: h.district, hub: h.hub, hubName: (m && m.name) || "", block: h.block, spokes: h.spokes, linked: false });
  }
}
// contact-list people who never appeared in the assignment sheet (hub only, no spokes)
for (const a of A) if (!used.has(a.id) && !ais.has(a.id)) ensure(a);

// ---- merge entries that are clearly the same person (same phone AND same hub school) ----
stats.mergedDuplicates = 0;
{
  const seen = new Map();
  for (const [key, ai] of [...ais]) {
    if (!ai.phone) continue;
    const k = ai.phone + "|" + ai.hub;
    const keep = seen.get(k);
    if (!keep) { seen.set(k, ai); continue; }
    const winner = /^AI/.test(keep.id) ? keep : /^AI/.test(ai.id) ? ai : keep;
    const loser = winner === keep ? ai : keep;
    winner.spokes = [...new Set([...winner.spokes, ...loser.spokes])];
    winner.block = winner.block || loser.block;
    for (const [kk, v] of ais) if (v === loser) ais.delete(kk);
    seen.set(k, winner);
    stats.mergedDuplicates++;
  }
}

// ---- phone fallback from the school master: only when it is unambiguous (one person at the hub still has no phone and the master number is not already theirs) ----
{
  const byHub = new Map();
  for (const ai of ais.values()) (byHub.get(ai.hub) || byHub.set(ai.hub, []).get(ai.hub)).push(ai);
  for (const [hub, list] of byHub) {
    const m = masterInfo.get(hub);
    if (!m || !m.aiPhone) continue;
    if (list.some((a) => a.phone === m.aiPhone)) continue;
    const noPhone = list.filter((a) => !a.phone);
    if (noPhone.length === 1) { noPhone[0].phone = m.aiPhone; stats.unlinkedPhoneFromMaster++; }
  }
}

// ---- fill hub names / blocks from the school master ----
for (const ai of ais.values()) {
  const m = masterInfo.get(ai.hub);
  if (m) { ai.hubName = m.name || ai.hubName; ai.block = ai.block || m.block; ai.district = m.district || ai.district; }
}

// ---- schools the master lists an AI number for, but that no sheet assigns: attach them to the AI with that exact number ----
stats.attachedFromMaster = 0;
{
  const byPhone = new Map();
  for (const ai of ais.values()) if (ai.phone) (byPhone.get(ai.phone) || byPhone.set(ai.phone, []).get(ai.phone)).push(ai);
  const have = new Set();
  for (const ai of ais.values()) if (ai.phone) { if (ai.hub) have.add(ai.hub); ai.spokes.forEach((x) => have.add(x)); }
  for (const [udise, m] of masterInfo) {
    if (have.has(udise) || !m.aiPhone) continue;
    const owners = byPhone.get(m.aiPhone) || [];
    const pick = owners.find((o) => clean(o.district).toUpperCase() === clean(m.district).toUpperCase()) || null;   // same district only
    if (pick) { pick.spokes.push(udise); stats.attachedFromMaster++; }
  }
}

// ---- schools without any AI, per district (shown in the admin tab; live counts come from the app) ----
const uncoveredByDistrict = new Map();
{
  const have = new Set();
  for (const ai of ais.values()) if (ai.phone) { if (ai.hub) have.add(ai.hub); ai.spokes.forEach((x) => have.add(x)); }
  for (const [udise, m] of masterInfo) if (!have.has(udise)) { const k = clean(m.district).toUpperCase(); uncoveredByDistrict.set(k, (uncoveredByDistrict.get(k) || 0) + 1); }
}

// ---- write per district ----
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });
const byDistrict = new Map();
for (const ai of ais.values()) { const k = clean(ai.district).toUpperCase(); (byDistrict.get(k) || byDistrict.set(k, []).get(k)).push(ai); }
const index = [];
for (const [d, list] of [...byDistrict].sort()) {
  list.sort((x, y) => (x.block + x.name).localeCompare(y.block + y.name));
  const rows = list.map((a) => [a.id, a.name, a.phone, a.hub, a.hubName, a.block, a.spokes]);
  const file = d.replace(/[^A-Z0-9]+/g, "_") + ".json";
  fs.writeFileSync(path.join(outDir, file), JSON.stringify({ district: d, cols: ["id", "name", "phone", "hub", "hubName", "block", "spokes"], data: rows }));
  index.push({ district: d, file, ais: rows.length, noPhone: list.filter((a) => !a.phone).length, uncovered: uncoveredByDistrict.get(d) || 0 });
}
fs.writeFileSync(path.join(outDir, "_index.json"), JSON.stringify(index));

// ---- report ----
const all = [...ais.values()];
const covered = new Set();
for (const a of all) { if (a.phone) { if (a.hub) covered.add(a.hub); for (const s of a.spokes) covered.add(s); } }
console.log({
  contactListPeople: A.length, ...stats,
  totalAIs: all.length, withPhone: all.filter((a) => a.phone).length, withoutPhone: all.filter((a) => !a.phone).length,
  districts: index.length, schoolsInMaster: masterInfo.size, schoolsWithAIPhone: [...covered].filter((u) => masterInfo.has(u)).length,
});

// ---- gap reports (no phone numbers inside, safe to share) ----
fs.mkdirSync("reports", { recursive: true });
const q = (v) => '"' + String(v ?? "").replace(/"/g, '""') + '"';
fs.writeFileSync("reports/ai-missing-phone.csv",
  ["AI id,AI name,District,Block,Hub UDISE,Hub school,Spoke schools"]
    .concat(all.filter((a) => !a.phone).map((a) => [q(a.id), q(a.name), q(a.district), q(a.block), a.hub, q(a.hubName), a.spokes.length].join(","))).join("\n"));
const noAi = [...masterInfo].filter(([u]) => !covered.has(u));
fs.writeFileSync("reports/schools-without-ai.csv",
  ["UDISE,School,District,Block"].concat(noAi.map(([u, m]) => [u, q(m.name), q(m.district), q(m.block)].join(","))).join("\n"));
console.log("reports: ai-missing-phone.csv (" + all.filter((a) => !a.phone).length + "), schools-without-ai.csv (" + noAi.length + ")");
