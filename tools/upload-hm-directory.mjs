// Uploads private/hm-directory/*.json to a running Worker (KV) using the seed secret.
// Usage: node tools/upload-hm-directory.mjs https://your-worker.workers.dev <SEED_SECRET>
import fs from "node:fs";
const [base, secret] = process.argv.slice(2);
if (!base || !secret) { console.error("Usage: node tools/upload-hm-directory.mjs <baseUrl> <seedSecret>"); process.exit(1); }
const dir = "private/hm-directory";
const post = async (body) => {
  const r = await fetch(base.replace(/\/$/, "") + "/api/admin/hm-directory", { method: "POST", headers: { "Content-Type": "application/json", "X-Seed-Secret": secret }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error("HTTP " + r.status + " " + (await r.text()).slice(0, 120));
  return r.json();
};
const index = JSON.parse(fs.readFileSync(dir + "/_index.json", "utf8"));
let total = 0;
for (const d of index) {
  const doc = JSON.parse(fs.readFileSync(dir + "/" + d.file, "utf8"));
  await post(doc);
  total += doc.data.length;
  console.log("uploaded", d.district, doc.data.length);
}
await post({ index });
console.log("done:", index.length, "districts,", total, "schools");
