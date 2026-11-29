/**
 * Map picker: the engineer clicks (or drags the pin to) their exact spot on a map.
 * Works the same on a PC, a laptop and a phone, so the base location never depends on a PC's guessed GPS.
 * Leaflet is loaded from cdnjs only when the picker is first opened. Map tiles: OpenStreetMap and Esri satellite.
 *   window.mapPicker.pick({ lat, lng, title }) -> Promise<{ lat, lng } | null>
 */
(function () {
  const LEAFLET = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/';
  const TN = { lat: 11.0, lng: 78.6, zoom: 7 };
  const inTn = (lat, lng) => lat > 7.9 && lat < 13.7 && lng > 76.1 && lng < 80.5;
  const metres = (a, b, c, d) => { const R = 6371000, r = Math.PI / 180, x = Math.sin((c - a) * r / 2), y = Math.sin((d - b) * r / 2); return 2 * R * Math.asin(Math.sqrt(x * x + Math.cos(a * r) * Math.cos(c * r) * y * y)); };
  // Laptop location correction ("calibration"), kept only in this browser: when the computer's Wi-Fi guess is
  // near a guess it made before, the user's own corrected spot for that place is used instead.
  const CAL_KEY = 'KSSMART_LOC_CALIBRATION_V1';
  const calLoad = () => { try { return JSON.parse(localStorage.getItem(CAL_KEY) || '[]'); } catch (e) { return []; } };
  const calFind = (lat, lng, acc) => calLoad().filter(c => metres(lat, lng, c.gLat, c.gLng) <= Math.max(1000, acc)).sort((x, y) => metres(lat, lng, x.gLat, x.gLng) - metres(lat, lng, y.gLat, y.gLng))[0] || null;
  const calSave = (guess, spot) => {
    if (metres(guess.lat, guess.lng, spot.lat, spot.lng) > 30000) return;   // not a correction of this guess
    const list = calLoad().filter(c => metres(guess.lat, guess.lng, c.gLat, c.gLng) > Math.max(1000, guess.acc));
    list.unshift({ gLat: guess.lat, gLng: guess.lng, tLat: spot.lat, tLng: spot.lng, at: Date.now() });
    try { localStorage.setItem(CAL_KEY, JSON.stringify(list.slice(0, 20))); } catch (e) {}
  };

  class MapPicker {
    /** Google Maps key from the server (set by the admin); empty = free OpenStreetMap/Esri maps. */
    async googleKey() {
      if (this._gkey !== undefined) return this._gkey;
      try { const d = await (await fetch('/api/public-settings', { cache: 'no-store' })).json(); this._gkey = (d && d.googleMapsKey) || ''; } catch (e) { this._gkey = ''; }
      return this._gkey;
    }

    script(src) {
      return new Promise((ok, fail) => { const s = document.createElement('script'); s.src = src; s.onload = () => ok(); s.onerror = () => fail(new Error('load failed')); document.head.appendChild(s); });
    }

    /** Loads Google Maps (when a key is set) and the Leaflet plugin that shows it. Resolves true when Google is ready. */
    async loadGoogle() {
      const key = await this.googleKey();
      if (!/^AIza[0-9A-Za-z_-]{35}$/.test(key)) { if (key) console.warn('[mapPicker] GOOGLE_MAPS_KEY is not a Google Maps key (should start with AIza, 39 characters): using the free maps.'); return false; }
      if (this._google !== undefined) return this._google;
      try {
        if (!(window.google && window.google.maps)) await this.script('https://maps.googleapis.com/maps/api/js?key=' + encodeURIComponent(key) + '&loading=async&callback=Function.prototype');
        for (let i = 0; i < 50 && !(window.google && window.google.maps && window.google.maps.Map); i++) await new Promise(r => setTimeout(r, 100));
        await this.script('https://unpkg.com/leaflet.gridlayer.googlemutant@0.14.1/dist/Leaflet.GoogleMutant.js');
        this._google = !!(window.L && window.L.gridLayer && window.L.gridLayer.googleMutant);
      } catch (e) { this._google = false; }
      return this._google;
    }

    load() {
      if (window.L) return Promise.resolve();
      if (this._loading) return this._loading;
      this._loading = new Promise((ok, fail) => {
        const css = document.createElement('link');
        css.rel = 'stylesheet'; css.href = LEAFLET + 'leaflet.min.css';
        document.head.appendChild(css);
        const js = document.createElement('script');
        js.src = LEAFLET + 'leaflet.min.js';
        js.onload = () => ok();
        js.onerror = () => { this._loading = null; fail(new Error('The map could not be loaded. Check your internet connection.')); };
        document.head.appendChild(js);
      });
      return this._loading;
    }

    pick(opts = {}) {
      return new Promise((resolve) => {
        const old = document.getElementById('mapPickerOverlay');
        if (old) old.remove();
        const ov = document.createElement('div');
        ov.id = 'mapPickerOverlay';
        ov.style.cssText = 'position:fixed;inset:0;z-index:120000;background:rgba(15,23,42,.7);display:flex;align-items:center;justify-content:center;padding:10px';
        ov.innerHTML =
          '<div style="background:var(--bg-card,#fff);color:var(--text-main,#0f172a);border-radius:14px;width:min(760px,100%);height:min(640px,100%);display:flex;flex-direction:column;overflow:hidden;box-shadow:0 20px 50px rgba(0,0,0,.35)">' +
            '<div style="padding:.7rem .9rem;border-bottom:1px solid var(--border-color,#e2e8f0)">' +
              '<div style="font-weight:800;font-size:1rem">' + (opts.title || 'Pick your base location') + '</div>' +
              '<div style="font-size:.8rem;color:var(--text-muted,#64748b)">Move the map so the red cross is on your exact spot and press "Use the centre", or click the spot. Zoom in fully and use Satellite to see buildings.</div>' +
              '<div id="mapPickerHint" style="font-size:.78rem;color:#92400e;margin-top:.3rem"></div>' +
              '<div id="mapPickerOffline" style="font-size:.78rem;margin-top:.3rem"></div>' +
            '</div>' +
            '<div style="flex:1;min-height:0;position:relative"><div id="mapPickerMap" style="position:absolute;inset:0"><div id="mapPickerLoading" style="padding:1rem;font-weight:700">Loading the map...</div></div>' +
              '<div style="position:absolute;left:50%;top:50%;width:34px;height:34px;margin:-17px 0 0 -17px;z-index:500;pointer-events:none"><div style="position:absolute;left:16px;top:0;width:2px;height:34px;background:#dc2626"></div><div style="position:absolute;top:16px;left:0;height:2px;width:34px;background:#dc2626"></div><div style="position:absolute;left:11px;top:11px;width:12px;height:12px;border:2px solid #dc2626;border-radius:50%"></div></div>' +
              '<button type="button" id="mapPickerCentre" class="btn btn-sm btn-primary" style="position:absolute;left:50%;bottom:14px;transform:translateX(-50%);z-index:600;box-shadow:0 4px 12px rgba(0,0,0,.3)"><i class="fas fa-crosshairs"></i> Use the centre (red cross)</button></div>' +
            '<div style="padding:.6rem .9rem;border-top:1px solid var(--border-color,#e2e8f0);display:flex;flex-wrap:wrap;gap:.45rem;align-items:center">' +
              '<span id="mapPickerCoords" style="flex:1 1 200px;font-size:.82rem;font-family:monospace">No spot chosen yet</span>' +
              '<button type="button" class="btn btn-sm btn-outline" id="mapPickerNear"><i class="fas fa-location-crosshairs"></i> My location</button>' +
              '<button type="button" class="btn btn-sm btn-outline" id="mapPickerCancel">Cancel</button>' +
              '<button type="button" class="btn btn-sm btn-primary" id="mapPickerSave" disabled>' + (opts.saveLabel || 'Save this spot') + '</button>' +
            '</div>' +
          '</div>';
        document.body.appendChild(ov);
        const $ = (id) => document.getElementById(id);
        let chosen = null, map = null, marker = null;
        const done = (v) => { if (map) map.remove(); ov.remove(); resolve(v); };
        $('mapPickerCancel').onclick = () => done(null);
        $('mapPickerSave').onclick = () => done(chosen);

        let fromGps = false;
        const setSpot = (lat, lng, gps) => {
          fromGps = !!gps;
          if (!inTn(lat, lng)) { $('mapPickerCoords').textContent = 'That spot is outside Tamil Nadu.'; return; }
          chosen = { lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6 };
          if (marker) marker.setLatLng([lat, lng]);
          else { marker = window.L.marker([lat, lng], { draggable: true }).addTo(map); marker.on('dragend', () => { const p = marker.getLatLng(); setSpot(p.lat, p.lng); }); }
          $('mapPickerCoords').textContent = chosen.lat.toFixed(6) + ', ' + chosen.lng.toFixed(6);
          $('mapPickerSave').disabled = false;
        };

        // Current location, like Google Maps: a blue dot with a circle showing how sure the device is.
        // A phone (real GPS) also sends a precise fix to the user's own account; a laptop (Wi-Fi guess only)
        // uses that phone fix when it is more precise, and keeps checking while the map is open.
        let rawGuess = null, usedCal = false, usedPhone = false;
        let dot = null, ring = null, watch = null, acc = null, best = null, phoneAt = 0, phoneTimer = null, lastSent = 0;
        const signedIn = () => (window.authStore && window.authStore.getToken() ? window.authStore : null);
        const stopWatch = () => { if (watch !== null && navigator.geolocation) navigator.geolocation.clearWatch(watch); watch = null; };
        const stopPhone = () => { if (phoneTimer) clearInterval(phoneTimer); phoneTimer = null; };
        const show = (lat, lng, accuracy, note) => {
          const L = window.L;
          const fresh = !dot;
          if (!dot) { dot = L.circleMarker([lat, lng], { radius: 8, color: '#fff', weight: 3, fillColor: '#1a73e8', fillOpacity: 1 }).addTo(map); ring = L.circle([lat, lng], { radius: accuracy, color: '#1a73e8', weight: 1, fillOpacity: 0.12 }).addTo(map); }
          else { dot.setLatLng([lat, lng]); ring.setLatLng([lat, lng]); ring.setRadius(accuracy); }
          if (fresh || note.phone) map.fitBounds(ring.getBounds(), { maxZoom: 17 });
          best = accuracy; acc = Math.round(accuracy);
          setSpot(lat, lng, true);
          $('mapPickerCoords').textContent += note.text;
        };
        const sendToAccount = (lat, lng, a) => {
          const s = signedIn();
          if (!s || a > 100 || Date.now() - lastSent < 30000) return;
          lastSent = Date.now();
          s.authFetch('/api/my-location', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lat, lng, acc: a }) }).catch(() => {});
        };
        const checkPhone = async () => {
          const s = signedIn();
          if (!s || !map) return;
          try {
            const d = await (await s.authFetch('/api/my-location', { cache: 'no-store' })).json();
            const l = d && d.loc;
            if (!l || l.at === phoneAt || (best !== null && best <= l.acc)) return;
            phoneAt = l.at; usedPhone = true;
            stopWatch();
            const mins = Math.max(0, Math.round((Date.now() - l.at) / 60000));
            show(l.lat, l.lng, l.acc, { phone: true, text: '  (from your phone\'s GPS, ' + (mins ? mins + ' min ago' : 'just now') + ', about ' + l.acc + ' m)' });
          } catch (e) { /* offline */ }
        };
        const askPhone = (why) => {
          const hint = $('mapPickerHint');
          if (hint) hint.innerHTML = why + ' <strong>For your exact position:</strong> open this app on your phone (signed in as you) and press <em>Use my current location</em> there: this map then moves to your phone\'s GPS by itself.';
          checkPhone();
          if (!phoneTimer && signedIn()) phoneTimer = setInterval(checkPhone, 5000);
        };
        const locate = () => {
          if (!map) return;
          if (!navigator.geolocation || !window.isSecureContext) { $('mapPickerCoords').textContent = 'This browser cannot give your location here.'; askPhone(''); return; }
          stopWatch();
          best = null; phoneAt = 0;
          $('mapPickerCoords').textContent = 'Finding your current location...';
          const isPhone = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
          const hint = (html) => { const h = $('mapPickerHint'); if (h) h.innerHTML = html; };
          const started = Date.now();
          watch = navigator.geolocation.watchPosition(
            (pos) => {
              const { latitude: lat, longitude: lng, accuracy } = pos.coords;
              if (best !== null && accuracy >= best) return;
              const a = Math.round(accuracy);
              if (a > 100 && !isPhone) {
                rawGuess = { lat, lng, acc: a };
                const cal = calFind(lat, lng, a);
                if (cal) {   // this computer was corrected here before: use the user's own spot
                  stopWatch(); usedCal = true;
                  show(cal.tLat, cal.tLng, 15, { text: '  (your corrected location for this place, remembered on this computer)' });
                  hint('Not right? Move the pin (or the red cross) to your real spot and save: the correction is updated.');
                  return;
                }
              }
              const firstFix = best === null;
              show(lat, lng, accuracy, { text: a <= 100 ? '  (accurate to about ' + a + ' m)' : isPhone ? '  (rough: about ' + a + ' m, waiting for GPS...)' : '  (approximate: about ' + a + ' m)' });
              if (!firstFix && dot) map.panTo([lat, lng]);   // follow the fix as the GPS improves
              if (a <= 100) { sendToAccount(lat, lng, a); stopPhone(); hint(''); }
              else if (isPhone) hint('Waiting for the GPS to lock (up to a minute). Stand near a window or outside. If it stays rough, see the message that follows.');
              else askPhone('This computer only knows your position to about ' + a + ' m (no GPS: it guesses from Wi-Fi). <strong>If the dot is wrong:</strong> move the pin (or the red cross) to where you really are and save. This computer then remembers the correction for this place.');
              if (accuracy <= 20) stopWatch();
            },
            (err) => {
              if (err.code === 3 && Date.now() - started < 90000) return;   // timeout of one try: keep waiting for the GPS
              stopWatch();
              $('mapPickerCoords').textContent = err.code === 1 ? 'Location is blocked for this site.' : 'Your location is not available right now.';
              if (isPhone) hint(err.code === 1 ? 'Allow location: tap the icon left of the address bar &gt; Permissions &gt; Location &gt; Allow. Also check phone Settings &gt; Location is ON.' : 'Turn on Location in the phone quick settings, then press My location again.');
              else askPhone('');
            },
            { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 }
          );
          setTimeout(() => {
            stopWatch();
            if (isPhone && (best === null || best > 100)) hint('<strong>Your phone is giving only an approximate location.</strong> Fix it once: phone <em>Settings &gt; Apps &gt; Chrome &gt; Permissions &gt; Location</em> &gt; turn ON <em>Use precise location</em>. Also <em>Settings &gt; Location &gt; Location services &gt; Google Location Accuracy</em> ON. Then press <em>My location</em> again.');
          }, 90000);
        };
        $('mapPickerNear').onclick = locate;
        $('mapPickerCentre').onclick = () => { if (!map) return; const c = map.getCenter(); setSpot(c.lat, c.lng); };
        const doneOrig = done;
        const finish = (v) => {
          stopWatch(); stopPhone();
          if (v && rawGuess && (!fromGps || usedCal || usedPhone)) calSave(rawGuess, v);   // learn: this Wi-Fi guess means this spot
          doneOrig(v && fromGps ? { ...v, acc, gps: true } : v);
        };
        $('mapPickerCancel').onclick = () => finish(null);
        $('mapPickerSave').onclick = () => finish(chosen);

        this.load().then(() => this.loadGoogle()).then((google) => {
          if (!document.getElementById('mapPickerMap')) return;   // cancelled while loading
          $('mapPickerLoading').remove();
          const L = window.L;
          let street = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 21, maxNativeZoom: 19, attribution: '&copy; OpenStreetMap contributors' });
          let sat = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 21, maxNativeZoom: 18, attribution: 'Imagery &copy; Esri' });
          const start = opts.lat && opts.lng && inTn(opts.lat, opts.lng);
          const freeStreet = street, freeSat = sat;
          if (google) {   // real Google Maps (street + satellite with labels)
            street = L.gridLayer.googleMutant({ type: 'roadmap', maxZoom: 21 });
            sat = L.gridLayer.googleMutant({ type: 'hybrid', maxZoom: 21 });
            // Google calls this when it refuses the key: go back to the free maps, now and for this visit
            window.gm_authFailure = () => {
              this._google = false; this._gkey = '';
              if (!map || !map._container || !document.body.contains(map._container)) return;
              map.eachLayer(l => { if (l === street || l === sat) map.removeLayer(l); });
              if (layersCtl) map.removeControl(layersCtl);
              freeSat.addTo(map);
              layersCtl = L.control.layers({ 'Map': freeStreet, 'Satellite': freeSat }, null, { collapsed: false }).addTo(map);
              console.warn('[mapPicker] Google Maps key refused: using the free maps.');
            };
          }
          let layersCtl = null;
          map = L.map('mapPickerMap', { layers: [sat], maxZoom: 21 }).setView(start ? [opts.lat, opts.lng] : [TN.lat, TN.lng], start ? 16 : TN.zoom);
          layersCtl = L.control.layers({ 'Map': street, 'Satellite': sat }, null, { collapsed: false }).addTo(map);

          // ---- offline map: free OpenStreetMap street map of the district, saved in this browser ----
          const offDistrict = opts.district || (window.authStore && window.authStore.currentUser && window.authStore.currentUser.district) || '';
          let offLayer = null, offInfo = null, tileErrors = 0;
          const row = () => $('mapPickerOffline');
          const showOffline = async (why) => {
            try {
              if (!offLayer) { offLayer = await window.offlineMap.layer(offDistrict); layersCtl.addBaseLayer(offLayer, 'Offline map'); }
              if (!map || !map.getContainer() || !document.body.contains(map.getContainer())) return;
              map.eachLayer((l) => { if (l === street || l === sat || l === freeStreet || l === freeSat) map.removeLayer(l); });
              if (!map.hasLayer(offLayer)) offLayer.addTo(map);
              if (why && row()) row().insertAdjacentHTML('afterbegin', '<div style="color:#047857;font-weight:700">' + why + '</div>');
            } catch (e) { if (row()) row().insertAdjacentHTML('afterbegin', '<div style="color:#b91c1c">Offline map could not start: ' + e.message + '</div>'); }
          };
          const drawRow = async () => {
            const r = row(); if (!r || !window.offlineMap) return;
            offInfo = await window.offlineMap.info(offDistrict);
            if (!offInfo) { r.innerHTML = ''; return; }
            const have = await window.offlineMap.saved(offInfo.slug);
            const mb = (offInfo.bytes / 1048576).toFixed(0);
            r.innerHTML = have
              ? 'Offline map of <strong>' + offInfo.district + '</strong> is saved on this device. <button type="button" class="btn btn-xs btn-outline" id="mapOffUse">Use it</button> <button type="button" class="btn btn-xs btn-outline" id="mapOffDel">Remove</button>'
              : '<button type="button" class="btn btn-xs btn-outline" id="mapOffSave"><i class="fas fa-download"></i> Save ' + offInfo.district + ' map for offline use (' + mb + ' MB)</button> <span style="color:var(--text-muted,#64748b)">works with no internet. Street map only: no satellite.</span>';
            const on = (id, fn) => { const b = $(id); if (b) b.onclick = fn; };
            on('mapOffUse', () => showOffline('Showing the offline map.'));
            on('mapOffDel', async () => { await window.offlineMap.remove(offDistrict); drawRow(); });
            on('mapOffSave', async () => {
              const b = $('mapOffSave'); if (b) b.disabled = true;
              try {
                await window.offlineMap.save(offDistrict, (p) => { if (b) b.textContent = 'Saving... ' + Math.round(p * 100) + '%'; });
                await drawRow();
                showOffline('Saved. Showing the offline map.');
              } catch (e) { r.innerHTML = '<span style="color:#b91c1c">Could not save: ' + e.message + '</span>'; }
            });
            // a saved map: load the map engine + style now, while online, so a later signal drop can switch over instantly
            if (have) window.offlineMap.libs().then(() => window.offlineMap.baseStyle()).then(() => window.offlineMap.layer(offDistrict)).catch(() => {});
            if (have && !navigator.onLine) showOffline('No internet: showing your saved offline map.');
          };
          drawRow();
          // no internet, or the picture tiles keep failing: switch to the saved map by itself
          const failOver = async () => { if (!offInfo) return; if (await window.offlineMap.saved(offInfo.slug)) showOffline('Connection problem: showing your saved offline map.'); };
          sat.on('tileerror', () => { if (++tileErrors === 4) failOver(); });
          street.on('tileerror', () => { if (++tileErrors === 4) failOver(); });
          window.addEventListener('offline', failOver, { once: true });
          (opts.schools || []).forEach(s => L.circleMarker([s.lat, s.lng], { radius: 4, color: '#2563eb', weight: 1, fillOpacity: .7 }).bindTooltip(s.name).addTo(map));
          if (start) setSpot(opts.lat, opts.lng);
          else if ((opts.schools || []).length) map.fitBounds(L.latLngBounds(opts.schools.map(s => [s.lat, s.lng])), { padding: [20, 20], maxZoom: 15 });
          map.on('click', (e) => setSpot(e.latlng.lat, e.latlng.lng));
          setTimeout(() => map.invalidateSize(), 50);
          if (opts.locate) locate();
        }).catch((e) => { const l = $('mapPickerLoading'); if (l) l.textContent = e.message; });
      });
    }
  }

  window.mapPicker = new MapPicker();
})();
