// Activity feed: who changed which ticket and when. Written on every save of the calls list, read by the notification bell.
export const ACTIVITY_KEY = "activity_v1";
const MAX_EVENTS = 400;
const IGNORE = new Set(["ageDays", "warnings", "isDuplicate", "ipAddress"]);   // recalculated by the app, not real edits
const sig = (c) => JSON.stringify(Object.keys(c).filter((k) => !IGNORE.has(k)).sort().map((k) => [k, c[k]]));

/** Compare the stored list with the new one; returns events (new tickets, status changes, other edits). */
export function diffCalls(prev, next, by, byId, now) {
  const before = new Map((prev || []).map((c) => [c.id, c]));
  const added = [], changed = [];
  for (const c of next || []) {
    const old = before.get(c.id);
    if (!old) added.push(c);
    else if (sig(old) !== sig(c)) changed.push([old, c]);
  }
  const events = [];
  const base = { at: now, by: by || "", byId: byId || "" };
  const group = (list, kind, label) => {
    const byDistrict = new Map();
    for (const c of list) { const d = (Array.isArray(c) ? c[1] : c).district || ""; (byDistrict.get(d) || byDistrict.set(d, []).get(d)).push(c); }
    for (const [district, items] of byDistrict) {
      if (items.length > 3) { events.push({ ...base, kind, district, count: items.length, text: items.length + " " + label }); continue; }
      for (const it of items) {
        const c = Array.isArray(it) ? it[1] : it;
        const ev = { ...base, kind, district, callId: c.id, ticketId: c.ticketId || "", school: c.schoolName || "" };
        if (kind === "new") ev.text = "New ticket" + (c.issue ? ": " + String(c.issue).slice(0, 80) : "");
        else if (Array.isArray(it) && it[0].status !== c.status) { ev.kind = "status"; ev.text = "Status: " + (it[0].status || "-") + " \u2192 " + (c.status || "-"); }
        else ev.text = "Ticket details updated";
        events.push(ev);
      }
    }
  };
  group(added, "new", "new tickets");
  group(changed, "update", "tickets updated");
  return events.map((e, i) => ({ ...e, id: now + "-" + i }));
}

export async function appendActivity(env, events) {
  if (!events.length) return;
  const old = (await env.CALLS_KV.get(ACTIVITY_KEY, { type: "json" })) || [];
  await env.CALLS_KV.put(ACTIVITY_KEY, JSON.stringify(old.concat(events).slice(-MAX_EVENTS)));
}

export async function loadActivity(env) {
  return (await env.CALLS_KV.get(ACTIVITY_KEY, { type: "json" })) || [];
}
