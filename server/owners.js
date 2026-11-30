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

/** Give new tickets of shared districts to the covering engineer with the fewest open tickets (counted over all their districts). */
export function autoOwnNew(newCalls, allCalls, owners, users, districtKey) {
  const load = new Map();
  for (const c of allCalls) { const o = owners[ticketKey(c)]; if (o && isOpen(c)) load.set(o.uid, (load.get(o.uid) || 0) + 1); }
  const assigned = [];
  for (const c of newCalls) {
    if (owners[ticketKey(c)]) continue;
    const cover = coveringEngineers(users, c.district, districtKey);
    if (cover.length < 2) continue;   // only shared districts are split
    cover.sort((a, b) => (load.get(a.id) || 0) - (load.get(b.id) || 0));
    const pick = cover[0];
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
