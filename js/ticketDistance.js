/**
 * Prefills "One-Way Distance from Base" in the Log Call drawer.
 * Start point: the engineer's saved base location (or, if they asked for it, their current phone GPS).
 * Destination: the school's GPS from the school list. Kilometres = straight line x the road factor (an estimate),
 * or the exact driving distance when the engineer presses the button (one request to a free routing service).
 */
(function () {
  const norm = (t) => (typeof window !== 'undefined' && typeof window.districtKey === 'function')
    ? window.districtKey(t)
    : String(t || '').toLowerCase().replace(/[^a-z]/g, '').replace(/^the/, '');
  const parse = (v) => {
    const m = String(v || '').match(/^\s*(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{2,3}(?:\.\d+)?)\s*$/);
    return m ? { lat: parseFloat(m[1]), lng: parseFloat(m[2]) } : null;
  };
  const GPS_FRESH_MS = 30 * 60 * 1000;     // a current-GPS reading is used for 30 minutes

  class TicketDistance {
    constructor() {
      this.gps = null; this.call = null; this.kmId = 'editDistanceKm'; this.hintId = 'editDistanceHint';
      this.src = {};   // per distance box: how its current number was made
      // a person typing in the box (a real key press, not our own fill-in) makes it "typed by hand"
      if (document.addEventListener) document.addEventListener('input', (e) => {
        const t = e.target;
        if (e.isTrusted && t && (t.id === 'editDistanceKm' || t.id === 'addDistanceKm')) this.src[t.id] = { kind: 'typed', at: new Date().toISOString() };
      }, true);
    }

    /** Plain-words description of a ticket's distance source (for tooltips and the Excel note). */
    describe(src) {
      if (!src) return '';
      const when = src.at ? new Date(src.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
      const from = src.from ? ' from ' + src.from + (src.lat != null ? ' (' + src.lat + ', ' + src.lng + ')' : '') : '';
      if (src.kind === 'exact') return 'Exact road distance' + from + (when ? ', ' + when : '');
      if (src.kind === 'estimate') return 'Estimate (straight line x ' + (src.factor || 'road factor') + ')' + from + (when ? ', ' + when : '');
      return 'Typed by hand' + (when ? ', ' + when : '');
    }

    /** Small tag shown next to the km on a ticket. Old tickets (no record) show nothing. */
    badge(call) {
      const src = call && call.distanceSource;
      if (!src) return '';
      const t = { exact: ['road', '#047857', '#ecfdf5'], estimate: ['est.', '#b45309', '#fffbeb'], typed: ['typed', '#6d28d9', '#f5f3ff'] }[src.kind] || ['?', '#64748b', '#f1f5f9'];
      return ' <span title="' + this.describe(src).replace(/"/g, '&quot;') + '" style="font-size:.62rem;font-weight:800;color:' + t[1] + ';background:' + t[2] + ';border:1px solid ' + t[1] + '33;border-radius:4px;padding:0 .25rem;white-space:nowrap">' + t[0] + '</span>';
    }

    /** What to store on the ticket for the distance now in box `id`: { kind: exact|estimate|typed, from, lat, lng, at }. */
    sourceFor(id, km, previous) {
      if (km === null || km === undefined || km === '' || isNaN(parseFloat(km))) return null;
      const s = this.src[id];
      if (s && s.kind !== 'typed' && Math.abs(s.km - parseFloat(km)) < 0.05) return { ...s };
      if (s && s.kind === 'typed') return { kind: 'typed', at: s.at };
      if (previous && previous.distanceSource && parseFloat(previous.distanceKm) === parseFloat(km)) return previous.distanceSource;   // unchanged
      return { kind: 'typed', at: new Date().toISOString() };
    }

    clear() { this.gps = null; this.call = null; }

    factor() { return window.appSettings ? window.appSettings.roadFactor() : 1.35; }

    /** The engineer's saved base. The Reporting Head has none: the engineer of the ticket's district is used. */
    savedBase(call) {
      const A = window.authStore;
      if (!A || !A.currentUser) return null;
      if (A.isReportingHead()) {
        const d = norm(call && call.district);
        const e = (A.users || []).find(u => u.role === 'FIELD_ENGINEER' && parse(u.homeGps) && d &&
          [u.district].concat(Array.isArray(u.districts) ? u.districts : []).some(x => {
            const nx = norm(x);
            return nx && (nx === d || nx.includes(d) || d.includes(nx));
          }));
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
    put(km, kind) {
      const el = document.getElementById(this.kmId);
      if (!el) return;
      const from = this.start(this.call);
      this.src[this.kmId] = { kind: kind || 'estimate', km: parseFloat(km), from: from ? from.label : '', lat: from ? Math.round(from.lat * 1e5) / 1e5 : null, lng: from ? Math.round(from.lng * 1e5) / 1e5 : null, factor: kind === 'exact' ? undefined : this.factor(), at: new Date().toISOString() };
      el.value = km;
      el.dispatchEvent(new Event('input', { bubbles: true }));   // the conveyance cost follows by itself
    }

    say(html) {
      const h = document.getElementById(this.hintId);
      if (h) h.innerHTML = html;
    }

    btn(label, fn) { return '<button type="button" class="btn btn-sm btn-outline" style="margin:.25rem .35rem 0 0;font-size:.75rem" onclick="window.ticketDistance.' + fn + '">' + label + '</button>'; }

    /** Called when the Log Call drawer opens. `entered` is the distance already saved on the ticket (or null). */
    fill(call, entered) {
      this.call = call;
      this.kmId = 'editDistanceKm'; this.hintId = 'editDistanceHint';
      this.src.editDistanceKm = call && call.distanceSource ? { ...call.distanceSource, km: parseFloat(call.distanceKm) } : null;
      const el = document.getElementById(this.kmId);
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

    /** Add Call form: once the 11-digit UDISE code is typed, the same prefill as the Log Call drawer. */
    fillAdd(udise) {
      const code = String(udise || '').trim();
      const hint = document.getElementById('addDistanceHint');
      if (!/^\d{11}$/.test(code)) { if (hint) hint.innerHTML = ''; return; }
      const sc = window.schoolDb && window.schoolDb.get(code);
      const call = { udise: code, district: sc ? sc.district : '', schoolName: sc ? sc.schoolName : '' };
      const el = document.getElementById('addDistanceKm');
      const typed = el && el.value !== '' ? parseFloat(el.value) : null;
      this.kmId = 'addDistanceKm'; this.hintId = 'addDistanceHint';
      this.call = call;
      if (typed === null) this.src.addDistanceKm = null;
      const est = this.estimate(call);
      if (!this.school(call)) this.say('<div class="form-hint" style="font-size:.78rem;color:#b45309">This school has no GPS location, so the distance cannot be worked out. Enter it by hand.</div>');
      else if (!est) this.say('<div class="form-hint" style="font-size:.78rem;color:#b45309">To fill this in automatically, save your base location in the Distance Finder.</div>');
      else if (typed === null) { this.put(est.km); this.say('<div class="form-hint" style="font-size:.78rem;color:#1e40af">Filled in from ' + est.label + ' to the school: about <strong>' + est.km + ' km</strong>. Getting the exact road distance...</div>'); this.exact(true); }
      else this.say('<div class="form-hint" style="font-size:.78rem;color:#1e40af">Entered: ' + typed + ' km. Estimate from ' + est.label + ': about <strong>' + est.km + ' km</strong>.</div>' + this.btn('Use ' + est.km + ' km', 'use(' + est.km + ')'));
    }

    /** Engineer picks their base on a map; it is saved on the profile and the distance is filled in from it. */
    async pickBase() {
      if (!window.mapPicker) return;
      const call = this.call;
      const s = this.school(call);
      const p = await window.mapPicker.pick({ district: (call && call.district) || '', title: 'Pick your base location', schools: s ? [{ lat: s.lat, lng: s.lng, name: (call && call.schoolName) || 'This school' }] : [] });
      if (!p) return;
      try { await window.authStore.updateProfile({ homeGps: p.lat + ',' + p.lng }); }
      catch (e) { this.say('<div class="form-hint" style="font-size:.78rem;color:#b91c1c">' + e.message + '</div>'); return; }
      const el = document.getElementById('editDistanceKm');
      this.fill(call, el && el.value !== '' ? parseFloat(el.value) : null);
    }

    use(km) { this.put(km); this.say('<div class="form-hint" style="font-size:.78rem;color:#047857">Distance set to ' + km + ' km.</div>'); }

    /** Exact driving distance: one request to the free OSRM routing service (opt-in because it sends two map points). */
    async exact(auto) {
      const call = this.call, kmId = this.kmId, hintId = this.hintId;
      const hintEl = document.getElementById(hintId);
      const keep = hintEl ? hintEl.innerHTML : '';
      const sayHere = (html) => { const h = document.getElementById(hintId); if (h) h.innerHTML = html; };
      const from = this.start(call), to = this.school(call);
      if (!from || !to) { sayHere('<div class="form-hint" style="font-size:.78rem;color:#b45309">Save your base location (or use your phone\'s GPS) first.</div>'); return; }
      sayHere('<div class="form-hint" style="font-size:.78rem">Getting the exact road distance...</div>');
      try {
        const url = 'https://router.project-osrm.org/route/v1/driving/' + from.lng.toFixed(6) + ',' + from.lat.toFixed(6) + ';' + to.lng.toFixed(6) + ',' + to.lat.toFixed(6) + '?overview=false';
        const data = await (await fetch(url)).json();
        if (data.code !== 'Ok' || !data.routes[0]) throw new Error(data.code || 'no route');
        const km = Math.round(data.routes[0].distance / 100) / 10;
        if (this.call !== call || this.kmId !== kmId) return;   // the drawer moved on to another ticket
        this.put(km, 'exact');
        sayHere('<div class="form-hint" style="font-size:.78rem;color:#047857">Exact road distance from ' + from.label + ': <strong>' + km + ' km</strong> (driving). It can differ from Google Maps by a few percent.</div>');
      } catch (e) {
        if (this.call !== call || this.kmId !== kmId) return;
        sayHere(auto && keep ? keep + '<div class="form-hint" style="font-size:.78rem;color:#b45309">Exact road distance not available now: this is the estimate.</div>' : '<div class="form-hint" style="font-size:.78rem;color:#b45309">Could not reach the road-distance service. The estimate stays.</div>');
      }
    }

    /** Current location like Google Maps: a map opens on the blue dot; the engineer confirms (or drags the pin). */
    async useGps() {
      if (!window.mapPicker) return;
      const s = this.school(this.call);
      const p = await window.mapPicker.pick({ district: (this.call && this.call.district) || '', locate: true, title: 'Your current location', saveLabel: 'Use this location',
        schools: s ? [{ lat: s.lat, lng: s.lng, name: (this.call && this.call.schoolName) || 'This school' }] : [] });
      if (p) this.take(p.lat, p.lng, p.acc);
    }

    take(lat, lng, acc) {
      const call = this.call;
      this.gps = { lat, lng, at: Date.now() };
      const est = this.estimate(call);
      if (!est) { this.say('<div class="form-hint" style="font-size:.78rem;color:#b45309">This school has no GPS location, so the distance cannot be worked out.</div>'); return; }
      this.put(est.km);
      this.say('<div class="form-hint" style="font-size:.78rem;color:#1e40af">From your current location' + (acc ? ' (about ' + acc + ' m)' : '') + ': about <strong>' + est.km + ' km</strong>. Getting the exact road distance...</div>');
      this.exact(true);
    }
  }

  window.ticketDistance = new TicketDistance();
})();
