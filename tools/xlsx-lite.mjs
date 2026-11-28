// Minimal dependency-free .xlsx reader (Windows: uses PowerShell Expand-Archive to unzip).
// readWorkbook(path) -> { sheetNames, rows(sheetName) -> array of row arrays }
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

const dec = (s) =>
  s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

function colIdx(ref) {
  let n = 0;
  for (const c of /^[A-Z]+/.exec(ref)[0]) n = n * 26 + (c.charCodeAt(0) - 64);
  return n - 1;
}

export function readWorkbook(xlsxPath) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "xlsx-"));
  const zip = path.join(tmp, "a.zip");
  const out = path.join(tmp, "u");
  fs.copyFileSync(xlsxPath, zip);
  execFileSync("powershell", ["-NoProfile", "-Command", `Expand-Archive -LiteralPath '${zip}' -DestinationPath '${out}' -Force`]);

  const ss = [];
  const ssPath = path.join(out, "xl", "sharedStrings.xml");
  if (fs.existsSync(ssPath)) {
    const x = fs.readFileSync(ssPath, "utf8");
    for (const m of x.matchAll(/<si>([\s\S]*?)<\/si>/g)) {
      ss.push(dec([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join("")));
    }
  }
  const wb = fs.readFileSync(path.join(out, "xl", "workbook.xml"), "utf8");
  const rels = fs.readFileSync(path.join(out, "xl", "_rels", "workbook.xml.rels"), "utf8");
  const relMap = {};
  for (const m of rels.matchAll(/<Relationship [^>]*>/g)) {
    relMap[/Id="([^"]+)"/.exec(m[0])[1]] = /Target="([^"]+)"/.exec(m[0])[1];
  }
  const sheets = [...wb.matchAll(/<sheet [^>]*>/g)].map((m) => ({
    name: dec(/name="([^"]*)"/.exec(m[0])[1]),
    rid: /r:id="([^"]+)"/.exec(m[0])[1],
  }));

  function rows(sheetName) {
    const sh = sheets.find((s) => s.name === sheetName);
    if (!sh) throw new Error("Sheet not found: " + sheetName);
    const x = fs.readFileSync(path.join(out, "xl", relMap[sh.rid].replace(/^\/?(xl\/)?/, "")), "utf8");
    const result = [];
    for (const rm of x.matchAll(/<row [^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      const cells = [];
      for (const cm of (rm[1] || "").matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ref = /r="([A-Z]+\d+)"/.exec(cm[1]);
        if (!ref) continue;
        const t = /t="([^"]+)"/.exec(cm[1]);
        const inner = cm[2] || "";
        const v = /<v>([\s\S]*?)<\/v>/.exec(inner);
        let val = "";
        if (t && t[1] === "s" && v) val = ss[parseInt(v[1], 10)] ?? "";
        else if (t && t[1] === "inlineStr") val = dec([...inner.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((a) => a[1]).join(""));
        else if (v) val = dec(v[1]);
        cells[colIdx(ref[1])] = val;
      }
      if (cells.some((c) => c !== undefined && c !== "")) result.push(Array.from(cells, (c) => (c === undefined ? "" : c)));
    }
    return result;
  }

  return { sheetNames: sheets.map((s) => s.name), rows, cleanup: () => fs.rmSync(tmp, { recursive: true, force: true }) };
}
