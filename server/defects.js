// Hardware defect log (what an engineer finds broken, missing or needing replacement), shared through the server.
// It used to live only in the browser of whoever typed it, so the Reporting Head never saw an engineer's entries.
export const DEFECTS_KEY = "defect_log_v1";
const MAX = 3000;
const str = (v, n) => String(v == null ? "" : v).replace(/[<>]/g, "").trim().slice(0, n);
const TYPES = ["Faulty", "Broken", "Missing", "Needs Replacement"];

export function cleanDefect(d, by) {
  const defectType = TYPES.includes(d && d.defectType) ? d.defectType : "Faulty";
  return {
    id: /^DEF_[A-Za-z0-9_]{3,40}$/.test((d && d.id) || "") ? d.id : "DEF_" + Date.now() + "_" + Math.floor(Math.random() * 1000),
    udise: str(d && d.udise, 20) || "N/A",
    schoolName: str(d && d.schoolName, 120) || "School",
    district: str(d && d.district, 40),
    labNo: str(d && d.labNo, 40) || "Hi-Tech Lab",
    itemName: str(d && d.itemName, 120) || "Hardware component",
    defectType,
    qty: Math.min(500, Math.max(1, parseInt(d && d.qty, 10) || 1)),
    remarks: str(d && d.remarks, 400),
    reportedBy: str(by, 80) || "Field Engineer",
    reportedDate: /^\d{4}-\d{2}-\d{2}$/.test((d && d.reportedDate) || "") ? d.reportedDate : new Date().toISOString().slice(0, 10),
    callId: d && d.callId != null ? str(d.callId, 20) : "",
  };
}

export async function loadDefects(env) {
  return (await env.CALLS_KV.get(DEFECTS_KEY, { type: "json" })) || [];
}

export async function addDefects(env, records) {
  const all = await loadDefects(env);
  const have = new Set(all.map((r) => r.id));
  const fresh = records.filter((r) => !have.has(r.id));
  if (!fresh.length) return all;
  const next = fresh.concat(all).slice(0, MAX);   // newest first
  await env.CALLS_KV.put(DEFECTS_KEY, JSON.stringify(next));
  return next;
}

export async function removeDefect(env, id) {
  const all = await loadDefects(env);
  const next = all.filter((r) => r.id !== id);
  if (next.length !== all.length) await env.CALLS_KV.put(DEFECTS_KEY, JSON.stringify(next));
  return next.length !== all.length;
}
