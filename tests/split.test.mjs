import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import fs from "node:fs";
import { autoOwnNew, overlayOwners, stripOwners, mayAssign, ownerEvents, ticketKey, coveringEngineers } from "../server/owners.js";
import { districtKey } from "../server/auth.js";

const ctx = {};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync("js/splitPlanner.js", "utf8"), ctx);
const { suggestSplit } = ctx.splitPlanner || ctx.globalThis.splitPlanner;

const north = { id: "n", name: "North", homeGps: "13.20,80.30" };   // north Chennai
const south = { id: "s", name: "South", homeGps: "12.90,80.20" };   // south Chennai
const mk = (id, lat, lng) => ({ id, lat, lng });

test("tickets go to the nearest base", () => {
  const t = [mk(1, 13.19, 80.29), mk(2, 13.18, 80.31), mk(3, 12.91, 80.21), mk(4, 12.92, 80.19)];
  const r = suggestSplit({ tickets: t, engineers: [north, south] });
  assert.equal(r.mode, "distance");
  assert.deepEqual([1, 2, 3, 4].map((i) => r.assign[i]), ["n", "n", "s", "s"]);
});

test("a heavy side is shared out, moving the cheapest tickets first", () => {
  const t = [];
  for (let i = 0; i < 9; i++) t.push(mk(i + 1, 13.19 - i * 0.01, 80.29));   // all nearer North, getting closer to South
  t.push(mk(100, 12.9, 80.2));
  const r = suggestSplit({ tickets: t, engineers: [north, south] });
  assert.ok(r.counts.s >= 3 && r.counts.n >= 3, JSON.stringify(r.counts));
  assert.equal(Object.keys(r.assign).length, 10);
  assert.equal(r.assign[9], "s");   // the one closest to South moved, not the one beside North's base
  assert.equal(r.assign[1], "n");
});

test("existing work elsewhere counts: a busy engineer gets fewer here", () => {
  const t = [mk(1, 13.0, 80.25), mk(2, 13.0, 80.26), mk(3, 13.0, 80.27), mk(4, 13.0, 80.28)];
  const r = suggestSplit({ tickets: t, engineers: [north, south], load: { n: 20, s: 0 } });
  assert.ok(r.counts.s >= 3, JSON.stringify(r.counts));
});

test("an engineer without a base is reported, and with fewer than two bases tickets are dealt by load", () => {
  const t = [mk(1, 13.0, 80.2), mk(2, 13.0, 80.2), mk(3, 13.0, 80.2), mk(4, 13.0, 80.2)];
  const r = suggestSplit({ tickets: t, engineers: [north, { id: "x", name: "NoBase", homeGps: "" }] });
  assert.equal(r.mode, "load");
  assert.deepEqual(r.skipped, ["NoBase"]);
  assert.equal(r.counts.n, 2);
  assert.equal(r.counts.x, 2);
  const r2 = suggestSplit({ tickets: t, engineers: [north, south, { id: "x", name: "NoBase", homeGps: "" }] });
  assert.equal(r2.mode, "distance");
  assert.deepEqual(r2.skipped, ["NoBase"]);
  assert.equal(r2.counts.x, 0);
});

test("tickets without school GPS go to whoever has the fewest", () => {
  const t = [mk(1, 13.19, 80.29), mk(2, 13.18, 80.3), mk(3, null, null), mk(4, null, null)];
  const r = suggestSplit({ tickets: t, engineers: [north, south] });
  assert.equal(Object.keys(r.assign).length, 4);
  assert.ok(r.counts.s >= 2);
});

// ---- server side ----
const users = [
  { id: "a", role: "FIELD_ENGINEER", name: "A", district: "Chennai", districts: ["Chennai", "Kanchipuram"] },
  { id: "b", role: "FIELD_ENGINEER", name: "B", district: "Chennai", districts: ["Chennai"] },
  { id: "c", role: "FIELD_ENGINEER", name: "C", district: "Salem" },
  { id: "d", role: "FIELD_ENGINEER", name: "D", district: "Chennai", disabled: true },
];

test("new tickets in a shared district go to the engineer with the fewest open tickets; single-engineer districts are untouched", () => {
  const old = [{ id: 1, district: "Chennai", status: "Not Started" }, { id: 2, district: "Chennai", status: "Completed" }];
  const owners = { i1: { uid: "a" }, i2: { uid: "a" } };   // completed work does not count as load
  const fresh = [{ id: 3, district: "CHENNAI (EXT. GCC)", status: "Not Started" }, { id: 4, district: "Chennai", status: "Not Started" }, { id: 5, district: "Salem", status: "Not Started" }];
  const given = autoOwnNew(fresh, old.concat(fresh), owners, users, districtKey);
  assert.deepEqual(given.map((g) => g.call.id), [3, 4]);
  assert.equal(owners.i3.uid, "b");     // A has 1 open, B has 0
  assert.equal(owners.i4.uid, "a");     // now 1 each: ties go to the first
  assert.equal(owners.i5, undefined);   // Salem has one engineer
});

test("the disabled engineer is never a candidate", () => {
  assert.deepEqual(coveringEngineers(users, "Chennai", districtKey).map((u) => u.id), ["a", "b"]);
});

