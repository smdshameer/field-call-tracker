// Per-ticket changes sent by the app (POST /api/calls/changes), applied to the list the server holds now,
// so one person's save cannot undo another's. Ops, in order:
//   { op: "add", call }                                     call.clientKey makes a retry harmless
//   { op: "set", id, district, key?, set: {} }              only the fields that changed
//   { op: "del", id, district, key? }
const SERVER_FIELDS = ["id", "clientKey", "ownerId", "ownerName"];   // never changed by a "set"

export const maxCallId = (calls) => (calls || []).reduce((m, c) => Math.max(m, Number(c && c.id) || 0), 0);

function find(list, op, districtKey) {
  if (op.key) return list.findIndex((c) => c.clientKey === op.key);
  // the district must match too: after a renumbering the same number can belong to another district's ticket
  return list.findIndex((c) => String(c.id) === String(op.id) && (!c.district || districtKey(c.district) === districtKey(op.district)));
}

const fieldsOf = (obj) => Object.fromEntries(Object.entries(obj || {}).filter(([k]) => !SERVER_FIELDS.includes(k)));

/** Returns a new list. `allowed(district)` says whether this person may touch tickets of that district. */
export function applyChanges(existing, ops, { allowed, districtKey, canDelete, maxId: highest }) {
  const calls = existing.slice();
  const renumbered = {};
  let refused = 0, missing = 0, maxId = Math.max(maxCallId(calls), highest || 0);   // `existing` may be only part of the list

  const update = (i, set) => {
    const next = { ...calls[i], ...fieldsOf(set) };
    if (!allowed(calls[i].district) || !allowed(next.district)) { refused++; return; }
    calls[i] = next;
  };

  for (const op of Array.isArray(ops) ? ops : []) {
    if (op && op.op === "add" && op.call) {
      const { ownerId, ownerName, ...call } = op.call;
      const known = call.clientKey ? calls.findIndex((c) => c.clientKey === call.clientKey) : -1;
      if (known !== -1) { update(known, call); renumbered[call.clientKey] = calls[known].id; continue; }
      if (!allowed(call.district)) { refused++; continue; }
      const wanted = Number(call.id);
      if (!(wanted > 0) || calls.some((c) => Number(c.id) === wanted)) {
        call.id = maxId + 1;
        if (call.clientKey) renumbered[call.clientKey] = call.id;
      }
      maxId = Math.max(maxId, Number(call.id));
      calls.unshift(call);
    } else if (op && (op.op === "set" || op.op === "del")) {
      const i = find(calls, op, districtKey);
      if (i === -1) { if (op.op === "set") missing++; continue; }   // deleting twice is fine
      if (op.op === "set") update(i, op.set);
      else if (canDelete !== false && allowed(calls[i].district)) calls.splice(i, 1);   // only the Reporting Head deletes
      else refused++;
    }
  }
  return { calls, renumbered, refused, missing };
}

/**
 * Older versions let two districts use the same ticket number. The oldest entry (nearest the end of the list) keeps it,
 * the others get new numbers. An owner stored under "i<number>" moves with the ticket whose district that engineer covers.
 */
export function repairDuplicateIds(calls, owners, covers) {
  const seen = new Map();
  let maxId = maxCallId(calls), repaired = 0, ownersChanged = false;
  const out = calls.slice();
  for (let i = out.length - 1; i >= 0; i--) {
    const id = Number(out[i].id);
    if (!id) continue;
    if (!seen.has(id)) { seen.set(id, i); continue; }
    const kept = out[seen.get(id)];
    out[i] = { ...out[i], id: ++maxId };
    repaired++;
    const o = owners["i" + id];
    if (o && !out[i].ticketId && !covers(o.uid, kept.district) && covers(o.uid, out[i].district)) {
      owners["i" + maxId] = o;
      delete owners["i" + id];
      ownersChanged = true;
    }
  }
  return { calls: out, repaired, ownersChanged };
}
