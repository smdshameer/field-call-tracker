import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import fs from "node:fs";

const payload = JSON.parse(fs.readFileSync("public/data/schools.json", "utf8"));
function load() {
  const win = { dispatchEvent() {} };
  const ctx = {
    window: win, console, CustomEvent: class { constructor(t) { this.type = t; } }, indexedDB: undefined,
    fetch: async () => ({ ok: true, json: async () => payload })
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync("js/schoolDb.js", "utf8"), ctx);
  return win;
}

test("loads the full directory and has no personal data columns", async () => {
  const w = load();
  assert.equal(await w.schoolDb.load(), true);
  assert.ok(w.schoolDb.list.length > 30000);
  assert.ok(!payload.cols.some((c) => /phone|mobile|contact|teacher|hm/i.test(c)));
});

test("GPS matches the coordinates previously hand-verified from StackSchools", async () => {
  const w = load(); await w.schoolDb.load();
  const kottaimedu = w.schoolDb.coords("33190103139");
  assert.ok(Math.abs(kottaimedu.lat - 10.757562) < 1e-4 && Math.abs(kottaimedu.lng - 79.841206) < 1e-4);
  const vellapallam = w.schoolDb.coords("33190503301");
  assert.ok(Math.abs(vellapallam.lat - 10.53137) < 1e-3);
});

test("every stored coordinate is inside Tamil Nadu", async () => {
  const w = load(); await w.schoolDb.load();
  for (const s of w.schoolDb.list) {
    if (s.lat === null) continue;
    assert.ok(s.lat > 7.9 && s.lat < 13.7 && s.lng > 76.1 && s.lng < 80.5, s.udise);
  }
});

test("search, nearest and map links", async () => {
  const w = load(); await w.schoolDb.load();
  assert.equal(w.schoolDb.search("33190400501")[0].schoolName, "PUMS VILUNTHAMAVADI WEST");
  const near = w.schoolDb.nearest(10.7656, 79.8424, 5, { district: "NAGAPATTINAM" });
  assert.equal(near.length, 5); assert.ok(near[0].km <= near[4].km && near[0].km < 5);
  assert.match(w.getSchoolMapUrl("33190400501"), /maps\/search\/\?api=1&query=10\.59/);
  assert.match(w.getStackSchoolsDirectUrl("0000", "Some School"), /google\.com\/maps/); // unknown -> name search, never stackschools
  assert.equal(w.schoolDb.coords("12345"), null);
});
