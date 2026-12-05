// Where the ticket list, the ticket owners and the activity feed live.
// Normally KV (one value per list). With the D1 binding `DB` and the var TICKET_STORE="d1": one row per ticket
// (server/schema.sql). The first D1 request copies the KV data across and leaves KV untouched.
// D1 saves are compare-and-swap on the version: a save worked out from an old list is cancelled and worked out again,
// so two people saving at once cannot undo each other.
const CALLS_KEY = "central_db_v2";
const OWNERS = "ticket_owners_v1";
const ACTIVITY = "activity_v1";
const MAX_ACTIVITY = 400;
const CHUNK = 500000;   // characters per statement: a D1 bound value is limited to 2 MB
const ATTEMPTS = 8;

export const usesD1 = (env) => !!env.DB && env.TICKET_STORE === "d1" && env.AUTH_ENFORCE === "1";   // the old open routes only know KV

const maxId = (calls) => calls.reduce((m, c) => Math.max(m, Number(c && c.id) || 0), 0);
const kvList = async (env) => (await env.CALLS_KV.get(CALLS_KEY, { type: "json" })) || { version: 1, calls: [], updatedAt: Date.now() };
const q = (env, sql, ...args) => (args.length ? env.DB.prepare(sql).bind(...args) : env.DB.prepare(sql));
const rows = (result) => (result && result.results) || [];

/** Every ticket needs its own number: it is the row's key. */
function numbered(calls) {
  const seen = new Set();
  let top = maxId(calls);
  return calls.map((c) => {
    const id = Number(c.id);
    if (Number.isSafeInteger(id) && id > 0 && !seen.has(id)) { seen.add(id); return c; }
    seen.add(++top);
    return { ...c, id: top };
  });
}

function chunks(items) {
  const out = [];
  let part = [], size = 0;
  for (const item of items) {
    const length = JSON.stringify(item).length;
    if (part.length && size + length > CHUNK) { out.push(part); part = []; size = 0; }
    part.push(item);
    size += length;
  }
  if (part.length) out.push(part);
  return out;
}

const upsert = (env, items) => chunks(items).map((part) => q(env,
  "INSERT INTO tickets (id, pos, rev, deleted, district, data) " +
  "SELECT json_extract(value,'$.id'), json_extract(value,'$.pos'), json_extract(value,'$.rev'), 0, json_extract(value,'$.district'), json_extract(value,'$.data') FROM json_each(?1) WHERE true " +
  "ON CONFLICT(id) DO UPDATE SET pos=excluded.pos, rev=excluded.rev, deleted=0, district=excluded.district, data=excluded.data",
  JSON.stringify(part)));
const setMeta = (env, key, v) => q(env, "INSERT INTO meta (key, v) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET v=excluded.v", key, v);
const setDoc = (env, key, value) => q(env, "INSERT INTO docs (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value=excluded.value", key, JSON.stringify(value));
const addActivity = (env, events) => [
  q(env, "INSERT INTO activity (data) SELECT value FROM json_each(?1)", JSON.stringify(events)),
  q(env, "DELETE FROM activity WHERE seq <= (SELECT MAX(seq) FROM activity) - ?1", MAX_ACTIVITY),
];

async function readMeta(env) {
  const m = Object.fromEntries(rows(await q(env, "SELECT key, v FROM meta").all()).map((r) => [r.key, r.v]));
  if (m.version !== undefined) return m;
  await importFromKv(env);
  return readMeta(env);
}

/** The first use of D1: copy what KV holds. If two requests do this at once, the second batch fails and changes nothing. */
async function importFromKv(env) {
  const db = await kvList(env);
  const calls = numbered(db.calls || []);
  // far above KV's number: every phone fetches the whole list once, even if a late save reaches the old storage during the switch
  const kvVersion = Number(db.version) || 0, version = kvVersion + 1000;
  const owners = (await env.CALLS_KV.get(OWNERS, { type: "json" })) || {};
  const activity = (await env.CALLS_KV.get(ACTIVITY, { type: "json" })) || [];
  const items = calls.map((c, i) => ({ id: Number(c.id), pos: calls.length - i, rev: version, district: c.district || "", data: JSON.stringify(c) }));
  try {
    await env.DB.batch([
      q(env, "INSERT INTO meta (key, v) VALUES ('version', ?1)", version),   // fails if already imported
      setMeta(env, "floor", version),
      setMeta(env, "kvVersion", kvVersion),
      setMeta(env, "maxId", maxId(calls)),
      setMeta(env, "updatedAt", Number(db.updatedAt) || Date.now()),
      ...upsert(env, items),
      setDoc(env, OWNERS, owners),
      ...(activity.length ? addActivity(env, activity) : []),
    ]);
  } catch (e) {
    if (!rows(await q(env, "SELECT v FROM meta WHERE key='version'").all()).length) throw e;
  }
}

