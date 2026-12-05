import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import fs from "node:fs";

// Loads js/import.js and js/schoolDb.js with a tiny fake browser, so the parsing rules can be tested without a browser.
async function load(user = { name: "Eng", district: "Nagapattinam", role: "FIELD_ENGINEER" }) {
  const payload = JSON.parse(fs.readFileSync("public/data/schools.json", "utf8"));
  const win = { dispatchEvent() {}, appStore: { calls: [] }, authStore: { currentUser: user, isReportingHead: () => user.role === "REPORTING_HEAD", getToken: () => null } };
  const ctx = { window: win, document: { getElementById: () => null }, console, CustomEvent: class {}, indexedDB: undefined, fetch: async () => ({ ok: true, json: async () => payload }), alert() {}, setTimeout, Date, Math, JSON, Set, Map, RegExp };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync("js/schoolDb.js", "utf8"), ctx);
  await win.schoolDb.load();
  vm.runInContext(fs.readFileSync("js/districts.js", "utf8"), ctx);
  vm.runInContext(fs.readFileSync("js/import.js", "utf8").replace("class WeeklyCallImporter", "var WeeklyCallImporter = class WeeklyCallImporter"), ctx);
  return { win, imp: win.importer };
}

test("CCC / O&M columns: age from 'Age in days', raised date from 'Opened', issue built from several columns", async () => {
  const { imp } = await load();
  const rows = [{ "Ticket ID": 18870, District: "TIRUVARUR", Block: "Koradachery", School: "PUMS MUSIRIAM", "UDISE Code": 33200305101, "Lab Code": "33200305101_HL01",
    Equipment: "External speaker", Opened: 46330.5, "Age in days": 23, Criticality: "Critical", "SLA status": "Exceeded", "Type of Issue": "ups", Remarks: "" }];
  const [c] = imp.extractCallsFromRows(rows);
  assert.equal(c.ageDays, 23);                                      // was 1-2 days before the fix
  assert.equal(c.criticality, "Critical"); assert.equal(c.slaStatus, "Exceeded");
  assert.match(c.issue, /External speaker/); assert.match(c.issue, /ups/);   // not just "Complaint Registered"
  assert.equal(c.udise, "33200305101");
});

test("an empty first column name does not hide a later one (Remarks empty, Type of Issue filled)", async () => {
  const { imp } = await load();
  const [c] = imp.extractCallsFromRows([{ School: "PUPS PULAVANUR", "UDISE Code": "33190302701", Remarks: "", "Reported issue": "Connectivity or signal fault" }]);
  assert.match(c.issue, /Connectivity/);
});

test("refine: UDISE filled from the school name, bad UDISE flagged, name/UDISE mismatch flagged, district/block filled from the school list", async () => {
  const { imp } = await load();
  const calls = imp.refineCalls([
    { udise: "33190000000", schoolName: "PUPS PULAVANUR", block: "Kelvelur", district: "", issue: "projector" },
    { udise: "3319010290", schoolName: "SOME SCHOOL", block: "", district: "", issue: "bad code" },
    { udise: "33190500701", schoolName: "ABC", block: "", district: "", issue: "name wrong" },
    { udise: "33190102901", schoolName: "PUPS SEMBIYANMADEVI", block: "", district: "", issue: "ups" },
    { udise: "33190102901", schoolName: "PUPS SEMBIYANMADEVI", block: "", district: "", issue: "ups" },
  ]);
  assert.equal(calls[0].udise, "33190302701"); assert.match(calls[0].warnings[0], /filled in/);
  assert.match(calls[1].warnings.join(), /not 11 digits/);
  assert.match(calls[2].warnings.join(), /differs from the UDISE/);
  assert.equal(calls[3].block, "Nagapattinam"); assert.equal(calls[3].district, "Nagapattinam");
  assert.equal(calls[3].isDuplicate, undefined); assert.equal(calls[4].isDuplicate, true);   // same ticket twice in one file
});

test("a district missing from the file becomes the engineer's district, never the Reporting Head's 'HQ'", async () => {
  const eng = (await load({ name: "Eng", district: "Madurai", role: "FIELD_ENGINEER" })).imp;
  assert.equal(eng.refineCalls([{ udise: "", schoolName: "Unknown", block: "", district: "", issue: "x" }])[0].district, "Madurai");
  const head = (await load({ name: "Head", district: "HQ", role: "REPORTING_HEAD" })).imp;
  assert.equal(head.refineCalls([{ udise: "", schoolName: "Unknown", block: "", district: "", issue: "x" }])[0].district, "Nagapattinam");
});

