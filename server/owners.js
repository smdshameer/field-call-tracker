// Ticket owners for districts shared by several engineers.
// Owners live in their own KV key, NOT inside the calls: engineer saves replace whole tickets, so a stale phone would wipe owners stored there.
// Key: the portal ticket number when there is one (survives a re-import), else the call id.
export const OWNERS_KEY = "ticket_owners_v1";
export const ticketKey = (c) => (c && c.ticketId ? "t" + c.ticketId : "i" + (c && c.id));
const isOpen = (c) => c.status !== "Completed";

/** Engineers (not switched off) whose profile or assigned districts include this district. */
export function coveringEngineers(users, district, districtKey) {
  const k = districtKey(district);
  return users.filter((u) => u.role === "FIELD_ENGINEER" && !u.disabled && [u.district].concat(Array.isArray(u.districts) ? u.districts : []).some((d) => districtKey(d) === k));
}

/** Remove owner fields a client may have echoed back (they are re-added from the owners store on every read). */
export function stripOwners(calls) {
  return (calls || []).map((c) => { if (c && ("ownerId" in c || "ownerName" in c)) { const { ownerId, ownerName, ...rest } = c; return rest; } return c; });
}

/** Add ownerId / ownerName to calls; owners who no longer cover the ticket's district or are switched off are ignored. */
export function overlayOwners(calls, owners, users, districtKey) {
  const byId = new Map(users.map((u) => [u.id, u]));
  return calls.map((c) => {
    const o = owners[ticketKey(c)];
    const u = o && byId.get(o.uid);
    if (!u || u.disabled || !coveringEngineers([u], c.district, districtKey).length) return c;
    return { ...c, ownerId: u.id, ownerName: u.name };
  });
}

/**
 * Open tickets each engineer is responsible for, per district key: tickets they own, plus open tickets of districts only they cover.
 * Tickets of shared districts that nobody owns yet count for no one.
 */
export function loadsByEngineer(calls, owners, users, districtKey) {
  const byId = new Map(users.map((u) => [u.id, u]));
  const out = {};
  const add = (uid, dk) => { (out[uid] || (out[uid] = {}))[dk] = ((out[uid] || {})[dk] || 0) + 1; };
  const coverCache = new Map();
  for (const c of calls) {
    if (!isOpen(c)) continue;
    const dk = districtKey(c.district);
    let cover = coverCache.get(dk);
    if (!cover) { cover = coveringEngineers(users, c.district, districtKey); coverCache.set(dk, cover); }
    const o = owners[ticketKey(c)];
    const u = o && byId.get(o.uid);
    if (u && !u.disabled && cover.some((e) => e.id === u.id)) add(u.id, dk);
    else if (cover.length === 1) add(cover[0].id, dk);
  }
  return out;
}

function gps(s) {
  const m = String(s || "").match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
  return m ? { lat: parseFloat(m[1]), lng: parseFloat(m[2]) } : null;
}
function km(a, b) {
  const rad = (x) => (x * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

/**
 * Give tickets of shared districts to an engineer automatically.
 * With school GPS (coordsOf) and at least two covering engineers who have a base saved: the engineer with the NEAREST base.
 * Otherwise (no school GPS, or fewer than two bases): the engineer with the fewest open tickets (counted over all their districts, single-engineer districts included).
 */
export function autoOwnNew(newCalls, allCalls, owners, users, districtKey, coordsOf) {
  const load = new Map();
  const per = loadsByEngineer(allCalls, owners, users, districtKey);
  for (const uid of Object.keys(per)) load.set(uid, Object.values(per[uid]).reduce((a, n) => a + n, 0));
  const assigned = [];
  for (const c of newCalls) {
    if (owners[ticketKey(c)]) continue;
    const cover = coveringEngineers(users, c.district, districtKey);
    if (cover.length < 2) continue;   // only shared districts are split
    const spot = coordsOf ? coordsOf(c.udise) : null;
    const based = cover.map((u) => ({ u, base: gps(u.homeGps) })).filter((x) => x.base);
    let pick;
    if (spot && based.length >= 2) pick = based.map((x) => ({ u: x.u, d: km(spot, x.base) })).sort((a, b) => a.d - b.d)[0].u;
    else { cover.sort((a, b) => (load.get(a.id) || 0) - (load.get(b.id) || 0)); pick = cover[0]; }
    owners[ticketKey(c)] = { uid: pick.id, name: pick.name, by: "auto", at: Date.now() };
    load.set(pick.id, (load.get(pick.id) || 0) + 1);
    assigned.push({ call: c, name: pick.name });
  }
  return assigned;
}

/** Activity events for a list of {call, name} assignments (grouped when many). */
export function ownerEvents(list, by, byId, now) {
  const groups = new Map();
  for (const a of list) { const k = (a.call.district || "") + "|" + a.name; (groups.get(k) || groups.set(k, []).get(k)).push(a); }
  const events = [];
  for (const [, items] of groups) {
    const district = items[0].call.district || "", name = items[0].name;
    const base = { at: now, by: by || "", byId: byId || "", kind: "owner", district };
    if (items.length > 3) events.push({ ...base, count: items.length, text: items.length + " tickets assigned to " + name });
    else for (const it of items) events.push({ ...base, callId: it.call.id, ticketId: it.call.ticketId || "", school: it.call.schoolName || "", text: "Assigned to " + name });
  }
  return events.map((e, i) => ({ ...e, id: now + "-o" + i }));
}

/** May this session set the owner of this call to targetUid (null = clear)? Head: any engineer. Engineer: only within a district they cover, to a colleague who covers it too. */
export function mayAssign(session, isHead, users, call, targetUid, districtKey) {
  if (isHead) return true;
  const cover = coveringEngineers(users, call.district, districtKey);
  if (!cover.some((u) => u.id === session.uid)) return false;
  return targetUid === null || cover.some((u) => u.id === targetUid);
}