/** The whole list as one consistent picture, with the stored rows for working out what changed. */
async function snapshot(env) {
  await readMeta(env);
  const [meta, list, owners] = await env.DB.batch([
    q(env, "SELECT key, v FROM meta"),
    q(env, "SELECT id, pos, data FROM tickets WHERE deleted=0"),   // sorted here: ORDER BY would double the rows D1 counts
    q(env, "SELECT value FROM docs WHERE key=?1", OWNERS),
  ]);
  const m = Object.fromEntries(rows(meta).map((r) => [r.key, r.v]));
  const sorted = rows(list).sort((a, b) => b.pos - a.pos || b.id - a.id);
  return {
    db: { version: m.version, updatedAt: m.updatedAt, calls: sorted.map((r) => JSON.parse(r.data)) },
    stored: new Map(sorted.map((r) => [r.id, r])),
    owners: rows(owners).length ? JSON.parse(rows(owners)[0].value) : {},
  };
}

/** {version, calls, updatedAt} */
export async function readList(env) {
  return usesD1(env) ? (await snapshot(env)).db : kvList(env);
}

export async function readOwners(env) {
  if (!usesD1(env)) return (await env.CALLS_KV.get(OWNERS, { type: "json" })) || {};
  await readMeta(env);
  const r = rows(await q(env, "SELECT value FROM docs WHERE key=?1", OWNERS).all());
  return r.length ? JSON.parse(r[0].value) : {};
}

/** The version and highest number without reading any ticket (D1 only). */
export async function readHead(env) {
  const m = await readMeta(env);
  return { version: m.version, floor: m.floor, maxId: m.maxId, kvVersion: m.kvVersion };
}

/** Tickets written or deleted after version `since` (D1 only). */
export async function readSince(env, since) {
  const [meta, list] = await env.DB.batch([
    q(env, "SELECT key, v FROM meta"),
    q(env, "SELECT id, pos, deleted, data FROM tickets WHERE rev > ?1", since),
  ]);
  const m = Object.fromEntries(rows(meta).map((r) => [r.key, r.v]));
  const found = rows(list).sort((a, b) => b.pos - a.pos || b.id - a.id);
  return {
    version: m.version, maxId: m.maxId, updatedAt: m.updatedAt,
    changed: found.filter((r) => !r.deleted).map((r) => JSON.parse(r.data)),
    deleted: found.filter((r) => r.deleted).map((r) => r.id),
  };
}

/**
 * Change the list. `mutate(db, owners)` may run more than once, so it must not write anything itself.
 * It returns { calls, ownersChanged, touch, skip, ...anything }: `owners` is edited in place, `touch` lists tickets
 * to send to phones again although their own fields did not change. Resolves to that result plus { version, before }.
 */
export async function updateList(env, mutate) {
  if (!usesD1(env)) {
    const db = await kvList(env);
    const owners = (await env.CALLS_KV.get(OWNERS, { type: "json" })) || {};
    const out = await mutate(db, owners);
    if (out.skip) return { ...out, version: db.version, before: db.calls };
    if (out.ownersChanged) await env.CALLS_KV.put(OWNERS, JSON.stringify(owners));
    const next = { version: (db.version || 1) + 1, calls: out.calls || db.calls, updatedAt: Date.now() };
    await env.CALLS_KV.put(CALLS_KEY, JSON.stringify(next));
    return { ...out, version: next.version, updatedAt: next.updatedAt, before: db.calls };
  }
  return commit(env, () => snapshot(env), mutate);
}

/** Only the tickets with these numbers or phone keys: a save then costs the same however long the list is (D1 only). */
async function partial(env, ids, keys) {
  await readMeta(env);
  const pick = "SELECT id, pos, data FROM tickets WHERE deleted=0 AND ";
  const [meta, byId, byKey, owners] = await env.DB.batch([
    q(env, "SELECT key, v FROM meta"),
    q(env, pick + "id IN (SELECT value FROM json_each(?1))", JSON.stringify(ids)),
    q(env, pick + "json_extract(data, '$.clientKey') IN (SELECT value FROM json_each(?1))", JSON.stringify(keys)),
    q(env, "SELECT value FROM docs WHERE key=?1", OWNERS),
  ]);
  const m = Object.fromEntries(rows(meta).map((r) => [r.key, r.v]));
  const found = new Map(rows(byId).concat(rows(byKey)).map((r) => [r.id, r]));
  const sorted = [...found.values()].sort((a, b) => b.pos - a.pos || b.id - a.id);
  return {
    db: { version: m.version, updatedAt: m.updatedAt, maxId: m.maxId, calls: sorted.map((r) => JSON.parse(r.data)) },
    stored: new Map(sorted.map((r) => [r.id, r])),
    owners: rows(owners).length ? JSON.parse(rows(owners)[0].value) : {},
    top: (m.version + 1) * 100000,   // above every earlier position, without reading them
    floorId: m.maxId,
  };
}

/** Like updateList, but `mutate` sees only the named tickets (and db.maxId, the highest number in use). */
export async function updateSome(env, { ids, keys }, mutate) {
  return commit(env, () => partial(env, ids, keys), mutate);
}

