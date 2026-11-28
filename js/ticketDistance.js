/**
 * Prefills "One-Way Distance from Base" in the Log Call drawer.
 * Start point: the engineer's saved base location (or, if they asked for it, their current phone GPS).
 * Destination: the school's GPS from the school list. Kilometres = straight line x the road factor (an estimate),
 * or the exact driving distance when the engineer presses the button (one request to a free routing service).
 */
(function () {
  const norm = (t) => String(t || '').toLowerCase().replace(/[^a-z]/g, '').replace(/^the/, '');
  const parse = (v) => {
    const m = String(v || '').match(/^\s*(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{2,3}(?:\.\d+)?)\s*$/);
    return m ? { lat: parseFloat(m[1]), lng: parseFloat(m[2]) } : null;
  };
  const GPS_FRESH_MS = 30 * 60 * 1000;     // a current-GPS reading is used for 30 minutes
  const NEED_ACC_M = 100;                  // and only if it is at least this precise

  class TicketDistance {
    constructor() { this.gps = null; this.call = null; }

    clear() { this.gps = null; this.call = null; }

    factor() { return window.appSettings ? window.appSettings.roadFactor() : 1.35; }

    /** The engineer's saved base. The Reporting Head has none: the engineer of the ticket's district is used. */
    savedBase(call) {
      const A = window.authStore;
      if (!A || !A.currentUser) return null;
      if (A.isReportingHead()) {
        const d = norm(call && call.district);
        const e = (A.users || []).find(u => u.role === 'FIELD_ENGINEER' && parse(u.homeGps) && d && (norm(u.district) === d || norm(u.district).includes(d) || d.includes(norm(u.district))));
        return e ? { ...parse(e.homeGps), label: e.name + "'s base" } : null;
      }
      const p = parse(A.currentUser.homeGps);
      return p ? { ...p, label: 'your base' } : null;
    }

    /** Where the distance is measured from: fresh phone GPS if the engineer used it, else the saved base. */
    start(call) {
      if (this.gps && Date.now() - this.gps.at < GPS_FRESH_MS) return { lat: this.gps.lat, lng: this.gps.lng, label: 'your current GPS location', gps: true };
      return this.savedBase(call);
    }

    school(call) { return window.schoolDb && call ? window.schoolDb.coords(call.udise) : null; }

    straightKm(a, b) { return window.schoolDb.haversine(a.lat, a.lng, b.lat, b.lng); }

    /** Estimated one-way road km (1 decimal) or null when the start point or the school location is unknown. */
    estimate(call) {
      const from = this.start(call), to = this.school(call);
      if (!from || !to) return null;
      return { km: Math.round(this.straightKm(from, to) * this.factor() * 10) / 10, label: from.label, gps: !!from.gps };
    }

    // ---------- the drawer ----------
    put(km) {
      const el = document.getElementById('editDistanceKm');
      if (!el) return;
      el.value = km;
      el.dispatchEvent(new Event('input', { bubbles: true }));   // the conveyance cost follows by itself
    }

    say(html) {
      const h = document.getElementById('editDistanceHint');
      if (h) h.innerHTML = html;
    }

    btn(label, fn) { return '<button type="button" class="btn btn-sm btn-outline" style="margin:.25rem .35rem 0 0;font-size:.75rem" onclick="window.ticketDistance.' + fn + '">' + label + '</button>'; }

    /** Called when the Log Call drawer opens. `entered` is the distance already saved on the ticket (or null). */
    fill(call, entered) {
      this.call = call;
      const el = document.getElementById('editDistanceKm');
      if (!el) return;
      const est = this.estimate(call);
      const buttons = this.btn('<i class="fas fa-road"></i> Exact road distance', 'exact()') + this.btn('<i class="fas fa-location-crosshairs"></i> From my current GPS', 'useGps()');
      if (!this.school(call)) { this.say('<div class="form-hint" style="font-size:.78rem;color:#b45309">This school has no GPS location, so the distance cannot be worked out. Enter it by hand.</div>'); return; }
      if (!est) {
        const own = window.authStore && !window.authStore.isReportingHead();
        this.say('<div class="form-hint" style="font-size:.78rem;color:#b45309">To fill this in automatically, ' + (own ? 'pick your base location on the map (once), or use your phone\'s GPS.' : 'the engineer of this district needs a base location (App Settings > Engineer accounts).') + '</div>' + (own ? this.btn('<i class="fas fa-map-location-dot"></i> Pick my base on the map', 'pickBase()') : '') + this.btn('<i class="fas fa-location-crosshairs"></i> From my current GPS', 'useGps()'));
        return;
      }
      const src = est.gps ? 'your current GPS location' : est.label;
      if (entered === null || entered === undefined || entered === '') {
        this.put(est.km);
        this.say('<div class="form-hint" style="font-size:.78rem;color:#1e40af">Filled in from ' + src + ' to the school: about <strong>' + est.km + ' km</strong> (estimate: straight line x ' + this.factor() + '). You can change it.</div>' + buttons);
        this.exact(true);   // then replace it with the exact driving distance as soon as it arrives
      } else if (Math.abs(est.km - entered) > Math.max(1, entered * 0.2)) {
        this.say('<div class="form-hint" style="font-size:.78rem;color:#1e40af">Entered: ' + entered + ' km. Estimate from ' + src + ': about <strong>' + est.km + ' km</strong>.</div>' + this.btn('Use ' + est.km + ' km', 'use(' + est.km + ')') + buttons);
      } else {
        this.say('<div class="form-hint" style="font-size:.78rem;color:#047857">Matches the estimate from ' + src + ' (about ' + est.km + ' km).</div>' + buttons);
      }
    }

    /** Engineer picks their base on a map; it is saved on the profile and the distance is filled in from it. */
    async pickBase() {
      if (!window.mapPicker) return;
      const call = this.call;
      const s = this.school(call);
      const p = await window.mapPicker.pick({ title: 'Pick your base location', schools: s ? [{ lat: s.lat, lng: s.lng, name: (call && call.schoolName) || 'This school' }] : [] });
      if (!p) return;
      try { await window.authStore.updateProfile({ homeGps: p.lat + ',' + p.lng }); }
      catch (e) { this.say('<div class="form-hint" style="font-size:.78rem;color:#b91c1c">' + e.message + '</div>'); return; }
      const el = document.getElementById('editDistanceKm');
      this.fill(call, el && el.value !== '' ? parseFloat(el.value) : null);
    }

    use(km) { this.put(km); this.say('<div class="form-hint" style="font-size:.78rem;color:#047857">Distance set to ' + km + ' km.</div>'); }

    /** Exact driving distance: one request to the free OSRM routing service (opt-in because it sends two map points). */
    async exact(auto) {
      const call = this.call;
      const keep = document.getElementById('editDistanceHint') ? document.getElementById('editDistanceHint').innerHTML : '';
      const from = this.start(call), to = this.school(call);
      if (!from || !to) { this.say('<div class="form-hint" style="font-size:.78rem;color:#b45309">Save your base location (or use your phone\'s GPS) first.</div>'); return; }
      this.say('<div class="form-hint" style="font-size:.78rem">Getting the exact road distance...</div>');
      try {
        const url = 'https://router.project-osrm.org/route/v1/driving/' + from.lng.toFixed(6) + ',' + from.lat.toFixed(6) + ';' + to.lng.toFixed(6) + ',' + to.lat.toFixed(6) + '?overview=false';
        const data = await (await fetch(url)).json();
        if (data.code !== 'Ok' || !data.routes[0]) throw new Error(data.code || 'no route');
        const km = Math.round(data.routes[0].distance / 100) / 10;
        if (this.call !== call) return;   // the drawer moved on to another ticket
        this.put(km);
        this.say('<div class="form-hint" style="font-size:.78rem;color:#047857">Exact road distance from ' + from.label + ': <strong>' + km + ' km</strong> (driving). It can differ from Google Maps by a few percent.</div>');
      } catch (e) {
        if (this.call !== call) return;
        this.say(auto && keep ? keep + '<div class="form-hint" style="font-size:.78rem;color:#b45309">Exact road distance not available now: this is the estimate.</div>' : '<div class="form-hint" style="font-size:.78rem;color:#b45309">Could not reach the road-distance service. The estimate stays.</div>');
      }
    }

    /** Measure from where the engineer is right now. Only a precise fix is used: a PC only guesses its position. */
    useGps() {
      const call = this.call;
      if (!window.isSecureContext || !navigator.geolocation) { this.say('<div class="form-hint" style="font-size:.78rem;color:#b45309">GPS is not available here. Use your phone, on the secure (https) address.</div>'); return; }
      this.say('<div class="form-hint" style="font-size:.78rem">Finding your exact location... allow it if the browser asks.</div>');
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const acc = Math.round(pos.coords.accuracy || 99999);
          if (acc > NEED_ACC_M) {
            this.pending = { lat: pos.coords.latitude, lng: pos.coords.longitude, acc };
            this.say('<div class="form-hint" style="font-size:.78rem;color:#b45309">Not exact: this device only knows your position to about ' + acc + ' m (a PC guesses from Wi-Fi). The distance was not changed. On a phone it is exact.</div>' + this.btn('Use it anyway (about ' + acc + ' m off)', 'useAnyway()'));
            return;
          }
          this.take(pos.coords.latitude, pos.coords.longitude, acc);
        },
        (err) => {
          this.say('<div class="form-hint" style="font-size:.78rem;color:#b45309">' + (err.code === 1 ? 'Location is blocked. Allow it for this site in the browser, then try again.' : 'Your location is not available right now.') + '</div>');
        },
        { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 }
      );
    }

    useAnyway() { const p = this.pending; if (p) this.take(p.lat, p.lng, p.acc); }

    take(lat, lng, acc) {
      const call = this.call;
      {
          this.gps = { lat, lng, at: Date.now() };
          const est = this.estimate(call);
          if (est) { this.put(est.km); this.say('<div class="form-hint" style="font-size:.78rem;color:#047857">From your current GPS location (accurate to about ' + acc + ' m) to the school: about <strong>' + est.km + ' km</strong> (estimate).</div>' + this.btn('<i class="fas fa-road"></i> Exact road distance', 'exact()')); }
          else this.say('<div class="form-hint" style="font-size:.78rem;color:#b45309">This school has no GPS location, so the distance cannot be worked out.</div>');
      }
    }
  }

  window.ticketDistance = new TicketDistance();
})();
