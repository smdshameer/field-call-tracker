import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

// A syntax error in any script makes everything after it in that script disappear (this happened once with a half-removed function).
test("every inline script in index.html parses", () => {
  const s = fs.readFileSync("index.html", "utf8");
  const re = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g;
  let m, n = 0;
  while ((m = re.exec(s))) { n++; assert.doesNotThrow(() => new Function(m[1]), "inline script " + n); }
  assert.ok(n >= 3);
});

test("every js file parses and the worker module parses", () => {
  const files = fs.readdirSync("js").filter((f) => f.endsWith(".js")).map((f) => "js/" + f).concat(fs.readdirSync("js/admin").map((f) => "js/admin/" + f));
  for (const f of files) assert.doesNotThrow(() => new Function(fs.readFileSync(f, "utf8")), f);
});
