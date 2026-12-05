/**
 * Field Call Tracker - Core Application State & Storage (Centralized Cloud Database Architecture)
 */

const STORAGE_KEY = 'NAGAPATTINAM_FIELD_CALLS_V1';
const SETTINGS_KEY = 'NAGAPATTINAM_TRACKER_SETTINGS_V1';
const DB_VERSION_KEY = 'KSSMART_CENTRAL_DB_VERSION_2';   // renamed: the old key could hold a version whose list never fitted in storage
const CACHE_CALLS_KEY = 'KSSMART_CENTRAL_CACHED_CALLS';
const PENDING_KEY = 'KSSMART_PENDING_CHANGES_';   // + user id: changes not yet accepted by the server. Kept through sign-out.
const NOT_COMPARED = ['warnings', 'isDuplicate', 'ipAddress', 'ownerId', 'ownerName', 'clientKey'];

// the removed CCC portal sync left an access token behind, and its bookmarklet put it in the address
try {
  ['KS_CCC_JWT_TOKEN', 'KS_CCC_TOKEN_SAVED_AT', 'KS_CCC_TOKEN_USER', 'KS_CCC_LAST_SYNC', 'KS_CCC_UNREAD_COUNT', 'KS_CCC_TICKET_COUNTER'].forEach((k) => localStorage.removeItem(k));
  const url = new URL(window.location.href);
  if (url.searchParams.has('token') || url.searchParams.has('ccc_token')) {
    url.searchParams.delete('token');
    url.searchParams.delete('ccc_token');
    window.history.replaceState({}, '', url.pathname + url.search);
  }
} catch (e) {}

const defaultSettings = {
  ratePerKm: 5,
  basePincode: '609703',
  theme: 'light'
};

