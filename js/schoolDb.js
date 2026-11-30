/**
 * School database (replaces StackSchools.com lookups).
 * Source: /data/schools.json, generated from the department Excel files by tools/build-schools.mjs.
 * Compact format: { version, cols:[udise,name,district,block,type,lat,lng,smartboards,pincode], data:[[...]] }
 * Contains no phone numbers or personal data.
 */
(function () {
  const IDB_NAME = 'ks_school_db';
  const IDB_KEY = 'schools_v1';

  function idbGet() {
    return new Promise((resolve) => {
      try {
        const req = indexedDB.open(IDB_NAME, 1);
        req.onupgradeneeded = () => req.result.createObjectStore('kv');
        req.onerror = () => resolve(null);
        req.onsuccess = () => {
          const g = req.result.transaction('kv').objectStore('kv').get(IDB_KEY);
          g.onsuccess = () => resolve(g.result || null);
          g.onerror = () => resolve(null);
        };
      } catch (e) { resolve(null); }
    });
  }
  function idbPut(value) {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore('kv');
      req.onsuccess = () => req.result.transaction('kv', 'readwrite').objectStore('kv').put(value, IDB_KEY);
    } catch (e) { /* offline cache is best effort */ }
  }

  const rad = (x) => (x * Math.PI) / 180;

  class SchoolDb {
    constructor() {
      this.ready = false;
      this.version = null;
      this.byUdise = new Map();
      this.list = [];
      this.districts = [];
      this._loading = null;
    }

    /** Loads the directory once (network first, IndexedDB copy when offline). */
    load() {
      if (this._loading) return this._loading;
      this._loading = (async () => {
        let payload = null;
        try {
          const res = await fetch('/data/schools.json');
          if (res.ok) {
            payload = await res.json();
            let same = false;
            try { same = localStorage.getItem('KSSMART_SCHOOLS_IDB_V') === String(payload.version); } catch (e) {}
            if (!same) { idbPut(payload); try { localStorage.setItem('KSSMART_SCHOOLS_IDB_V', String(payload.version)); } catch (e) {} }   // the offline copy is only rewritten when the list changed
          }
        } catch (e) { /* offline */ }
        if (!payload) payload = await idbGet();
        if (!payload || !Array.isArray(payload.data)) {
          console.warn('[SchoolDb] School directory unavailable');
          this._loading = null;
          return false;
        }
        this._index(payload);
        this.applyFixes();
        return true;
      })();
      return this._loading;
    }

    _index(payload) {
      this.version = payload.version;
      const dset = new Set();
      this.list = payload.data.map((r) => {
        const s = { udise: r[0], schoolName: r[1], district: r[2], block: r[3], type: r[4],
                    lat: r[5], lng: r[6], smartboards: r[7], pincode: r[8], _q: '' };
        s._q = (s.schoolName + ' ' + s.udise + ' ' + s.block + ' ' + s.district).toLowerCase();
        dset.add(s.district);
        this.byUdise.set(s.udise, s);
        return s;
      });
      this.districts = [...dset].sort();
      this.ready = true;
      if (typeof window.dispatchEvent === 'function') window.dispatchEvent(new CustomEvent('schooldb:ready'));
      console.log('[SchoolDb] Loaded ' + this.list.length + ' schools (v' + this.version + ')');
    }

    /** Loads the Reporting Head's location corrections (signed-in users only) and applies them to the school list. */
    async applyFixes() {
      if (!this.ready || !window.authStore || !window.authStore.getToken()) return;
      try {
        const res = await window.authStore.authFetch('/api/gps-fixes', { cache: 'no-store' });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.fixes) return;
        for (const s of this.list) { if (s.gpsFix) { s.lat = s.origLat; s.lng = s.origLng; s.gpsFix = null; } }
        for (const [udise, f] of Object.entries(data.fixes)) {
          const s = this.byUdise.get(udise);
          if (!s) continue;
          s.origLat = s.lat; s.origLng = s.lng;
          s.lat = f.lat; s.lng = f.lng;
          s.gpsFix = { byName: f.byName, at: f.at, note: f.note };
        }
        if (typeof window.dispatchEvent === 'function') window.dispatchEvent(new CustomEvent('schooldb:fixed'));
      } catch (e) { /* offline: keep the Excel locations */ }
    }

    /** Reporting Head: correct a school's location (lat = null removes the correction). */
    async saveGpsFix(udise, lat, lng, note) {
      const res = await window.authStore.authFetch('/api/gps-fixes/fix', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ udise, lat, lng, note }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.success === false) throw new Error(data.error || 'Could not save');
      await this.applyFixes();
    }

    get(udise) {
      return this.byUdise.get(String(udise || '').trim()) || null;
    }

    /** {lat,lng} for a UDISE code, or null when unknown / no GPS in the source data. */
    coords(udise) {
      const s = this.get(udise);
      return s && s.lat !== null && s.lat !== undefined ? { lat: s.lat, lng: s.lng } : null;
    }

    search(query, opts = {}) {
      const q = String(query || '').trim().toLowerCase();
      const limit = opts.limit || 50;
      const out = [];
      for (const s of this.list) {
        if (opts.district && s.district !== opts.district) continue;
        if (q && !s._q.includes(q)) continue;
        out.push(s);
        if (out.length >= limit) break;
      }
      return out;
    }

    /** Schools nearest to a point (km, straight line), optionally limited to a district. */
    nearest(lat, lng, n = 10, opts = {}) {
      const scored = [];
      for (const s of this.list) {
        if (s.lat === null || s.lat === undefined) continue;
        if (opts.district && s.district !== opts.district) continue;
        scored.push({ school: s, km: this.haversine(lat, lng, s.lat, s.lng) });
      }
      scored.sort((a, b) => a.km - b.km);
      return scored.slice(0, n);
    }

    haversine(lat1, lon1, lat2, lon2) {
      const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 +
                Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lon2 - lon1) / 2) ** 2;
      return 2 * 6371 * Math.asin(Math.sqrt(a));
    }

    /** Google Maps link: exact GPS when known, otherwise a name search. */
    mapUrl(udise, schoolName = '') {
      const c = this.coords(udise);
      if (c) return 'https://www.google.com/maps/search/?api=1&query=' + c.lat + ',' + c.lng;
      const s = this.get(udise);
      const name = (s && s.schoolName) || schoolName;
      return 'https://www.google.com/maps/search/?api=1&query=' +
        encodeURIComponent((name ? name + ' ' : '') + (udise ? 'UDISE ' + udise + ' ' : '') + 'Tamil Nadu');
    }

    directionsUrl(udise, schoolName = '') {
      const c = this.coords(udise);
      return c ? 'https://www.google.com/maps/dir/?api=1&destination=' + c.lat + ',' + c.lng : this.mapUrl(udise, schoolName);
    }
  }

  window.schoolDb = new SchoolDb();
  // 0.8 MB download + 3.4 MB of JSON to parse and index: start once the page is up, not before the first paint (slow on phones)
  const startLoad = () => setTimeout(() => window.schoolDb.load(), 800);
  if (typeof window.addEventListener === 'function') {
    if (typeof document !== 'undefined' && document.readyState === 'complete') startLoad(); else window.addEventListener('load', startLoad);
    // tickets drawn before the list arrived get their AI / school details now
    window.addEventListener('schooldb:ready', () => { try { if (window.tracker && window.authStore && window.authStore.currentUser) window.tracker.render(); } catch (e) {} });
  }

  // Drop-in replacement for the old StackSchools link helper: every caller now opens Google Maps.
  window.getSchoolMapUrl = (udise, schoolName) => window.schoolDb.mapUrl(udise, schoolName);
  window.getStackSchoolsDirectUrl = window.getSchoolMapUrl; // legacy name, no longer uses StackSchools
})();
