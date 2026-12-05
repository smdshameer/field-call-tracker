// The parts of Cloudflare D1 the app uses, on Node's built-in SQLite. A batch is one transaction, as in D1.
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";

export function d1() {
  const db = new DatabaseSync(":memory:");
  db.exec(fs.readFileSync(new URL("../server/schema.sql", import.meta.url), "utf8"));
  const tick = () => new Promise((r) => setImmediate(r));   // requests really do interleave between queries
  const run = (s) => ({ success: true, results: db.prepare(s.sql).all(...s.args) });
  const statement = (sql, args = []) => ({
    sql, args,
    bind: (...a) => statement(sql, a),
    all: async () => { await tick(); return run({ sql, args }); },
  });
  return {
    prepare: (sql) => statement(sql),
    async batch(list) {
      await tick();
      db.exec("BEGIN");
      try { const out = list.map(run); db.exec("COMMIT"); return out; }
      catch (e) { db.exec("ROLLBACK"); throw e; }
    },
  };
}
