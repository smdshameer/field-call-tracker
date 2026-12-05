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
  assert.equal(w.oemRules.active(), false);
  assert.ok([acer, ks].every(w.oemRules.visible));
});

test("vendor OEMs, UPS basic checks and tickets sent to the vendor", () => {
  const rules = { rules: { ACER: "vendor" }, upsBasic: true, upsSteps: "" };
  const eng = load(rules, false), head = load(rules, true);
  assert.deepEqual([acer, ks, sent].map(eng.oemRules.handling), ["vendor", "basic", "sent"]);
  assert.deepEqual([acer, ks, sent].map(eng.oemRules.visible), [false, true, true]);
  assert.ok([acer, ks, sent].every(head.oemRules.visible));
  head.handlingFilter = "VENDOR";
  assert.deepEqual([acer, ks, sent].map(head.oemRules.visible), [true, false, true]);
  head.handlingFilter = "OURS";
  assert.deepEqual([acer, ks, sent].map(head.oemRules.visible), [false, true, false]);
});

test("the setting accepts only known choices", () => {
  assert.equal(validateChange({ oem: { rules: { ACER: "vendor" }, upsBasic: true, upsSteps: "Check the switch" } }).errors.length, 0);
  assert.equal(validateChange({ oem: { rules: {}, upsSteps: "" } }).errors.length, 0);
  assert.equal(validateChange({ oem: { rules: { ACER: "delete" } } }).errors.length, 1);
});
