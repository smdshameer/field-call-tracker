// Match columns: known headings are untouched, the user's choices rename or drop columns.
import test from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import vm from "node:vm";

const win = {};
vm.runInContext(fs.readFileSync("js/columnMap.js", "utf8"), vm.createContext({ window: win, localStorage: { getItem: () => null, setItem() {} } }));
const map = win.columnMap;
const plain = (v) => JSON.parse(JSON.stringify(v));

const headers = ["Campus", "Complaint Details", "Make", "Ref Number", "Title", "Password"];
const rows = [{ Campus: "PUMS A", "Complaint Details": "UPS fault", Make: "AVO", "Ref Number": 7, Title: "old", Password: "x" }];

test("without choices the rows are handed over as they are", () => {
  assert.equal(map.apply(rows, headers, {}), rows);
  assert.equal(map.auto("UDISE Code"), "udise");
  assert.equal(map.auto("Opening Date"), "opened");
  assert.equal(map.auto("Campus"), "");
  assert.ok(map.missing(headers, {}).some((g) => g.startsWith("School name")));
});

test("chosen columns are renamed, other columns of the same field give way, unwanted ones are dropped", () => {
  const choices = { campus: "school", complaintdetails: "issue", make: "oem", refnumber: "ticket" };
  assert.deepEqual(plain(map.apply(rows, headers, choices)), [{ "School Name": "PUMS A", Description: "UPS fault", OEM: "AVO", "Ticket ID": 7, Password: "x" }]);   // a column the app does not know stays unread
  assert.ok(!map.missing(headers, choices).some((g) => g.startsWith("School name") || g.startsWith("Fault")));
  assert.ok(!("Title" in map.apply(rows, headers, choices)[0]));
  assert.ok(!("Title" in map.apply(rows, headers, { title: "" })[0]));
});

test("unfamiliar headings are matched from their names and values", () => {
  const heads = ["Sl No", "Campus", "Code No", "Area", "Complaint Details", "Make", "Ref Number", "Logged On", "Room", "State", "Password"];
  const data = [1, 2, 3].map((n) => ({ "Sl No": n, Campus: "PUMS SCHOOL " + n, "Code No": "3319010010" + n, Area: "Salem", "Complaint Details": "UPS not working " + n, Make: "AVO", "Ref Number": 500 + n, "Logged On": "0" + n + "/12/2026", Room: "HT", State: "New", Password: "x" }));
  assert.deepEqual(plain(map.guess(heads, data)), { codeno: "udise", room: "labtype", area: "district", make: "oem", state: "status", loggedon: "opened", campus: "school", refnumber: "ticket", complaintdetails: "issue" });
  assert.deepEqual(plain(map.guess(["School Name", "UDISE Code", "Description"], [{ "School Name": "A", "UDISE Code": "33190100101", Description: "x" }])), {});
});