// The ticket list is cached in IndexedDB (localStorage holds only about 5 MB). One record holds the list together with
// its version, so the two can never disagree. Do not use Cache Storage: index.html empties it on every load.
function openCallCache() {
  if (window.callCacheStore) return window.callCacheStore;
  if (typeof indexedDB === 'undefined') return null;
  const open = () => new Promise((resolve, reject) => {
    const req = indexedDB.open('kssmart_cache', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('kv');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  let db = null;
  const run = async (mode, action) => {
    db = db || open();
    const handle = await db;
    return new Promise((resolve, reject) => {
      const tx = handle.transaction('kv', mode);
      const req = action(tx.objectStore('kv'));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  };
  return {
    get: () => run('readonly', (st) => st.get('calls')),
    put: (value) => run('readwrite', (st) => st.put(value, 'calls')),
    clear: () => run('readwrite', (st) => st.delete('calls'))
  };
}

class AppStore {
  constructor() {
    this.calls = [];
    this.version = 0;          // set together with the list, from the cache or the server
    this.scope = '';           // which tickets the server gives this person; a change means download all again
    this._cache = openCallCache();
    this._cacheLoaded = false;
    this.settings = { ...defaultSettings };
    this.listeners = [];
    this._isSyncing = false;
    this.maxId = 0;            // highest ticket number on the server, all districts
    this._base = [];           // the tickets as last saved or loaded, to work out what changed
    this._pushes = 0;
    this._retryAt = 0;
    this._memPending = {};
    this.init();
  }

  getUserSettingsKey() {
    return SETTINGS_KEY;
  }

  init() {
    // 1. Load User Settings
    const savedSettings = localStorage.getItem(SETTINGS_KEY) || localStorage.getItem('fieldCallTracker_settings_v1');
    if (savedSettings) {
      try {
        this.settings = { ...defaultSettings, ...JSON.parse(savedSettings) };
      } catch (e) {
        console.error('Error loading settings:', e);
      }
    }
    document.documentElement.setAttribute('data-theme', this.settings.theme || 'light');

    // 2. Initial UI paint, then the cached list, then ask the server only for what changed
    this.notify();
    this.setupCloudSync();
    this.ready = this._loadCache();
  }

  async _loadCache() {
    try {
      const record = this._cache && await Promise.race([this._cache.get(), new Promise((r) => setTimeout(r, 3000))]);
      let calls = null;
      if (record && record.uid === this._userId() && Array.isArray(record.calls)) calls = record.calls;
      else if (!record) {
        // the list the previous version of the app kept: shown until the download arrives, with no version
        const old = localStorage.getItem(CACHE_CALLS_KEY) || localStorage.getItem(STORAGE_KEY);
        if (old) calls = JSON.parse(old);
      }
      // anything already on the screen (a download or a new ticket) is newer than the cache
      if (Array.isArray(calls) && !this.version && !this.calls.length) {
        this.calls = calls;
        if (record && record.uid === this._userId()) {
          this.version = record.version || 0;
          this.scope = record.scope || '';
          this.maxId = Math.max(this.maxId, record.maxId || 0);
        }
        this.enrichCalls();
        this._applyPending();
        this._snapshot();
        this.notify();
      }
    } catch (e) {
      console.warn('[Cache] could not read the ticket list', e);
    }
    this._cacheLoaded = true;
    await this.fetchCloudCalls(false);
  }

  clearCache() {
    this.version = 0;
    this.scope = '';
    if (this._cache) Promise.resolve(this._cache.clear()).catch(() => {});
  }

  setupCloudSync() {
    // Cross-tab broadcast channel
    if ('BroadcastChannel' in window) {
      try {
        this.broadcastChannel = new BroadcastChannel('kssmart_central_sync_v2');
        this.broadcastChannel.onmessage = (msg) => {
          if (msg.data && msg.data.type === 'SYNC') {
            this.fetchCloudCalls(false);
          }
        };
      } catch (e) {}
    }

    // High-priority mobile wakeup triggers (instant sync on app open, tab switch, unlock)
    // on phones opening the app fires pageshow, focus and visibilitychange together: each used to download every ticket again
    window.addEventListener('focus', () => this.fetchCloudCalls(false));
    window.addEventListener('pageshow', () => this.fetchCloudCalls(false));
    window.addEventListener('online', () => this.fetchCloudCalls(false));
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        this.fetchCloudCalls(false);
      }
    });

    // Touch wakeup for mobile (scrolling does not trigger it): when the user taps, check the cloud if the last tap check was over 15 s ago
    let lastTouchSync = 0;
    const touchWakeup = () => {
      const now = Date.now();
      if (now - lastTouchSync > 15000) {
        lastTouchSync = now;
        this.fetchCloudCalls(false);
      }
    };
    window.addEventListener('pointerdown', touchWakeup, { passive: true });

    // Heartbeat every 30 s: Cloudflare's free plan allows 100,000 requests a day, and 2 s used them up with a few screens open.
    // Own changes are still sent at once, and opening or returning to the app checks immediately.
    if (this._syncInterval) clearInterval(this._syncInterval);
    this._syncInterval = setInterval(() => {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        this.fetchCloudCalls(false);
      }
    }, 30000);
  }

  async fetchCloudCalls(force = false) {
    if (this._isSyncing || !this._cacheLoaded) return;
    if (!window.authStore || !window.authStore.getToken()) return; // not signed in: no cloud access
    this._isSyncing = true;
    const uid = this._userId();
    const pushes = this._pushes;

    const controller = new AbortController();
    const changesOnly = !force && !!this.version;
    const timeoutId = setTimeout(() => controller.abort(), 20000);   // the reply may be the whole list on a weak mobile signal
    let again = false;

    try {
      const url = changesOnly ? `/api/calls?v=${this.version}&delta=1&t=${Date.now()}` : `/api/calls?t=${Date.now()}`;
      const res = await window.authStore.authFetch(url, {
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache, no-store' },
        signal: controller.signal
      });
      clearTimeout(timeoutId);

      if (!res.ok) return;

      const data = await res.json();
      if (!data || typeof data !== 'object') return;

      // If server returned modified: false, client is already in sync with Central DB
      // a save finished while this was on its way: the reply may be older than what was just sent
      if (pushes !== this._pushes || uid !== this._userId()) return;
      if (data.maxId) this.maxId = data.maxId;

      if (data.modified === false && changesOnly) { this._sendPending(); return; }

      // New data available from Central Database!
      const serverVersion = data.version || 1;
      if (data.delta) {
        if (!changesOnly) return;
        if (data.scope !== undefined && this.scope && data.scope !== this.scope) { this.version = 0; again = true; return; }
        this.calls = this._mergeDelta(Array.isArray(data.changed) ? data.changed : [], Array.isArray(data.removed) ? data.removed : []);
      } else {
        if (!Array.isArray(data.calls)) return;   // not a ticket list: keep what is on the screen
        this.calls = data.calls;
      }
      if (data.scope !== undefined) this.scope = data.scope;

      console.log(`[CENTRAL DB] Synced v${serverVersion}: ${data.delta ? (data.changed || []).length + ' changed' : this.calls.length + ' calls'}`);

      this.version = serverVersion;
      this.enrichCalls();
      this._applyPending();   // changes still waiting to be sent stay visible
      this._snapshot();

      // Persist to local storage cache
      this._cacheCalls();

      // Notify all UI views to update immediately
      this.notify();
      this._sendPending();
    } catch (e) {
      clearTimeout(timeoutId);
    } finally {
      this._isSyncing = false;
      if (again) this.fetchCloudCalls(true);
    }
  }

  // Only the tickets that changed or went, laid over the list we have. Waiting new tickets are set aside and put back
  // by _applyPending(), so a server ticket with the same number never overwrites one.
  _mergeDelta(changed, removed) {
    const waiting = new Set(this._pending().filter((op) => op.op === 'add').map((op) => op.call.clientKey));
    const gone = new Set(removed.map(String));
    const incoming = new Map(changed.map((c) => [String(c.id), c]));
    const kept = [];
    this.calls.forEach((c) => {
      if (c.clientKey && waiting.has(c.clientKey)) return;
      const id = String(c.id);
      if (incoming.has(id)) { kept.push(incoming.get(id)); incoming.delete(id); }
      else if (!gone.has(id)) kept.push(c);
    });
    return [...incoming.values()].sort((a, b) => Number(b.id) - Number(a.id)).concat(kept);
  }

  _userId() {
    const u = window.authStore && window.authStore.currentUser;
    return (u && u.id) || 'signed-in';
  }

  // the cache is only a convenience: failing to store it must not stop the screen updating or the upload
  _cacheCalls() {
    if (!this._cache) return;
    const record = { uid: this._userId(), version: this.version, scope: this.scope, maxId: this.maxId, calls: this.calls };
    let saved;
    try { saved = this._cache.put(record); } catch (e) { saved = Promise.reject(e); }
    Promise.resolve(saved).then(() => {
      // the old copies are no longer needed; their space is for changes waiting to be sent
      [CACHE_CALLS_KEY, STORAGE_KEY, DB_VERSION_KEY].forEach((k) => localStorage.removeItem(k));
    }).catch((e) => {
      console.warn('[Cache] could not store the ticket list', e);
      Promise.resolve(this._cache.clear()).catch(() => {});   // never leave an older list behind
    });
  }

  // ---- what changed, and sending it ----
  // Only the changed fields of changed tickets are uploaded, never the whole list.

  _districtKeyOf(name) {
    return window.districtKey ? window.districtKey(name) : String(name || '').toLowerCase();
  }

  _snapshot() {
    this._base = this.calls.map((c) => ({ id: String(c.id), key: c.clientKey || '', district: this._districtKeyOf(c.district), json: JSON.stringify(c) }));
    this._baseByKey = new Map(this._base.filter((b) => b.key).map((b) => [b.key, b]));
    this._baseById = new Map();
    this._base.forEach((b) => { const l = this._baseById.get(b.id); if (l) l.push(b); else this._baseById.set(b.id, [b]); });
  }

  _baseOf(c) {
    if (c.clientKey && this._baseByKey && this._baseByKey.has(c.clientKey)) return this._baseByKey.get(c.clientKey);
    const same = (this._baseById && this._baseById.get(String(c.id))) || [];
    return same.find((b) => b.district === this._districtKeyOf(c.district)) || same[0] || null;
  }

  _ref(c) {
    const ref = { id: c.id, district: c.district || '' };
    if (c.clientKey) ref.key = c.clientKey;
    return ref;
  }

  /** Queue everything that differs from the last snapshot. Deletes are only ever queued by deleting. */
  _queueChanges() {
    const ops = [];
    this.calls.forEach((c) => {
      const base = this._baseOf(c);
      if (!base) {
        if (!c.clientKey) c.clientKey = this._userId() + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
        ops.push({ op: 'add', call: JSON.parse(JSON.stringify(c)) });
        return;
      }
      if (base.key && !c.clientKey) c.clientKey = base.key;   // an import rebuilds the ticket object
      const json = JSON.stringify(c);
      if (json === base.json) return;
      const before = JSON.parse(base.json), after = JSON.parse(json), set = {};
      const dated = !!(window.parseCallDate && window.parseCallDate(after.ticketRaisedOn));   // then the age is only worked out
      Object.keys(after).forEach((k) => { if (!NOT_COMPARED.includes(k) && !(k === 'ageDays' && dated) && JSON.stringify(after[k]) !== JSON.stringify(before[k])) set[k] = after[k]; });
      if (Object.keys(set).length) ops.push({ op: 'set', ...this._ref(before), set });
    });
    this._queue(ops);
    this._snapshot();
  }

  _queueDeletes(removed) {
    this._queue(removed.filter((c) => this._baseOf(c)).map((c) => ({ op: 'del', ...this._ref(c) })));
  }

  _pending(uid = this._userId()) {
    if (this._memPending[uid]) return this._memPending[uid];   // storage was full: memory is the only complete copy
    try { return JSON.parse(localStorage.getItem(PENDING_KEY + uid) || '[]'); } catch (e) { return []; }
  }

  _setPending(list, uid = this._userId()) {
    const write = () => {
      if (list.length) localStorage.setItem(PENDING_KEY + uid, JSON.stringify(list));
      else localStorage.removeItem(PENDING_KEY + uid);
      delete this._memPending[uid];
    };
    try { write(); return; } catch (e) {}
    try {
      // make room: the cached list can always be downloaded again
      [CACHE_CALLS_KEY, STORAGE_KEY, DB_VERSION_KEY].forEach((k) => localStorage.removeItem(k));
      write();
    } catch (e) {
      this._memPending[uid] = list;
      console.warn('[Sync] browser storage is full: unsent changes are only kept while this page stays open', e);
    }
  }

  _queue(ops) {
    if (!ops.length) return;
    ops.forEach((op) => { op.oid = Date.now().toString(36) + Math.random().toString(36).slice(2, 8); });
    this._setPending(this._pending().concat(ops));
  }

  /** Put the unsent changes on top of a list from the server or the cache. */
  _applyPending() {
    const find = (op) => this.calls.findIndex((c) => op.key ? c.clientKey === op.key : String(c.id) === String(op.id) && this._districtKeyOf(c.district) === this._districtKeyOf(op.district));
    const moved = {};
    this._pending().forEach((op) => {
      if (op.op === 'add') {
        const i = this.calls.findIndex((c) => c.clientKey === op.call.clientKey);
        if (i !== -1) { this.calls[i] = { ...this.calls[i], ...op.call, id: this.calls[i].id }; return; }
        const call = { ...op.call };
        if (this.calls.some((c) => String(c.id) === String(call.id))) {
          const to = this.nextId();
          moved[call.clientKey] = { from: call.id, to };
          call.id = to;
        }
        this.calls.unshift(call);
        return;
      }
      const i = find(op);
      if (i === -1) return;
      if (op.op === 'del') { this.calls.splice(i, 1); return; }
      this.calls[i] = { ...this.calls[i], ...op.set };
    });
    this._keepNumbers(moved);
  }

  // a waiting ticket that had to take another number keeps it, in the queue and in an open drawer
  _keepNumbers(moved) {
    if (!Object.keys(moved).length) return;
    this._setPending(this._pending().map((op) => {
      const m = op.key ? moved[op.key] : op.call && moved[op.call.clientKey];
      if (!m) return op;
      return op.call ? { ...op, call: { ...op.call, id: m.to } } : { ...op, id: m.to };
    }));
    Object.values(moved).forEach((m) => {
      if (window.tracker && String(window.tracker.activeEditId) === String(m.from)) window.tracker.activeEditId = m.to;
    });
  }

  _today() {
    const d = new Date();
    return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
  }

  nextId() {
    this.maxId = this.calls.reduce((m, c) => Math.max(m, Number(c.id) || 0), this.maxId) + 1;
    return this.maxId;
  }

  // the server gave a new ticket another number because that one was taken
  _renumber(map, uid) {
    const keys = Object.keys(map || {});
    if (!keys.length) return;
    keys.forEach((key) => {
      const call = this.calls.find((c) => c.clientKey === key);
      if (!call || String(call.id) === String(map[key])) return;
      if (window.tracker && String(window.tracker.activeEditId) === String(call.id)) window.tracker.activeEditId = map[key];
      call.id = map[key];
    });
    this._setPending(this._pending(uid).map((op) => (op.key && map[op.key] ? { ...op, id: map[op.key] } : op)), uid);
    this._snapshot();
    this.notify();
  }

  /** Send the queue, one request at a time. Returns the running send. */
  _sendPending(now = false) {
    if (this._sending) return this._sending;
    if (!window.authStore || !window.authStore.getToken() || (!now && Date.now() < this._retryAt) || !this._pending().length) return Promise.resolve();
    this._sending = this._send().catch((e) => console.warn('[Sync] not sent yet', e)).then(() => {
      this._sending = null;
      const left = this._pending().length;
      if (left) this._retryAt = Date.now() + 10000;
      this._showPending(left);
    });
    return this._sending;
  }

  /** Up to 200 changes and about 1.5 MB, always at least one. */
  _nextBatch(pending) {
    const batch = [];
    let size = 0;
    for (const op of pending.slice(0, 200)) {
      size += JSON.stringify(op).length;
      if (batch.length && size > 1500000) break;
      batch.push(op);
    }
    return batch;
  }

  async _send() {
    let reload = false, everything = false;
    while (window.authStore.getToken()) {
      const uid = this._userId();
      const batch = this._nextBatch(this._pending(uid));
      if (!batch.length) break;
      const res = await window.authStore.authFetch('/api/calls/changes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ops: batch })
      });
      if (!res.ok) break;
      const data = await res.json();
      if (!data || !data.success) break;
      const sent = new Set(batch.map((op) => op.oid));
      this._setPending(this._pending(uid).filter((op) => !sent.has(op.oid)), uid);
      this._pushes++;
      if (uid !== this._userId()) return;
      if (data.maxId) this.maxId = data.maxId;
      this._renumber(data.renumbered, uid);
      // exactly our own save and nothing else: the screen is already right. Otherwise fetch the server's list.
      if (data.version === this.version + 1 && !data.repaired && !data.extracted && !data.refused && !data.missing) { this.version = data.version; this._cacheCalls(); }
      else {
        reload = true;
        // a change the server did not accept is not in "what changed": only a full download puts the screen right
        if (data.repaired || data.refused || data.missing) { everything = true; this.version = 0; this._cacheCalls(); }
      }
      if ((data.refused || data.missing) && typeof window.alert === 'function') {
        window.alert((data.refused || 0) + (data.missing || 0) + ' change(s) could not be saved: the ticket was deleted, is outside your district, or only the Reporting Head can do that.');
      }
    }
    if (this.broadcastChannel) this.broadcastChannel.postMessage({ type: 'SYNC' });
    if (reload) setTimeout(() => this.fetchCloudCalls(everything), 300);
  }

  // a small notice while changes are waiting for a connection
  _showPending(count) {
    if (!document.body || !document.createElement) return;
    let el = document.getElementById('unsentNotice');
    if (!el) {
      if (!count) return;
      el = document.createElement('div');
      el.id = 'unsentNotice';
      el.setAttribute('role', 'status');
      el.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:76px;z-index:9999;background:#e8a317;color:#1c2430;padding:6px 14px;border-radius:999px;font-weight:700;font-size:13px;white-space:nowrap;pointer-events:none;';
      document.body.appendChild(el);
    }
    el.hidden = !count;
    const unsafe = !!this._memPending[this._userId()];
    el.style.background = unsafe ? '#b42318' : '#e8a317';
    el.style.color = unsafe ? '#fff' : '#1c2430';
    el.textContent = count + (count === 1 ? ' change' : ' changes') + (unsafe ? ' not sent: keep the app open' : ' waiting to be sent');
  }

  async saveCalls() {
    this.enrichCalls();
    this._queueChanges();
    this._cacheCalls();
    this.notify();
    return this._sendPending(true);
  }

  enrichCalls() {
    const user = (window.authStore && window.authStore.currentUser) || null;
    const defaultDistrict = (user && user.district) ? user.district : 'Nagapattinam';
    const userRate = (user && user.conveyanceRate && !isNaN(parseFloat(user.conveyanceRate)) && parseFloat(user.conveyanceRate) > 0)
      ? parseFloat(user.conveyanceRate)
      : ((this.settings && this.settings.ratePerKm) ? parseFloat(this.settings.ratePerKm) : 5);

    this.calls.forEach((c) => {
      if (!c.district) {
        c.district = defaultDistrict;
      }
      if (!c.block) {
        if (!c.block && window.udiseGeoEngine) {
          c.block = window.udiseGeoEngine.getBlock(c.udise);
        }
        if (!c.block) c.block = defaultDistrict;
      }
      if (c.ipAddress) delete c.ipAddress;   // an old build invented lab IP addresses from the UDISE code; they were never real

      // Age in days is worked out from the dates each time: open tickets age up to today, closed ones stop at the closing date
      const raised = window.parseCallDate ? window.parseCallDate(c.ticketRaisedOn) : null;
      if (raised) {
        const closed = String(c.status || '').trim() === 'Completed' ? window.parseCallDate(c.dateClosed) : null;
        const end = closed || new Date();
        end.setHours(12, 0, 0, 0);
        c.ageDays = Math.max(0, Math.round((end.getTime() - raised.getTime()) / 86400000));
      }

      // Auto-migrate conveyance cost on existing saved calls
      if (c.distanceKm !== null && c.distanceKm !== undefined && c.distanceKm !== '') {
        const cleanDist = parseFloat(String(c.distanceKm).replace(/[^0-9.]/g, ''));
        if (!isNaN(cleanDist) && cleanDist >= 0) {
          c.distanceKm = cleanDist;
          if (c.conveyanceCost === null || c.conveyanceCost === undefined || isNaN(parseFloat(c.conveyanceCost))) {
            c.conveyanceCost = Math.round(cleanDist * userRate);
          }
        }
      }
    });
  }

  switchUser(user) {
    this.notify();
    this.fetchCloudCalls(false);   // just signed in: do not wait for the 30 s heartbeat to show the tickets
    if (typeof window.updateGlobalKpiCards === 'function') {
      window.updateGlobalKpiCards(this.calls, this.settings);
    }
  }

  saveSettings() {
    const settingsKey = this.getUserSettingsKey();
    const jsonStr = JSON.stringify(this.settings);
    localStorage.setItem(settingsKey, jsonStr);
    localStorage.setItem(SETTINGS_KEY, jsonStr);
    document.documentElement.setAttribute('data-theme', this.settings.theme);
    this.notify();
  }

  toggleTheme() {
    // Only the colours change: do not re-render every list and report (that took ~0.5 s with 700 tickets).
    // Transitions are switched off for two frames, or thousands of elements animate their colours at once.
    this.settings.theme = this.settings.theme === 'light' ? 'dark' : 'light';
    const root = document.documentElement;
    root.classList.add('theme-switching');
    const json = JSON.stringify(this.settings);
    localStorage.setItem(this.getUserSettingsKey(), json);
    localStorage.setItem(SETTINGS_KEY, json);
    root.setAttribute('data-theme', this.settings.theme);
    // the new colours paint first; the chart picks up its theme colours just after
    requestAnimationFrame(() => requestAnimationFrame(() => {
      root.classList.remove('theme-switching');
      setTimeout(() => { try { if (window.dashboard && typeof window.dashboard.updateDashboard === 'function') window.dashboard.updateDashboard(this.calls, this.settings); } catch (e) {} }, 0);
    }));
  }

  subscribe(listener) {
    this.listeners.push(listener);
  }

  notify() {
    this.listeners.forEach(fn => {
      try { fn(this.calls, this.settings); } catch(e) { console.error('Listener error:', e); }
    });
    // Explicit global notification hooks for zero-delay UI sync across Mobile & Desktop
    try {
      if (typeof window.updateGlobalKpiCards === 'function') {
        window.updateGlobalKpiCards(this.calls, this.settings);
      }
    } catch(e) {}
    try {
      if (window.dashboard && typeof window.dashboard.updateDashboard === 'function') {
        window.dashboard.updateDashboard(this.calls, this.settings);
      }
    } catch(e) {}
    try {
      if (window.tracker && typeof window.tracker.render === 'function') {
        window.tracker.render();
      }
    } catch(e) {}
    try {
      if (window.routePlanner && typeof window.routePlanner.populateAvailableCalls === 'function') {
        window.routePlanner.populateAvailableCalls();
      }
    } catch(e) {}
    try {
      if (typeof window.generateAndPopulateDailyReport === 'function') {
        window.generateAndPopulateDailyReport();
      }
    } catch(e) {}
    try {
      if (typeof window.renderSingleCallCards === 'function') {
        window.renderSingleCallCards();
      }
    } catch(e) {}
  }

  // Record Mutation Methods
  getCallById(id) {
    if (id === undefined || id === null) return null;
    return this.calls ? (this.calls.find(c => String(c.id) === String(id) || (Number(id) > 0 && Number(c.id) === Number(id))) || null) : null;
  }

  updateCall(id, updatedFields, rateOverride) {
    const idx = this.calls.findIndex(c => String(c.id) === String(id));
    if (idx !== -1) {
      const currentCall = this.calls[idx];
      
      // Auto-calculate conveyance cost ONLY when distance is manually provided by engineer
      if ('distanceKm' in updatedFields) {
        const parseNum = (val) => {
          if (val === null || val === undefined || val === '') return null;
          const cleaned = String(val).replace(/[^0-9.]/g, '');
          if (cleaned === '') return null;
          const num = parseFloat(cleaned);
          return isNaN(num) ? null : num;
        };

        const dist = parseNum(updatedFields.distanceKm);
        const userRate = (window.authStore && window.authStore.currentUser && window.authStore.currentUser.conveyanceRate) ? parseFloat(window.authStore.currentUser.conveyanceRate) : null;
        const rate = rateOverride || ((userRate && !isNaN(userRate) && userRate > 0) ? userRate : ((this.settings && this.settings.ratePerKm) ? parseFloat(this.settings.ratePerKm) : 5));

        if (dist !== null && dist >= 0) {
          updatedFields.distanceKm = dist;
          updatedFields.conveyanceCost = Math.round(dist * rate);
          updatedFields.isManualInput = true;
        } else {
          updatedFields.distanceKm = null;
          updatedFields.conveyanceCost = null;
          updatedFields.isManualInput = false;
        }
      }

      // Auto-set Date Closed when status is set to Completed (case-insensitive)
      const norm = (s) => (s || '').trim().toLowerCase();
      if (updatedFields.status !== undefined && updatedFields.status !== null) {
        if (norm(updatedFields.status) === 'completed') {
          if (!updatedFields.dateClosed) {
            updatedFields.dateClosed = currentCall.dateClosed || this._today();
          }
        } else if (norm(currentCall.status) === 'completed' && norm(updatedFields.status) !== 'completed') {
          updatedFields.dateClosed = '';
        }
      }

      // Handle ownCashSpent numeric parsing
      if ('ownCashSpent' in updatedFields) {
        const cash = parseFloat(updatedFields.ownCashSpent);
        updatedFields.ownCashSpent = (!isNaN(cash) && cash >= 0) ? cash : 0;
      }

      this.calls[idx] = { ...currentCall, ...updatedFields };
      this.saveCalls();
      return true;
    }
    return false;
  }

  // The school's own district. An engineer's save only keeps tickets of districts they cover, so anything else stays in their own.
  _districtForNewCall(data) {
    const user = (window.authStore && window.authStore.currentUser) || {};
    const school = window.schoolDb && window.schoolDb.get(data.udise);
    const wanted = data.district || (school && school.district) || '';
    const key = window.districtKey || ((n) => String(n || '').toLowerCase());
    const name = window.canonicalDistrict || ((n) => n);
    if (wanted && (user.role !== 'FIELD_ENGINEER' || [user.district].concat(user.districts || []).some((d) => key(d) === key(wanted)))) return name(wanted);
    return user.district || 'Nagapattinam';
  }

  addCall(newCallData) {
    const nextId = this.nextId();
    
    // Auto-calculate age from raised date or use explicitly provided ageDays
    let ageDays = (newCallData.ageDays !== undefined && newCallData.ageDays !== null) ? parseInt(newCallData.ageDays) : 0;
    if (isNaN(ageDays) || ageDays < 0) ageDays = 0;

    const raisedDate = window.parseCallDate ? window.parseCallDate(newCallData.ticketRaisedOn) : null;
    if (raisedDate) {
      const today = new Date();
      today.setHours(12, 0, 0, 0);
      const calculatedAge = Math.round((today - raisedDate) / (1000 * 60 * 60 * 24));   // whole calendar days: raised today = 0
      if (calculatedAge > 0) ageDays = calculatedAge;
    }

    const isManual = newCallData.isManualInput === true;
    const dist = isManual ? parseFloat(newCallData.distanceKm) : null;
    const user = (window.authStore && window.authStore.currentUser) || null;
    const userRate = parseFloat(user && user.conveyanceRate);
    const rate = userRate > 0 ? userRate : (parseFloat(this.settings.ratePerKm) || 5);   // same rate as when a ticket is edited
    const conveyanceCost = (isManual && !isNaN(dist) && dist >= 0) ? Math.round(dist * rate) : null;
    const ownCash = parseFloat(newCallData.ownCashSpent);

    const fullCall = {
      id: nextId,
      udise: newCallData.udise || '',
      district: this._districtForNewCall(newCallData),
      ticketId: newCallData.ticketId || '',
      block: newCallData.block || '',
      schoolName: newCallData.schoolName || '',
      issue: newCallData.issue || '',
      category: newCallData.category || 'TICKETING TOOL TICKET',
      aiName: newCallData.aiName || '',
      contactNo: newCallData.contactNo || '',
      zone611001: newCallData.zone611001 || 'NO',
      ticketRaisedOn: newCallData.ticketRaisedOn || this._today(),
      ageDays: ageDays,
      status: newCallData.status || 'Not Started',
      distanceKm: dist,
      conveyanceCost: conveyanceCost,
      isManualInput: isManual,
      distanceSource: isManual && newCallData.distanceSource ? newCallData.distanceSource : null,
      dateClosed: newCallData.status === 'Completed' ? this._today() : '',
      reasonIncomplete: newCallData.reasonIncomplete || '',
      actionTaken: newCallData.actionTaken || '',
      materialsUsed: newCallData.materialsUsed || '',
      labType: newCallData.labType || '',
      ownCashSpent: (!isNaN(ownCash) && ownCash >= 0) ? ownCash : 0,
      ownCashReason: newCallData.ownCashReason || '',
      hmName: newCallData.hmName || '',
      hmSignedSheet: newCallData.hmSignedSheet || '',
      visitedBy: newCallData.visitedBy || ''
    };

    this.calls.unshift(fullCall);
    this.saveCalls();
    return fullCall;
  }

  cleanDuplicateCalls() {
    if (window.authStore?.currentUser?.role === 'FIELD_ENGINEER') return;   // only the Reporting Head deletes
    const seenMap = new Map();
    const cleanList = [];

    this.calls.forEach(c => {
      const udiseStr = String(c.udise || '').trim();
      const issueCore = String(c.issue || '').toLowerCase().replace(/#ccc-\d+/g, '').trim();
      const ticket = String(c.ticketId || (String(c.issue || '').match(/Ticket #(\d+)/) || [])[1] || '');
      const key = `${ticket}_${udiseStr}_${String(c.schoolName || '')}_${issueCore}`;

      if (udiseStr && udiseStr !== '33190000000') {
        if (!seenMap.has(key)) {
          seenMap.set(key, true);
          cleanList.push(c);
        }
      } else {
        cleanList.push(c);
      }
    });

    const kept = new Set(cleanList);
    this._queueDeletes(this.calls.filter((c) => !kept.has(c)));
    this.calls = cleanList;
  }

  /** Reporting Head bulk delete: exactly the tickets named (matched on key, else number + district). Returns how many went. */
  deleteCalls(refs) {
    const same = (c, r) => (r.clientKey ? c.clientKey === r.clientKey : String(c.id) === String(r.id) && this._districtKeyOf(c.district) === this._districtKeyOf(r.district));
    const gone = new Set(refs.map((r) => this.calls.find((c) => same(c, r))).filter(Boolean));
    if (!gone.size) return 0;
    this._queueDeletes([...gone]);
    this.calls = this.calls.filter((c) => !gone.has(c));
    this.saveCalls();
    return gone.size;
  }

  deleteCall(id) {
    const gone = this.getCallById(id);   // one ticket, even if two still share a number
    if (!gone) return;
    this._queueDeletes([gone]);
    this.calls = this.calls.filter(c => c !== gone);
    this.saveCalls();
  }
}

// Global App Instance
window.appStore = new AppStore();
