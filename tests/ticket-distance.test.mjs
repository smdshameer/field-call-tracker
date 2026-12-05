import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import fs from "node:fs";

async function load(user, users = []) {
  const payload = JSON.parse(fs.readFileSync("public/data/schools.json", "utf8"));
  const input = { value: "", dispatchEvent() {} };
  const hint = { innerHTML: "" };
  const win = { dispatchEvent() {}, appSettings: { roadFactor: () => 1.35 },
    authStore: { currentUser: user, users, getToken: () => null, isReportingHead: () => user.role === "REPORTING_HEAD" } };
  const ctx = { window: win, document: { getElementById: (id) => (id === "editDistanceKm" ? input : id === "editDistanceHint" ? hint : null) },
    console, CustomEvent: class {}, Event: class {}, indexedDB: undefined, fetch: async () => ({ ok: true, json: async () => payload }), setTimeout, Date, Math, JSON };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync("js/schoolDb.js", "utf8"), ctx);
  await win.schoolDb.load();
  vm.runInContext(fs.readFileSync("js/ticketDistance.js", "utf8"), ctx);
  const td = win.ticketDistance; td.realExact = td.exact; td.exact = () => {};   // no network in tests
  return { td, input, hint, win, ctx };
}
const call = { udise: "33190201201", district: "Nagapattinam", schoolName: "PUPS - THIRUMARUGAL" };   // school GPS 10.8697, 79.7472

test("engineer: estimate from the saved base to the school (straight line x road factor)", async () => {
  const { td } = await load({ role: "FIELD_ENGINEER", name: "Eng", homeGps: "10.8658688,79.7966336" });
  const e = td.estimate(call);
  assert.ok(e.km > 6.5 && e.km < 8.5, "about 7 km, got " + e.km);                   // Google Maps road distance is 6.4 km
  assert.equal(e.label, "your base");
});

test("no base saved, school without GPS, or unknown school -> no estimate (never a made-up number)", async () => {
  assert.equal((await load({ role: "FIELD_ENGINEER", name: "Eng" })).td.estimate(call), null);
  const { td } = await load({ role: "FIELD_ENGINEER", name: "Eng", homeGps: "10.86,79.79" });
  assert.equal(td.estimate({ udise: "33030100102x", district: "x" }), null);
  assert.equal(td.estimate({ udise: "", district: "x" }), null);
});

test("fill: empty ticket is prefilled and says so; an existing distance is kept and the suggestion is offered", async () => {
  const { td, input, hint } = await load({ role: "FIELD_ENGINEER", name: "Eng", homeGps: "10.8658688,79.7966336" });
  td.fill(call, null);
  assert.ok(parseFloat(input.value) > 6.5); assert.match(hint.innerHTML, /Filled in from your base/);
  input.value = "";
  td.fill(call, 20);                                       // typed earlier: do not overwrite
  assert.equal(input.value, ""); assert.match(hint.innerHTML, /Entered: 20 km/); assert.match(hint.innerHTML, /Use /);
  td.fill(call, 7);                                        // close to the estimate: just confirm
  assert.match(hint.innerHTML, /Matches the estimate/);
});

test("fill without a base tells the engineer how to set one; without school GPS it says so", async () => {
  const a = await load({ role: "FIELD_ENGINEER", name: "Eng" });
  a.td.fill(call, null); assert.match(a.hint.innerHTML, /set your base location once in Menu > Settings/); assert.equal(a.input.value, "");
  const b = await load({ role: "FIELD_ENGINEER", name: "Eng", homeGps: "10.86,79.79" });
  b.td.fill({ udise: "33030100102", district: "Kancheepuram" }, null);   // PUMS Damal: GPS only via a correction, not in the base file
  assert.ok(/no GPS location|Filled in/.test(b.hint.innerHTML));
});

test("Reporting Head: the base of the engineer of the ticket's district is used", async () => {
  const users = [{ role: "FIELD_ENGINEER", name: "Anbu", district: "Nagapattinam", homeGps: "10.8658688,79.7966336" }, { role: "FIELD_ENGINEER", name: "Bala", district: "Madurai", homeGps: "9.92,78.12" }];
  const { td } = await load({ role: "REPORTING_HEAD", name: "Head", district: "HQ" }, users);
  assert.equal(td.estimate(call).label, "Anbu's base");
  assert.equal(td.estimate({ ...call, district: "Salem" }), null);          // no engineer with a base in that district
});

test("a fresh current-GPS reading wins over the saved base, then expires", async () => {
  const { td } = await load({ role: "FIELD_ENGINEER", name: "Eng", homeGps: "10.5,79.5" });
  td.gps = { lat: 10.8658688, lng: 79.7966336, at: Date.now() };
  const e = td.estimate(call);
  assert.equal(e.gps, true); assert.ok(e.km < 9);
  td.gps.at = Date.now() - 31 * 60 * 1000;                                   // older than 30 minutes
  assert.equal(td.estimate(call).label, "your base");
});

test("fill on an empty ticket then replaces the estimate with the exact road distance", async () => {
  const { td, input, hint, ctx } = await load({ role: "FIELD_ENGINEER", name: "Eng", homeGps: "10.8658688,79.7966336" });
  ctx.fetch = async () => ({ json: async () => ({ code: "Ok", routes: [{ distance: 6400 }] }) });
  td.exact = td.realExact;
  td.fill(call, null);
  await new Promise(r => setTimeout(r, 20));
  assert.equal(input.value, 6.4); assert.match(hint.innerHTML, /Exact road distance/);
});

test("distance source: exact / estimate / typed is recorded with where it was measured from", async () => {
  const { td, input, ctx } = await load({ role: "FIELD_ENGINEER", name: "Eng", homeGps: "10.8658688,79.7966336" });
  td.fill(call, null);                                                   // estimate filled in
  const est = td.sourceFor("editDistanceKm", input.value);
  assert.equal(est.kind, "estimate"); assert.equal(est.from, "your base"); assert.equal(est.lat, 10.86587); assert.ok(est.factor);
  ctx.fetch = async () => ({ json: async () => ({ code: "Ok", routes: [{ distance: 6400 }] }) });
  td.exact = td.realExact; await td.exact();
  const ex = td.sourceFor("editDistanceKm", 6.4);
  assert.equal(ex.kind, "exact"); assert.match(td.describe(ex), /^Exact road distance from your base \(10\.86587, 79\.79663\)/);
  assert.equal(td.sourceFor("editDistanceKm", 9).kind, "typed");         // the number in the box no longer matches: typed by hand
  assert.equal(td.sourceFor("editDistanceKm", ""), null);                 // no distance, no record
  const old = { distanceKm: 12, distanceSource: { kind: "exact", from: "your base" } };
  td.src = {};
  assert.equal(td.sourceFor("editDistanceKm", 12, old).kind, "exact");   // unchanged distance keeps its record
  assert.match(td.badge({ distanceSource: ex }), />road</); assert.equal(td.badge({}), "");
});
