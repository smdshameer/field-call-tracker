/**
 * Offline street map for Tamil Nadu (free OpenStreetMap data cut by tools/build-offline-maps.mjs).
 * Files live in public/maps/: tn.pmtiles (state overview), <district>.pmtiles (up to ~24 MB each), index.json,
 * the map style, fonts and the MapLibre/PMTiles libraries (self-hosted, so nothing comes from a CDN).
 * "Save for offline" copies one district into this browser's IndexedDB (the page's own cache storage is cleared on every
 * load by index.html, IndexedDB is not). A saved district draws with no internet at all.
 *   window.offlineMap.layer(district) -> Leaflet layer     window.offlineMap.save(district, onProgress)
 */
(function () {
  const DB = 'ks-offline-maps', STORE = 'files';
  const norm = (t) => String(t || '').toLowerCase().replace(/[^a-z]/g, '');

  class OfflineMap {
    constructor() { this.index = null; this._libs = null; this._regs = new Set(); this._proto = null; this._style = null; }

    // ---- which file belongs to a district ----
    async loadIndex() {
      if (this.index) return this.index;
      try { this.index = await (await fetch('/maps/index.json', { cache: 'no-cache' })).json(); } catch (e) { this.index = { districts: {} }; }
      return this.index;
    }

    /** { slug, district, bytes, maxzoom } of the district file for a name like "Nagapattinam", or null. */
    async info(name) {
      const idx = await this.loadIndex();
      let n = norm(name);
      if (!n) return null;
      n = { kanyakumari: 'kanniyakumari', nilgiris: 'thenilgiris', viluppuram: 'villupuram', kanchipuram: 'kancheepuram', thoothukudi: 'thoothukkudi', tiruchirapalli: 'tiruchirappalli' }[n] || n;   // spellings differ between the app and the school list
      const keys = Object.keys(idx.districts || {});
      const slug = keys.find((k) => norm(k) === n) || keys.find((k) => n.length >= 5 && (norm(k).startsWith(n.slice(0, 5)) || n.startsWith(norm(k).slice(0, 5))));
      return slug ? { slug, ...idx.districts[slug] } : null;
    }

    // ---- IndexedDB ----
    db() {
      if (this._db) return this._db;
      this._db = new Promise((ok, fail) => {
        const r = indexedDB.open(DB, 1);
        r.onupgradeneeded = () => r.result.createObjectStore(STORE);
        r.onsuccess = () => ok(r.result);
        r.onerror = () => fail(r.error);
      });
      return this._db;
    }
    async idb(mode, fn) {
      const db = await this.db();
      return new Promise((ok, fail) => {
        const tx = db.transaction(STORE, mode);
        const req = fn(tx.objectStore(STORE));
        tx.oncomplete = () => ok(req && req.result);
        tx.onerror = () => fail(tx.error);
      });
    }
    getFile(key) { return this.idb('readonly', (s) => s.get(key)).catch(() => null); }
    putFile(key, blob) { return this.idb('readwrite', (s) => s.put(blob, key)); }
    delFile(key) { return this.idb('readwrite', (s) => s.delete(key)); }

    async saved(slug) { const b = await this.getFile('map:' + slug + '.pmtiles'); return b ? { bytes: b.size } : null; }

    // ---- libraries (self-hosted) ----
    script(src) { return new Promise((ok, fail) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => fail(new Error('Could not load ' + src)); document.head.appendChild(s); }); }
    libs() {
      if (this._libs) return this._libs;
      this._libs = (async () => {
        if (!document.getElementById('maplibreCss')) { const l = document.createElement('link'); l.id = 'maplibreCss'; l.rel = 'stylesheet'; l.href = '/maps/lib/maplibre-gl.css?v=4.7.1'; document.head.appendChild(l); }
        if (!window.maplibregl) await this.script('/maps/lib/maplibre-gl.js?v=4.7.1');
        if (!window.pmtiles) await this.script('/maps/lib/pmtiles.js?v=3.2.0');
        if (!(window.L && window.L.maplibreGL)) await this.script('/maps/lib/leaflet-maplibre-gl.js?v=0.0.22');
        if (!this._proto) {
          this._proto = new window.pmtiles.Protocol();
          window.maplibregl.addProtocol('pmtiles', this._proto.tile);
          // glyphs (label fonts): from this browser's saved copy when there is one, else from the site
          window.maplibregl.addProtocol('ks', async (params) => {
            const path = decodeURIComponent(params.url.replace('ks://', ''));
            const saved = await this.getFile('asset:' + path);
            if (saved) return { data: await saved.arrayBuffer() };
            const r = await fetch('/maps/' + path.split('/').map(encodeURIComponent).join('/'));
            if (!r.ok) throw new Error('missing ' + path);
            return { data: await r.arrayBuffer() };
          });
        }
      })().catch((e) => { this._libs = null; throw e; });
      return this._libs;
    }

    async baseStyle() {
      if (this._style) return this._style;
      const st = await (await fetch('/maps/style-light-en.json')).json();
      delete st.sprite;                                              // icons are not bundled: keep the text labels only
      st.layers = st.layers.filter((l) => !(l.layout && l.layout['icon-image']));
      st.glyphs = 'ks://fonts/{fontstack}/{range}.pbf';
      this._style = st;
      return st;
    }

    /** Leaflet layer for a district (or the whole state when the district is unknown). */
    async layer(district) {
      await this.libs();
      const info = await this.info(district);
      const file = info ? info.slug + '.pmtiles' : 'tn.pmtiles';
      let blob = await this.getFile('map:' + file);
      if (!blob) {   // not saved: the host ignores partial downloads, so read the whole file (max ~24 MB) for this visit
        const r = await fetch('/maps/' + file);
        if (!r.ok) throw new Error('Map file not available (' + r.status + ')');
        blob = await r.blob();
      }
      const src = new window.pmtiles.FileSource(new File([blob], file));
      const p = new window.pmtiles.PMTiles(src);
      const key = src.getKey();
      if (!this._regs.has(key)) { this._proto.add(p); this._regs.add(key); }
      const st = JSON.parse(JSON.stringify(await this.baseStyle()));
      st.sources.protomaps = { type: 'vector', url: 'pmtiles://' + key, attribution: '&copy; OpenStreetMap contributors, Protomaps' };
      return window.L.maplibreGL({ style: st, attribution: '&copy; OpenStreetMap contributors, Protomaps (offline map)' });
    }

    /** Copies the district map (+ state overview + label fonts) into this browser. onProgress(0..1). */
    async save(district, onProgress) {
      const info = await this.info(district);
      if (!info) throw new Error('No offline map file for ' + district);
      const jobs = [
        { name: info.slug + '.pmtiles', key: 'map:' + info.slug + '.pmtiles', w: 0.85 },
        { name: 'tn.pmtiles', key: 'map:tn.pmtiles', w: 0.15 },
      ];
      let done = 0;
      for (const j of jobs) {
        const r = await fetch('/maps/' + j.name);
        if (!r.ok) throw new Error('Download failed (' + r.status + ')');
        const total = parseInt(r.headers.get('content-length') || '0', 10) || (j.name === 'tn.pmtiles' ? 10e6 : info.bytes);
        const chunks = []; let got = 0;
        const rd = r.body.getReader();
        for (;;) {
          const { done: end, value } = await rd.read();
          if (end) break;
          chunks.push(value); got += value.length;
          if (onProgress) onProgress(Math.min(1, done + j.w * (got / total)));
        }
        await this.putFile(j.key, new Blob(chunks));
        done += j.w;
      }
      for (const f of ['Noto Sans Regular', 'Noto Sans Medium', 'Noto Sans Italic']) {
        for (const range of ['0-255', '256-511']) {
          const path = 'fonts/' + f + '/' + range + '.pbf';
          try { const r = await fetch('/maps/' + path.split('/').map(encodeURIComponent).join('/')); if (r.ok) await this.putFile('asset:' + path, await r.blob()); } catch (e) { /* labels fall back to online fonts */ }
        }
      }
      if (onProgress) onProgress(1);
      return { bytes: (await this.getFile('map:' + info.slug + '.pmtiles')).size };
    }

    async remove(district) {
      const info = await this.info(district);
      if (info) await this.delFile('map:' + info.slug + '.pmtiles');
    }
  }

  window.offlineMap = new OfflineMap();
})();