test("OCR text: table rows and list rows both parse; look-alike digits repaired; names come from the school list", async () => {
  const { imp } = await load();
  imp.parseOcrText([
    "18870 PUMS MUSIRIAM 33200305101 Koradachery External speak ups not working",     // table row: ticket, school, UDISE, block, issue
    "33l9O1O29O1 PUPS SEMBIYANMADEV/|",                                                // list row with O/l look-alikes and a garbled name
    "Internet not working in lab",
  ].join("\n"));
  const [a, b] = imp.parsedCalls;
  assert.equal(a.udise, "33200305101"); assert.equal(a.schoolName, "PUMS MUSIRIAM"); assert.equal(a.block, "Koradachery");
  assert.match(a.issue, /ups not working/); assert.doesNotMatch(a.issue, /^Assigned Call via OCR Koradachery/);
  assert.equal(b.udise, "33190102901"); assert.equal(b.schoolName, "PUPS SEMBIYANMADEVI");        // OCR garbage replaced by the real name
  assert.match(b.issue, /Internet not working/);
});

const portal = (o) => ({ "S.No": 1, "Ticket ID": 18980, Title: "", "Lab ID": "33230100501_HL01", "School Name": "PUMS KUTTITHINNI", Asset: "Computer", "Opened Date": "28/11/2026", "Closed Date": "-", Status: "New", "SLA Exceeded": "No", "SLA Exceeded Duration": "-", ...o });

test("portal export (Ticket ID, Lab ID, Asset, Opened Date, Status, SLA Exceeded): every column is understood", async () => {
  const { imp } = await load();
  const [c] = imp.extractCallsFromRows([portal()]);
  assert.equal(c.udise, "33230100501"); assert.equal(c.ticketId, "18980");
  assert.equal(c.labType, "Hi-Tech Lab"); assert.equal(c.equipment, "Computer");
  assert.equal(c.ticketRaisedOn, "2026-11-28");                  // was today's date before: Opened Date was not read
  assert.equal(c.status, "Not Started"); assert.equal(c.slaStatus, "Within SLA");
  assert.match(c.issue, /Ticket #18980/); assert.match(c.issue, /Computer/);
  const [sc] = imp.extractCallsFromRows([portal({ "Lab ID": "33081302401_SC01", Title: "smart tv", "SLA Exceeded": "Yes" })]);
  assert.equal(sc.labType, "Smart Class"); assert.equal(sc.slaStatus, "Exceeded"); assert.match(sc.issue, /smart tv/);
});

test("a ticket the portal already closed comes in as Completed with its closing date and how long it took", async () => {
  const { imp } = await load();
  const [c] = imp.extractCallsFromRows([portal({ Status: "Closed", "Opened Date": "20/11/2026", "Closed Date": "25/11/2026" })]);
  assert.equal(c.status, "Completed"); assert.equal(c.dateClosed, "2026-11-25"); assert.equal(c.ageDays, 5);
});

test("two different tickets of one school are both kept; the same ticket twice is a duplicate", async () => {
  const { win, imp } = await load();
  win.appStore.calls = [{ id: 1, udise: "33230100501", schoolName: "PUMS KUTTITHINNI", issue: "Ticket #18980: Computer" }];
  const [same] = imp.extractCallsFromRows([portal()]);
  const [other] = imp.extractCallsFromRows([portal({ "Ticket ID": 18990, Asset: "Projector" })]);
  assert.equal(imp.isDuplicateCall(same), true);
  assert.equal(imp.isDuplicateCall(other), false);     // same school, other ticket: was wrongly treated as a duplicate
});

test("refine gives every ticket the account spelling of its district", async () => {
  const { imp } = await load({ name: "Head", district: "HQ", role: "REPORTING_HEAD" });
  const rows = JSON.parse(fs.readFileSync("public/data/schools.json", "utf8")).data;
  const pick = (d) => rows.find((r) => r[2] === d)[0];
  const calls = imp.refineCalls(["THE NILGIRIS", "KANNIYAKUMARI", "VILLUPURAM", "CHENNAI (EXT. GCC)"].map((d) => ({ udise: pick(d), schoolName: "x", block: "", district: "", issue: d })));
  assert.deepEqual(calls.map((c) => c.district), ["Nilgiris", "Kanyakumari", "Viluppuram", "Chennai"]);
});

test("helpdesk export: Opening Date and the SLA column's marks are understood", async () => {
  const { imp } = await load();
  const row = (sla) => ({ ID: 19261, "School Name": "PUMS A", "UDISE Code": "33190100101", "Opening Date": 46180.5, Description: "UPS fault", "SLA Exceeded": sla });
  const read = (sla) => imp.extractCallsFromRows([row(sla)])[0];
  assert.equal(read("").ticketRaisedOn, "2026-06-07");
  assert.equal(read("⚠ 48d 18h 30m").slaStatus, "Exceeded");
  assert.equal(read("✔ Within SLA").slaStatus, "Within SLA");
  assert.equal(read("No SLA").slaStatus, "");
});

test("OEM and lab type come from their own columns", async () => {
  const { imp } = await load();
  const row = (type, oem) => ({ ID: 1, "School Name": "PUMS A", "UDISE Code": "33190100101", Description: "x", "Lab Type": type, OEM: oem });
  const [sc] = imp.extractCallsFromRows([row("SC", "D-link")]);
  const [ht] = imp.extractCallsFromRows([row("HT", "AVO")]);
  assert.deepEqual([sc.labType, sc.oem, ht.labType, ht.oem], ["Smart Class", "D-LINK", "Hi-Tech Lab", "AVO"]);
});