test("owners are overlaid on read and stripped from what clients send", () => {
  const calls = [{ id: 1, ticketId: "77", district: "Chennai" }, { id: 2, district: "Chennai" }];
  const owners = { t77: { uid: "b" }, i2: { uid: "c" } };   // C does not cover Chennai: ignored
  const out = overlayOwners(calls, owners, users, districtKey);
  assert.equal(out[0].ownerName, "B");
  assert.equal(out[1].ownerId, undefined);
  const echoed = stripOwners(out);
  assert.equal("ownerId" in echoed[0], false);
  assert.equal(ticketKey(calls[0]), "t77");
  assert.equal(ticketKey(calls[1]), "i2");
});

test("who may assign: the head anyone; an engineer only inside a district they cover, to a colleague who covers it", () => {
  const call = { id: 1, district: "Chennai" };
  assert.equal(mayAssign({ uid: "x" }, true, users, call, "c", districtKey), true);
  assert.equal(mayAssign({ uid: "a" }, false, users, call, "b", districtKey), true);
  assert.equal(mayAssign({ uid: "a" }, false, users, call, null, districtKey), true);
  assert.equal(mayAssign({ uid: "a" }, false, users, call, "c", districtKey), false);   // C does not cover Chennai
  assert.equal(mayAssign({ uid: "c" }, false, users, call, "a", districtKey), false);   // C is not in Chennai
});

test("grouped activity text", () => {
  const list = [1, 2, 3, 4, 5].map((i) => ({ call: { id: i, district: "Chennai" }, name: "B" }));
  const ev = ownerEvents(list, "Head", "h", 1000);
  assert.equal(ev.length, 1);
  assert.equal(ev[0].text, "5 tickets assigned to B");
  assert.equal(ownerEvents(list.slice(0, 2), "Head", "h", 1000).length, 2);
});

import { loadsByEngineer } from "../server/owners.js";
test("work in a district an engineer covers alone counts as their load, in the split and for new tickets", () => {
  const us = [
    { id: "a", role: "FIELD_ENGINEER", name: "A", district: "Chennai", districts: ["Chennai", "Tiruvallur"] },
    { id: "b", role: "FIELD_ENGINEER", name: "B", district: "Chennai", districts: ["Chennai"] },
  ];
  const calls = [];
  for (let i = 0; i < 10; i++) calls.push({ id: i + 1, district: "Tiruvallur", status: "Not Started" });   // only A covers Tiruvallur
  const per = loadsByEngineer(calls, {}, us, districtKey);
  assert.equal(per.a.tiruvallur, 10);
  assert.equal(per.b, undefined);
  const fresh = [{ id: 100, district: "Chennai", status: "Not Started" }, { id: 101, district: "Chennai", status: "Not Started" }];
  const owners = {};
  autoOwnNew(fresh, calls.concat(fresh), owners, us, districtKey);
  assert.equal(owners.i100.uid, "b");
  assert.equal(owners.i101.uid, "b");   // A is already carrying 10, so B takes both
});

test("an engineer already carrying a lot gets none, and the rest are shared evenly", () => {
  const t = [];
  for (let i = 0; i < 14; i++) t.push(mk(i + 1, 13.12 - i * 0.004, 80.24));   // mostly closest to the north engineer
  const central = { id: "c", name: "Central", homeGps: "13.03,80.27" };
  const r = suggestSplit({ tickets: t, engineers: [north, central, south], load: { c: 27 } });
  assert.equal(r.counts.c, 0);
  assert.ok(Math.abs(r.counts.n - r.counts.s) <= 2, JSON.stringify(r.counts));
  assert.equal(r.counts.n + r.counts.s, 14);
});

test("balance: false gives every ticket to the nearest base, however uneven", () => {
  const t = [];
  for (let i = 0; i < 9; i++) t.push(mk(i + 1, 13.19 - i * 0.01, 80.29));
  t.push(mk(100, 12.9, 80.2));
  const r = suggestSplit({ tickets: t, engineers: [north, south], balance: false });
  const nearest = (tk) => (Math.abs(tk.lat - 13.2) + Math.abs(tk.lng - 80.3) < Math.abs(tk.lat - 12.9) + Math.abs(tk.lng - 80.2) ? "n" : "s");
  t.forEach((tk) => assert.equal(r.assign[tk.id], nearest(tk)));
});

test("automatic allocation: nearest base when school GPS and two bases exist, otherwise fewest open tickets", () => {
  const us = [
    { id: "n", role: "FIELD_ENGINEER", name: "North", district: "Chennai", homeGps: "13.15,80.28" },
    { id: "s", role: "FIELD_ENGINEER", name: "South", district: "Chennai", homeGps: "12.95,80.20" },
    { id: "x", role: "FIELD_ENGINEER", name: "NoBase", district: "Chennai" },
  ];
  const coords = { A: { lat: 13.14, lng: 80.27 }, B: { lat: 12.96, lng: 80.21 } };
  const fresh = [{ id: 1, udise: "A", district: "Chennai", status: "Not Started" }, { id: 2, udise: "B", district: "Chennai", status: "Not Started" }, { id: 3, udise: "B", district: "Chennai", status: "Not Started" }];
  const owners = {};
  autoOwnNew(fresh, fresh, owners, us, districtKey, (u) => coords[u] || null);
  assert.equal(owners.i1.uid, "n");
  assert.equal(owners.i2.uid, "s");
  assert.equal(owners.i3.uid, "s");     // purely nearest: no even-out
  assert.notEqual(owners.i1.uid, "x");  // an engineer with no base is never picked by distance
  const o2 = {};
  autoOwnNew([{ id: 9, udise: "ZZ", district: "Chennai", status: "Not Started" }], [], o2, us, districtKey, (u) => coords[u] || null);   // no school GPS: falls back to load
  assert.ok(o2.i9);
});
