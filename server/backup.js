// Daily backup of the live data inside the same KV (a scheduled run copies it; the Reporting Head can also back up now or restore the calls).
// Copies: backup:<YYYY-MM-DD>:<key>; the list of backups is kept in backup_index. The last KEEP daily copies stay; copies taken before a restore or a bulk delete are kept apart.
import { authenticate, json } from "./auth.js";
import { extractPhotos } from "./photos.js";

const EXACT = ["central_db_v2", "ticket_owners_v1", "defect_log_v1", "app_settings", "activity_v1", "auth_users_v1", "ai_reports", "gps_fix"];
const PREFIXES = ["ai_fix:", "hm_fix:", "ai_assign:"];
const INDEX = "backup_index";
const KEEP = 14;
const DAILY = /^\d{4}-\d{2}-\d{2}$/;

async function allKeys(env) {
  const keys = [...EXACT];
  for (const p of PREFIXES) {
    let cursor;
    do {
      const r = await env.CALLS_KV.list({ prefix: p, cursor });
      r.keys.forEach((k) => keys.push(k.name));
      cursor = r.list_complete ? undefined : r.cursor;
    } while (cursor);
  }
  return keys;
}

/** Copies the data under backup:<label>:<key>. label = a date (daily copy) or "before-restore-<date-time>". */
export async function runBackup(env, label, only) {
  const day = label || new Date().toISOString().slice(0, 10);
  let n = 0, bytes = 0;
  for (const k of only || (await allKeys(env))) {
    const v = await env.CALLS_KV.get(k);
    if (v == null) continue;
    await env.CALLS_KV.put("backup:" + day + ":" + k, v);
    n++; bytes += v.length;
  }
  let index = (await env.CALLS_KV.get(INDEX, { type: "json" })) || [];
  index = index.filter((b) => b.date !== day);
  index.unshift({ date: day, at: Date.now(), keys: n, bytes });
  // keep the newest KEEP daily copies; restore snapshots are removed after KEEP of them
  const daily = index.filter((b) => DAILY.test(b.date)).sort((a, b) => b.date.localeCompare(a.date));
  const other = index.filter((b) => !DAILY.test(b.date)).sort((a, b) => b.at - a.at);
  const drop = [...daily.slice(KEEP), ...other.slice(KEEP)];
  for (const b of drop) {
    let cursor;
    do {
      const r = await env.CALLS_KV.list({ prefix: "backup:" + b.date + ":", cursor });
      for (const k of r.keys) await env.CALLS_KV.delete(k.name);
      cursor = r.list_complete ? undefined : r.cursor;
    } while (cursor);
  }
  const dropSet = new Set(drop.map((b) => b.date));
  await env.CALLS_KV.put(INDEX, JSON.stringify(index.filter((b) => !dropSet.has(b.date)).sort((a, b) => b.at - a.at)));
  return { date: day, keys: n, bytes };
}

export async function handleBackupRoutes(request, env, url) {
  const p = url.pathname;
  if (!p.startsWith("/api/backups")) return null;
  const J = (d, s = 200) => json(request, env, d, s);
  const session = await authenticate(request, env);
  if (!session) return J({ success: false, error: "Unauthorized" }, 401);
  if (session.role !== "REPORTING_HEAD") return J({ success: false, error: "Forbidden" }, 403);

  if (p === "/api/backups" && request.method === "GET") {
    return J({ success: true, backups: (await env.CALLS_KV.get(INDEX, { type: "json" })) || [], keep: KEEP });
  }
  if (p === "/api/backups/run" && request.method === "POST") {
    return J({ success: true, ...(await runBackup(env)) });
  }
  // a safety copy under its own name, so the nightly copy of the same day is never overwritten by data with tickets missing
  if (p === "/api/backups/before-delete" && request.method === "POST") {
    const stamp = "before-delete-" + new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
    return J({ success: true, safetyCopy: stamp, ...(await runBackup(env, stamp, ["central_db_v2", "ticket_owners_v1"])) });   // only what a restore reads: spares free-plan writes
  }
  // Put the calls (and who owns them) back to how they were on a backed-up day. A copy of today's data is taken first.
  if (p === "/api/backups/restore-calls" && request.method === "POST") {
    const b = await request.json().catch(() => ({}));
    const date = String(b.date || "");
    if (!/^[\w-]{8,40}$/.test(date)) return J({ success: false, error: "Bad request" }, 400);
    const saved = await env.CALLS_KV.get("backup:" + date + ":central_db_v2", { type: "json" });
    if (!saved || !Array.isArray(saved.calls)) return J({ success: false, error: "That backup has no calls" }, 404);
    const stamp = "before-restore-" + new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
    await runBackup(env, stamp);
    const cur = (await env.CALLS_KV.get("central_db_v2", { type: "json" })) || { version: 1 };
    const next = { ...saved, calls: (await extractPhotos(env, saved.calls)).calls, version: Math.max(Number(saved.version) || 0, Number(cur.version) || 0) + 1, updatedAt: Date.now() };
    await env.CALLS_KV.put("central_db_v2", JSON.stringify(next));
    const owners = await env.CALLS_KV.get("backup:" + date + ":ticket_owners_v1");
    if (owners != null) await env.CALLS_KV.put("ticket_owners_v1", owners);
    return J({ success: true, restored: saved.calls.length, version: next.version, safetyCopy: stamp });
  }
  return J({ success: false, error: "Not found" }, 404);
}
