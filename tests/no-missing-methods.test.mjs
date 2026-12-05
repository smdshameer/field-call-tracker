// A method that is called but no longer defined only fails in the browser (a removed straightKm once left
// the school finder as a dimmed, empty screen). This looks for such calls in the main UI classes.
import test from "node:test";
import assert from "node:assert";
import { readFileSync, readdirSync } from "node:fs";

const owners = { "js/geoDirectory.js": "tnGeoDirectory", "js/routePlanner.js": "routePlanner", "js/ticketDistance.js": "ticketDistance", "js/admin/adminViews.js": "adminViews", "js/tracker.js": "tracker", "js/export.js": "exporter" };
const read = (f) => readFileSync(new URL("../" + f, import.meta.url), "utf8");
const all = ["index.html", ...readdirSync(new URL("../js/", import.meta.url)).filter((f) => f.endsWith(".js")).map((f) => "js/" + f), "js/admin/adminViews.js", "js/admin/adminStore.js"].map(read).join("\n");

for (const [file, name] of Object.entries(owners)) {
  test(`every method called on ${name} exists`, () => {
    const source = read(file);
    const defined = new Set();
    for (const m of source.matchAll(/^\s*(?:static\s+)?(?:async\s+)?(?:get\s+)?([A-Za-z_]\w*)\s*\([^)]*\)\s*\{/gm)) defined.add(m[1]);
    for (const m of source.matchAll(/([A-Za-z_]\w*)\s*[:=]\s*(?:async\s*)?(?:function|\([^)]*\)\s*=>|\w+\s*=>)/g)) defined.add(m[1]);
    for (const m of source.matchAll(/this\.([A-Za-z_]\w*)\s*=/g)) defined.add(m[1]);
    const used = new Set();
    for (const m of source.matchAll(/this\.([A-Za-z_]\w*)\(/g)) used.add(m[1]);
    for (const m of all.matchAll(new RegExp("window\\." + name + "\\.([A-Za-z_]\\w*)\\(", "g"))) used.add(m[1]);
    assert.deepEqual([...used].filter((n) => !defined.has(n)), []);
  });
}
