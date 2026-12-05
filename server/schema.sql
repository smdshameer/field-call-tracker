-- Tickets in Cloudflare D1 (server/store.js). Safe to run more than once.
CREATE TABLE IF NOT EXISTS tickets (id INTEGER PRIMARY KEY, pos INTEGER NOT NULL, rev INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0, district TEXT, data TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS tickets_rev ON tickets (rev);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, v INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS docs (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS activity (seq INTEGER PRIMARY KEY AUTOINCREMENT, data TEXT NOT NULL);
-- finds a ticket by the key its phone gave it without reading the others
CREATE INDEX IF NOT EXISTS tickets_key ON tickets (json_extract(data, '$.clientKey'));
-- a write that was worked out from an out-of-date list tries to put NULL here, which cancels its whole batch
CREATE TABLE IF NOT EXISTS guard (x INTEGER NOT NULL);
