# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Token-saving rules
- Be concise. No recap of what you just did; no long explanations unless asked.
- Read only the files/line ranges needed. Use Grep/Glob before reading whole files.
- Don't re-read files already in context. Limit large outputs (head/limit).
- Make the smallest change that solves the task. No unrelated refactors.
- If the request is unclear, ask one short question instead of exploring broadly.
- Prefer targeted commands (run one test file, not the whole suite) unless asked.

## Commands
- Side-by-side testing: `node tools/dev-server.mjs` then open http://localhost:8787/__compare (LIVE | LOCAL, auto-rebuilds and reloads LOCAL on every save; test logins shown on the page; restart after editing `server/`).
- No package.json. Tests: `node --test tests/*.test.mjs`. Bundle: `node build_worker.mjs`.
- Run locally: `start_server.bat` (PowerShell TcpListener on :8080, also serves to phones on LAN) → http://localhost:8080/index.html
- Deploy: push to GitHub `main` → Cloudflare Worker (`wrangler.toml`, name `field-call-tracker`). `vercel.json`/`_headers` also exist for static hosting.

## Architecture
- Vanilla JS PWA, no framework/bundler. `index.html` (~300KB, large inline JS/CSS + modals) loads `js/*.js` as globals in order: auth → initialData → excelTemplate → udiseGeo → geoDirectory → ipPingEngine → admin/adminStore → admin/adminViews → app → tracker → dashboard → export → import → routePlanner → portalSync. Each module is a class instantiated onto `window` (`window.authStore`, `appStore`, `tracker`, `dashboard`, `exporter`, `importer`, `routePlanner`, `portalSync`). Script `?v=` query strings are manual cache-busters; bump them when editing.
- `appStore` (js/app.js) is the central state: `calls[]`, settings, pub/sub (`subscribe`/`notify`). UI modules subscribe and re-render. localStorage is only a cache.
- Cloud sync: `appStore` polls `GET /api/calls?v=<version>` every 2s (plus focus/online/touch triggers) and pushes the WHOLE calls array via `POST /api/calls`. Worker stores `{version, calls, updatedAt}` in KV (`CALLS_KV`, key `central_db_v2`); last-write-wins, no merge. Also `/api/users` (KV key `kssmart_users`) and `/api/send-otp` (Resend email).
- **`worker.js` (1.3MB) holds the whole app as base64 (`HTML_B64`)**. After editing `index.html`/`js/`/`css/`, run `node build_worker.mjs` to regenerate it before deploy. Never hand-edit the blob. Server logic lives in `server/auth.js` (imported by `worker.js`).
- Server auth (`server/auth.js`): `/api/login`, `/api/reset-password`, `/api/admin/seed`, token-protected `/api/calls` & `/api/users`. Legacy open routes stay active until Worker var `AUTH_ENFORCE=1`; set it only after the client sends `Authorization: Bearer` tokens. Secrets: `AUTH_SECRET`, `SEED_SECRET`, `RESEND_API_KEY`.
- `auto_git_sync.ps1`/`start_auto_sync.bat`: file-watcher that auto-commits and pushes (falls back to `push --force`) to `origin main`. Don't run it casually.
- School data: `js/schoolDb.js` loads `public/data/schools.json` (GPS for ~34.7k schools, no personal data; Cloudflare `[assets]`). Rebuild it from the Excel files with `node tools/build-schools.mjs "D:/School Datas"`. StackSchools is no longer used.
- AI directory (phone numbers, PRIVATE): `node tools/build-ai-directory.mjs "D:/School Datas"` writes `private/ai-directory/` (git-ignored); load it into Cloudflare KV with `node tools/upload-ai-directory.mjs <workerUrl> <SEED_SECRET>`. Served by `server/ai.js` (login required; engineers get only their own district). The dev server loads it automatically. Client: `js/aiDirectory.js` + the "AI contacts" view in `js/geoDirectory.js`. Reporting Head corrections (KV `ai_fix:*`, `hm_fix:*`, `gps_fix`, all with history), AI assignments (`ai_assign:*`) and engineer reports (KV `ai_reports`, kinds ai/hm/gps) survive re-uploads. GPS corrections (`server/gps.js`) are applied over the Excel locations in `js/schoolDb.js` after login.
- HM (headmaster) directory, PRIVATE like the AI one: `node tools/build-hm-directory.mjs "D:/School Datas"` -> `private/hm-directory/`; load with `node tools/upload-hm-directory.mjs <workerUrl> <SEED_SECRET>`. Server `server/hm.js`, client `js/hmDirectory.js` (shown with the AI on tickets, route stops and the finder).
- Admin tab "Download all corrections" (`server/corrections.js`, `GET /api/corrections`, head only): one CSV with old/new value, who and when for every in-app correction, to carry back into the Excel files.
- App settings (Reporting Head, admin tab "App Settings"): `server/settings.js` (KV `app_settings`, validated, history; also enforces contact access in `server/ai.js`/`server/hm.js`) + `js/appSettings.js` (road factor, default rate/base district/daily target, feature switches, reporting switch). One set for everyone; the head always sees everything. Accounts group: self-signup switch (replaces the old ALLOW_SIGNUP env var), idle sign-out, login lifetime, minimum password length, lockout limit; engineers can be switched off (`disabled` on the user, refused at login and in `authenticate`, 15 s cache) from the same tab. `GET /api/public-settings` (no login) tells the login screen whether signup is allowed.
- Bulk import (`js/import.js`): Excel/CSV (all sheets with tickets are imported; CCC/O&M columns Opened, Age in days, Equipment, Type of Issue, Criticality, SLA status are understood) and image OCR (Tesseract). `refineCalls()` uses the school list to fill UDISE/block/district and flags doubtful rows; engineers can only import their own district. Try it with real files: `DEV_FILES_DIR=<folder> node tools/dev-server.mjs` serves them at `/__files/<name>`. Tests: `tests/import.test.mjs`.
- Distances: always from the engineer's own saved base location on the map (`homeGps` "lat,lng" on the profile, validated by `cleanGps()` in `server/auth.js`; engineers save it in the finder, the Reporting Head sets it per engineer in App Settings > Engineer accounts and picks an engineer to measure from). The base is normally picked on a map (`js/mapPicker.js`, Leaflet from cdnjs, OSM + Esri satellite tiles) so a PC's guessed GPS is never needed. The finder loads exact OSRM road km for every school of the chosen district automatically (batches of 99). There is no district-centre fallback: without a base the finder shows no distances and asks for one. The route planner start box follows the same saved base.
- Ticket distance (`js/ticketDistance.js`): the Log Call drawer prefills "One-Way Distance from Base" from the engineer's saved base to the school GPS (straight line x road factor), never overwrites a distance already entered, and offers Exact road distance (OSRM) and "From my current GPS" (only a fix within 100 m is used). Tests: `tests/ticket-distance.test.mjs`.
- Auth (js/auth.js) is entirely client-side: users in localStorage `KSSMART_USERS_V3` seeded from hardcoded `INITIAL_USERS` (plaintext passwords); roles `FIELD_ENGINEER` / `REPORTING_HEAD`; 30-min inactivity session. `js/admin/*` is the admin/reporting-head area (own localStorage state).
- Domain: Tamil Nadu school hi-tech-lab support tickets (keyed by UDISE code, district/block), conveyance (₹/km, base pincode, haversine/OSRM/Google distances), WhatsApp/Excel reports (ExcelJS, SheetJS), OCR import (Tesseract), portal/CCC scraping (`portalSync.js`, `cccLiveScraper.js`, `cccMirrorDashboard.js`). `sw.js` is network-only with cache purge; the worker also serves a self-unregistering `/sw.js`.

## Known issues to be aware of
- Resend key was removed from `worker.js` (now `env.RESEND_API_KEY` Worker secret) but remains in git history: rotate it.
- `/api/calls` and `/api/users` have no authentication (CORS `*`); any client can overwrite all data.
- Passwords are plaintext in client code and localStorage.