/** Only what counting each engineer's open tickets needs, without parsing whole tickets. */
export async function readLoadRows(env) {
  if (!usesD1(env)) return (await kvList(env)).calls;
  await readMeta(env);
  return rows(await q(env, "SELECT id, district, json_extract(data, '$.status') AS status, json_extract(data, '$.ticketId') AS ticketId FROM tickets WHERE deleted=0").all());
}

/** Every ticket of these districts, spelled as the tickets spell them (D1 only). */
export async function readDistricts(env, names) {
  const r = await q(env, "SELECT data FROM tickets WHERE deleted=0 AND district IN (SELECT value FROM json_each(?1))", JSON.stringify(names)).all();
  return rows(r).map((x) => JSON.parse(x.data));
}

async function commit(env, load, mutate) {
  for (let attempt = 1; ; attempt++) {
    const { db, stored, owners, top: base, floorId = 0 } = await load();
    const out = await mutate(db, owners);
    if (out.skip) return { ...out, version: db.version, before: db.calls };
    const calls = numbered(out.calls || db.calls);
    const version = db.version + 1, updatedAt = Date.now();
    const touch = new Set((out.touch || []).map(Number));
    // new tickets sit above the stored ones, keeping their order
    let top = (base ?? [...stored.values()].reduce((m, r) => Math.max(m, r.pos), 0)) + calls.filter((c) => !stored.has(Number(c.id))).length;
    const items = [], kept = new Set();
    for (const c of calls) {
      const id = Number(c.id), old = stored.get(id), data = JSON.stringify(c);
      kept.add(id);
      const pos = old ? old.pos : top--;
      if (!old || old.data !== data || touch.has(id)) items.push({ id, pos, rev: version, district: c.district || "", data });
    }
    const gone = [...stored.keys()].filter((id) => !kept.has(id));
    try {
      await env.DB.batch([
        q(env, "INSERT INTO guard (x) SELECT NULL FROM meta WHERE key='version' AND v <> ?1", db.version),
        ...upsert(env, items),
        ...(gone.length ? [q(env, "UPDATE tickets SET deleted=1, rev=?1, data='{}' WHERE id IN (SELECT value FROM json_each(?2))", version, JSON.stringify(gone))] : []),
        ...(out.ownersChanged ? [setDoc(env, OWNERS, owners)] : []),
        setMeta(env, "version", version),
        setMeta(env, "maxId", Math.max(floorId, maxId(calls))),
        setMeta(env, "updatedAt", updatedAt),
      ]);
    } catch (e) {
      if (attempt >= ATTEMPTS || !/NOT NULL/i.test(String(e && e.message))) throw e;
      await new Promise((r) => setTimeout(r, Math.random() * 40 * attempt));
      continue;
    }
    return { ...out, calls, version, updatedAt, before: db.calls, maxId: Math.max(floorId, maxId(calls)) };
  }
}

export async function appendActivity(env, events) {
  if (!events.length) return;
  if (usesD1(env)) { await readMeta(env); await env.DB.batch(addActivity(env, events)); return; }
  const old = (await env.CALLS_KV.get(ACTIVITY, { type: "json" })) || [];
  await env.CALLS_KV.put(ACTIVITY, JSON.stringify(old.concat(events).slice(-MAX_ACTIVITY)));
}

export async function loadActivity(env) {
  if (!usesD1(env)) return (await env.CALLS_KV.get(ACTIVITY, { type: "json" })) || [];
  await readMeta(env);
  return rows(await q(env, "SELECT data FROM activity ORDER BY seq").all()).map((r) => JSON.parse(r.data));
}

/** The D1 data in the shape of the three KV entries, as JSON text (backups and going back to KV). */
export async function exportEntries(env) {
  const { db, owners } = await snapshot(env);
  return { [CALLS_KEY]: JSON.stringify(db), [OWNERS]: JSON.stringify(owners), [ACTIVITY]: JSON.stringify(await loadActivity(env)) };
}

/** Replace the whole list (restoring a backup). Every phone downloads it again. */
export async function replaceList(env, calls, owners) {
  const list = numbered(calls);
  if (!usesD1(env)) {
    const cur = await kvList(env);
    const version = (Number(cur.version) || 0) + 1;
    await env.CALLS_KV.put(CALLS_KEY, JSON.stringify({ version, calls: list, updatedAt: Date.now() }));
    if (owners) await env.CALLS_KV.put(OWNERS, JSON.stringify(owners));
    return version;
  }
  const version = (await readMeta(env)).version + 1;
  await env.DB.batch([
    q(env, "INSERT INTO guard (x) SELECT NULL FROM meta WHERE key='version' AND v <> ?1", version - 1),
    q(env, "UPDATE tickets SET deleted=1, rev=?1, data='{}' WHERE deleted=0", version),
    ...upsert(env, list.map((c, i) => ({ id: Number(c.id), pos: list.length - i, rev: version, district: c.district || "", data: JSON.stringify(c) }))),
    ...(owners ? [setDoc(env, OWNERS, owners)] : []),
    setMeta(env, "version", version),
    setMeta(env, "floor", version),
    setMeta(env, "maxId", maxId(list)),
    setMeta(env, "updatedAt", Date.now()),
  ]);
  return version;
}
