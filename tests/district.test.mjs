import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import fs from "node:fs";
import { districtKey, callsForSession, mergeCallsForEngineer } from "../server/auth.js";

const clientCtx = {};
vm.createContext(clientCtx);
vm.runInContext(fs.readFileSync("js/districts.js", "utf8"), clientCtx);
const client = clientCtx.globalThis || clientCtx;
const schools = JSON.parse(fs.readFileSync("public/data/schools.json", "utf8"));
const schoolDistricts = [...new Set(schools.data.map((r) => r[2]))];

test("the server and the browser agree on the district key for every district in the school list", () => {
  assert.equal(schoolDistricts.length, 38);
  for (const d of schoolDistricts) assert.equal(client.districtKey(d), districtKey(d), d);
});

test("the six differently spelt districts match their account spelling", () => {
  const pairs = [["THE NILGIRIS", "Nilgiris"], ["CHENNAI (EXT. GCC)", "Chennai"], ["KANCHEEPURAM", "Kanchipuram"], ["KANNIYAKUMARI", "Kanyakumari"], ["THOOTHUKKUDI", "Thoothukudi"], ["VILLUPURAM", "Viluppuram"]];
  for (const [school, account] of pairs) {
    assert.equal(districtKey(school), districtKey(account), school);
    assert.equal(client.canonicalDistrict(school), account, school);
  }
});

test("every school-list district maps to exactly one account district (38 different ones)", () => {
  const mapped = schoolDistricts.map((d) => client.canonicalDistrict(d));
  assert.equal(new Set(mapped).size, 38);
});

test("an engineer sees only their own district's tickets, in any spelling; the head sees all", () => {
  const calls = [{ id: 1, district: "Kanyakumari" }, { id: 2, district: "KANNIYAKUMARI" }, { id: 3, district: "Madurai" }, { id: 4, district: "THE NILGIRIS" }];
  assert.deepEqual(callsForSession(calls, { district: "Kanyakumari" }, false).map((c) => c.id), [1, 2]);
  assert.deepEqual(callsForSession(calls, { district: "Nilgiris" }, false).map((c) => c.id), [4]);
  assert.deepEqual(callsForSession(calls, { district: "Madurai" }, false).map((c) => c.id), [3]);
  assert.equal(callsForSession(calls, { district: "" }, true).length, 4);
  assert.equal(callsForSession(calls, { district: "Salem" }, false).length, 0);
});

test("an engineer sees and saves tickets of every assigned district, not only the profile one", () => {
  const calls = [{ id: 1, district: "Nagapattinam" }, { id: 2, district: "Mayiladuthurai" }, { id: 3, district: "Salem" }];
  const extra = ["MAYILADUTHURAI"];
  assert.deepEqual(callsForSession(calls, { district: "Nagapattinam" }, false, extra).map((c) => c.id), [1, 2]);
  assert.deepEqual(callsForSession(calls, { district: "Nagapattinam" }, false).map((c) => c.id), [1]);
  const merged = mergeCallsForEngineer(calls, [{ id: 2, district: "Mayiladuthurai", x: 1 }, { id: 3, district: "Salem", x: 1 }], "Nagapattinam", extra);
  assert.deepEqual(merged.map((c) => c.id).sort(), [1, 2, 3]);   // 1 was left out: kept, only the head deletes
  assert.equal(merged.find((c) => c.id === 2).x, 1);
  assert.equal(merged.find((c) => c.id === 3).x, undefined);
});

test("Sivagangai (tickets) and Sivaganga (accounts) are one district", () => {
  assert.equal(districtKey("Sivagangai"), districtKey("Sivaganga"));
  assert.equal(client.districtKey("SIVAGANGAI"), client.districtKey("Sivaganga"));
  assert.equal(client.canonicalDistrict("Sivagangai"), "Sivaganga");
});
