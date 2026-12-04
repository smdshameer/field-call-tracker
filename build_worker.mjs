// Rebuilds the HTML_B64 bundle inside worker.js from index.html + css/ + js/.
// Usage: node build_worker.mjs        (run before `wrangler deploy` whenever UI files change)
import { readFileSync, writeFileSync } from "node:fs";

let html = readFileSync("index.html", "utf8");
const safe = (code) => code.replace(/<\/script/gi, "<\/script");

// <script src="js/..."></script>  ->  inline <script>
html = html.replace(/<script src="(js\/[^"?]+)(?:\?[^"]*)?"><\/script>/g, (_, p) => `<script>\n${safe(readFileSync(p, "utf8"))}\n</script>`);
// <link rel="stylesheet" href="css/...">  ->  inline <style>
html = html.replace(/<link rel="stylesheet" href="(css\/[^"?]+)(?:\?[^"]*)?">/g, (_, p) => `<style>\n${readFileSync(p, "utf8")}\n</style>`);

const left = html.match(/(?:src|href)="(?:js|css)\//g);
if (left) throw new Error("Unresolved local asset references: " + left.length);

const b64 = Buffer.from(html, "utf8").toString("base64");
const worker = readFileSync("worker.js", "utf8");
const re = /const HTML_B64 = "[^"]*";/;
if (!re.test(worker)) throw new Error("HTML_B64 not found in worker.js");
writeFileSync("worker.js", worker.replace(re, () => `const HTML_B64 = "${b64}";`).replace(/const BUILD_AT = [0-9]+;/, () => `const BUILD_AT = ${Date.now()};`));
console.log(`worker.js updated: ${(html.length / 1024).toFixed(0)} KB html -> ${(b64.length / 1024).toFixed(0)} KB base64`);
// the live site only serves files from public/: without this copy the home-screen install gets the app page instead
const manifest = readFileSync("manifest.json", "utf8");
let current = "";
try { current = readFileSync("public/manifest.json", "utf8"); } catch (e) {}
if (current !== manifest) writeFileSync("public/manifest.json", manifest);   // writing it every time made the dev server rebuild for ever
