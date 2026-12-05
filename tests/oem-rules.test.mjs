// Who handles a ticket: with no rules nothing changes; vendor tickets are hidden from engineers only.
import test from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import vm from "node:vm";
import { validateChange, DEFAULTS } from "../server/settingsStore.js";

function load(oem, head) {
  const win = { appSettings: { values: { oem } }, authStore: { isReportingHead: () => head }, appStore: { calls: [] } };
  vm.runInContext(fs.readFileSync("js/oemRules.js", "utf8"), vm.createContext({ window: win, document: {} }));
  return win;
}
const acer = { oem: "Acer", issue: "No display" }, ks = { oem: "KS SMART", issue: "UPS not working" }, sent = { oem: "AVO", vendor: { sentOn: "2026-12-01" } };

test("with no rules every ticket is our team's and everyone sees it", () => {
  const w = load(DEFAULTS.oem, false);
  assert.deepEqual([acer, ks].map(w.oemRules.handling), ["team", "team"]);
  assert.ok([acer, ks].every(w.oemRules.visible));
});

test("vendor OEMs, UPS basic checks and tickets sent to the vendor", () => {
  const rules = { rules: { ACER: "vendor" }, upsBasic: true, upsSteps: "" };
  const eng = load(rules, false), head = load(rules, true);
  assert.deepEqual([acer, ks, sent].map(eng.oemRules.handling), ["vendor", "basic", "sent"]);
  assert.deepEqual([acer, ks, sent].map(eng.oemRules.visible), [false, true, true]);
  assert.ok([acer, ks, sent].every(head.oemRules.visible));
});

test("the setting accepts only known choices", () => {
  assert.equal(validateChange({ oem: { rules: { ACER: "vendor" }, upsBasic: true, upsSteps: "Check the switch" } }).errors.length, 0);
  assert.equal(validateChange({ oem: { rules: {}, upsSteps: "" } }).errors.length, 0);
  assert.equal(validateChange({ oem: { rules: { ACER: "delete" } } }).errors.length, 1);
});

test("basic tests: the equipment comes from the fault text, the company's list replaces the draft", () => {
  const w = load({ rules: {}, upsBasic: false, upsSteps: "", steps: { monitor: "Step one\nStep two" } }, false);
  vm.runInContext(fs.readFileSync("js/checklists.js", "utf8"), vm.createContext({ window: w }));
  const type = (issue) => w.checklists.detect(issue);
  assert.deepEqual(["UPS not working", "Smart Board Locked", "headphone not audible", "no internet", "CPU not turning on", "monitor not visible", "projector lamp fault", "something odd"].map(type),
    ["ups", "board", "audio", "network", "cpu", "monitor", "projector", "general"]);
  assert.deepEqual(JSON.parse(JSON.stringify(w.oemRules.stepsFor("monitor"))), { list: ["Step one", "Step two"], draft: false });
  assert.equal(w.oemRules.stepsFor("ups").draft, true);
  assert.ok(w.checklists.types.every(({ key }) => w.checklists.draft(key).length >= 4));
  assert.equal(validateChange({ oem: { steps: { monitor: "x" } } }).errors.length, 0);
  assert.equal(validateChange({ oem: { steps: { "<x>": "y" } } }).errors.length, 1);
});

