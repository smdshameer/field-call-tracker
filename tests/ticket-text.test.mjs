// The ticket list shows the fault only; the phone numbers become buttons. Made-up numbers.
import test from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import vm from "node:vm";

const win = {};
vm.runInContext(fs.readFileSync("js/ticketText.js", "utf8"), vm.createContext({ window: win }));
const read = (t, school = "PUMS PALAYANGUDI") => JSON.parse(JSON.stringify(win.parseTicketText(t, school)));

test("school name, UDISE code and numbers are taken out of the fault", () => {
  const a = read("Ticket #19249: SYSTEM NO 7 HEADPHONES NOT WORK  SCHOOL NAME:PUMS PALAYANGUDI  UDISE CODE:33200902102  CONTACT NO:9000000001  ALTERNATIVE NO:9000000002");
  assert.equal(a.fault, "SYSTEM NO 7 HEADPHONES NOT WORK");
  assert.deepEqual(a.phones, [{ who: "School", number: "9000000001" }, { who: "Alternate", number: "9000000002" }]);
  const b = read("Ticket #19247: SCHOOL:PUMS PALAYANGUDI  UDISE CODE:33200902102  PROBLEM:MONITOR NOT VISIBLEÂ   CONTACT NO:9000000001");
  assert.equal(b.fault, "MONITOR NOT VISIBLE");
  const c = read("Ticket #1: UPS NOT WORKING  HM PH.NO : 9000000003  AI Phone no: 90000 00004");
  assert.deepEqual([c.fault, c.phones.map((p) => p.who)], ["UPS NOT WORKING", ["HM", "AI"]]);
});

test("serial numbers, system numbers and ordinary text are left alone", () => {
  assert.equal(read("Ups serial no AV01KVATNSC202400362").fault, "Ups serial no AV01KVATNSC202400362");
  assert.equal(read("UPS NOT WORKING  S NO:- ST200P25020314").fault, "UPS NOT WORKING S NO:- ST200P25020314");
  assert.equal(read("No power in CPU").fault, "No power in CPU");
  assert.deepEqual(read("two headphone problem").phones, []);
});
