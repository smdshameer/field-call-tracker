/**
 * Team plan: for a district covered by two or more engineers, suggest who takes which open ticket (nearest base, even load),
 * let the team adjust it, then save. Owners are stored on the server (POST /api/owners), not inside the tickets.
 */
class TeamPlan {
  constructor() {
    this.team = [];
    this.loaded = false;
    this.district = '';
    this.draft = {};      // callId -> engineerId | null
    this.km = {};         // callId -> km from the suggested owner's base
    this.limit = 120;
    this.status = '';
    this._timer = null;
    this.view = 'list';   // 'list' | 'map'
    this.balance = false; // false = every ticket to the nearest base; true = also even out the number of tickets
    this._map = null;
    this._view = null;    // remembered map centre and zoom, so a change does not jump the map
  }

  static COLOURS() { return ['#1565d8', '#e8a317', '#b42318', '#0e7c66', '#7a3db8', '#c2410c', '#0891b2', '#be185d']; }
  colour(engineerId) {
    const cur = this.current();
    const i = cur ? cur.engineers.findIndex((e) => e.id === engineerId) : -1;
    return i < 0 ? '#8a94a3' : TeamPlan.COLOURS()[i % TeamPlan.COLOURS().length];
  }

  esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  key(d) { return window.districtKey ? window.districtKey(d) : String(d || '').toLowerCase(); }
  canon(d) { return window.canonicalDistrict ? window.canonicalDistrict(d) : d; }
  me() { return window.authStore && window.authStore.currentUser; }
  isHead() { return !!(window.authStore && window.authStore.isReportingHead && window.authStore.isReportingHead()); }

  async loadTeam() {
    try {
      if (!this.me() || !window.authStore.authFetch) return;
      const res = await window.authStore.authFetch('/api/team', { cache: 'no-store' });
      const d = await res.json();
      if (res.ok && Array.isArray(d.team)) {
        this.team = d.team;
        this.loaded = true;
        this._at = Date.now();
        const had = !!window._hasSharedDistrict;
        window._hasSharedDistrict = this.sharedDistricts().length > 0;
        if (had !== window._hasSharedDistrict && window.renderAppSidebar) window.renderAppSidebar();
      }
    } catch (e) {}
  }

  /** Runs every few seconds: loads the team after sign-in, drops it on sign-out or a different person, refreshes it every 5 minutes. */
  tick() {
    const me = this.me();
    if (!me) { if (this._uid) this.forget(); return; }
    if (me.id !== this._uid) { this.forget(); this._uid = me.id; }
    if (!this.loaded || Date.now() - (this._at || 0) > 300000) this.loadTeam();
  }

  forget() {
    this._uid = null; this.team = []; this.loaded = false; this._at = 0; this.draft = {}; this.district = '';
    if (window._hasSharedDistrict) { window._hasSharedDistrict = false; if (window.renderAppSidebar) window.renderAppSidebar(); }
  }

  start() {
    if (this._timer) return;
    setTimeout(() => this.tick(), 1500);
    this._timer = setInterval(() => this.tick(), 5000);
  }

  /** Districts covered by two or more engineers (for an engineer: only districts they cover themselves). */
  sharedDistricts() {
    const me = this.me();
    const mine = me && this.team.find((e) => e.id === me.id);   // the server's own record of this engineer's districts (the stored profile can be out of date)
    const mineKeys = (!this.isHead() && me) ? new Set([me.district].concat(me.districts || []).concat(mine ? mine.districts : []).map((d) => this.key(d))) : null;
    const map = new Map();
    this.team.forEach((e) => {
      const seen = new Set();
      (e.districts || []).forEach((d) => {
        const k = this.key(d);
        if (!k || seen.has(k) || (mineKeys && !mineKeys.has(k))) return;
        seen.add(k);
        if (!map.has(k)) map.set(k, { key: k, name: this.canon(d), engineers: [] });
        map.get(k).engineers.push(e);
      });
    });
    return [...map.values()].filter((x) => x.engineers.length > 1).sort((a, b) => a.name.localeCompare(b.name));
  }

  openTickets() {
    const k = this.key(this.district);
    return ((window.appStore && window.appStore.calls) || []).filter((c) => this.key(c.district) === k && c.status !== 'Completed')
      .sort((a, b) => String(a.block || '').localeCompare(String(b.block || '')) || String(a.schoolName || '').localeCompare(String(b.schoolName || '')));
  }

  current() { const k = this.key(this.district); return this.sharedDistricts().find((x) => x.key === k); }

  async open() {
    await this.loadTeam();
    const shared = this.sharedDistricts();
    if (!shared.length) { alert(this.isHead() ? 'No district is covered by two or more engineers, so there is nothing to split.' : 'You do not share a district with another engineer, so there is nothing to split.'); return; }
    if (!this.current()) this.district = shared[0].name;
    this.resetDraft();
    this.status = '';
    this._view = null;
    this.ensureModal();
    this.render();
    document.getElementById('teamPlanModalOverlay').classList.add('active');
  }

  resetDraft() {
    this.draft = {}; this.km = {}; this.limit = 120;
    this.openTickets().forEach((c) => { this.draft[c.id] = c.ownerId || null; });
  }

  ensureModal() {
    if (document.getElementById('teamPlanModalOverlay')) return;
    const el = document.createElement('div');
    el.id = 'teamPlanModalOverlay';
    el.className = 'drawer-overlay';
    el.setAttribute('onclick', 'if(event.target===this) window.closeAllModals()');
    el.innerHTML = '<div class="drawer" style="max-width: 760px;"><div class="drawer-header" style="background: var(--primary-light);">' +
      '<h3 class="drawer-title" style="color: var(--primary); display: flex; align-items: center; gap: 0.5rem;"><i class="fas fa-people-arrows"></i> Team plan</h3>' +
      '<button type="button" onclick="window.closeAllModals()" class="drawer-close" title="Close"><i class="fas fa-times"></i></button></div>' +
      '<div class="drawer-body" id="teamPlanBody"></div></div>';
    document.body.appendChild(el);
  }

  counts() {
    const c = {};
    Object.values(this.draft).forEach((u) => { const k = u || ''; c[k] = (c[k] || 0) + 1; });
    return c;
  }

  changes() {
    const out = [];
    this.openTickets().forEach((c) => {
      const now = c.ownerId || null, want = this.draft[c.id] || null;
      if (now !== want) out.push({ callId: c.id, uid: want });
    });
    return out;
  }

  render() {
    const body = document.getElementById('teamPlanBody');
    if (!body) return;
    if (this._map) { try { this._map.remove(); } catch (e) {} this._map = null; }
    const shared = this.sharedDistricts();
    const cur = this.current();
    if (!cur) { body.innerHTML = '<p>No shared district.</p>'; return; }
    const tickets = this.openTickets();
    const counts = this.counts();
    const engs = cur.engineers;
    const meId = this.me() && this.me().id;
    const dirty = this.changes().length;
    const noBase = engs.filter((e) => !(window.splitPlanner && window.splitPlanner.parseGps(e.homeGps)));
    const chip = (e) => '<div style="flex: 1 1 150px; min-width: 150px; border: 1.5px solid var(--border-color); border-radius: 12px; padding: 0.55rem 0.75rem; background: var(--bg-card);">' +
      '<div style="font-weight: 800; font-size: 0.88rem;"><span style="display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:6px;background:' + this.colour(e.id) + ';"></span>' + this.esc(e.name) + (e.id === meId ? ' <span style="font-size:0.7rem;color:var(--primary);">(you)</span>' : '') + '</div>' +
      '<div style="font-size: 1.35rem; font-weight: 800; color: var(--primary);">' + (counts[e.id] || 0) + '</div>' +
      '<div style="font-size: 0.72rem; color: var(--text-muted);">open tickets' + (window.splitPlanner && window.splitPlanner.parseGps(e.homeGps) ? '' : ' &middot; <span style="color:#b45309;font-weight:700;">no base saved</span>') + '</div></div>';
    const opts = (sel) => '<option value="">Unassigned</option>' + engs.map((e) => '<option value="' + this.esc(e.id) + '"' + (sel === e.id ? ' selected' : '') + '>' + this.esc(e.name) + '</option>').join('');
    const shown = tickets.slice(0, this.limit);
    const rows = shown.map((c) => {
      const want = this.draft[c.id] || '';
      const changed = (c.ownerId || '') !== want;
      return '<tr style="border-top: 1px solid var(--border-color);' + (changed ? 'background: rgba(21,101,216,0.06);' : '') + '">' +
        '<td style="padding: 0.45rem 0.5rem;"><div style="font-weight: 700; font-size: 0.82rem;"><span style="display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:6px;background:' + this.colour(want) + ';"></span>' + this.esc(c.schoolName) + '</div><div style="font-size: 0.72rem; color: var(--text-muted);">' + this.esc(c.block || '') + (this.km[c.id] != null ? ' &middot; ' + this.km[c.id] + ' km from base' : '') + '</div></td>' +
        '<td style="padding: 0.45rem 0.5rem; text-align: right;"><select onchange="window.teamPlan.setOwner(' + c.id + ', this.value)" style="max-width: 170px; padding: 0.3rem; border-radius: 8px; border: 1px solid var(--border-color); font-size: 0.8rem;">' + opts(want) + '</select></td></tr>';
    }).join('');

    body.innerHTML =
      '<p style="font-size: 0.85rem; color: var(--text-secondary); margin: 0 0 0.75rem;">Engineers who cover this district decide together who visits which school. The app suggests a split by nearest base (you can also ask it to even out the numbers); change anything, then save. Everyone can still open every ticket.</p>' +
      '<div style="display: flex; gap: 0.5rem; align-items: center; flex-wrap: wrap; margin-bottom: 0.75rem;">' +
        '<label style="font-weight: 700; font-size: 0.82rem;">District</label>' +
        '<select onchange="window.teamPlan.setDistrict(this.value)" style="padding: 0.4rem; border-radius: 8px; border: 1px solid var(--border-color);">' + shared.map((x) => '<option value="' + this.esc(x.name) + '"' + (x.key === cur.key ? ' selected' : '') + '>' + this.esc(x.name) + ' (' + x.engineers.length + ' engineers)</option>').join('') + '</select>' +
        '<span style="font-size: 0.8rem; color: var(--text-muted);">' + tickets.length + ' open tickets</span>' +
        '<span style="margin-left: auto; display: inline-flex; border: 1.5px solid var(--border-color); border-radius: 10px; overflow: hidden;">' +
          '<button type="button" onclick="window.teamPlan.setView(\'list\')" style="padding: 0.35rem 0.8rem; border: 0; font-weight: 700; font-size: 0.8rem; cursor: pointer; background: ' + (this.view === 'list' ? 'var(--primary)' : 'transparent') + '; color: ' + (this.view === 'list' ? '#fff' : 'var(--text-primary)') + ';"><i class="fas fa-list"></i> List</button>' +
          '<button type="button" onclick="window.teamPlan.setView(\'map\')" style="padding: 0.35rem 0.8rem; border: 0; font-weight: 700; font-size: 0.8rem; cursor: pointer; background: ' + (this.view === 'map' ? 'var(--primary)' : 'transparent') + '; color: ' + (this.view === 'map' ? '#fff' : 'var(--text-primary)') + ';"><i class="fas fa-map-location-dot"></i> Map</button></span></div>' +
      '<div style="display: flex; gap: 0.5rem; flex-wrap: wrap; margin-bottom: 0.75rem;">' + engs.map(chip).join('') + '<div style="flex: 1 1 110px; min-width: 110px; border: 1.5px dashed var(--border-color); border-radius: 12px; padding: 0.55rem 0.75rem;"><div style="font-weight: 800; font-size: 0.88rem;">Unassigned</div><div style="font-size: 1.35rem; font-weight: 800;">' + (counts[''] || 0) + '</div></div></div>' +
      (noBase.length ? '<div style="background: #fffbeb; border: 1px solid #fde68a; color: #92400e; border-radius: 10px; padding: 0.5rem 0.75rem; font-size: 0.8rem; margin-bottom: 0.75rem;">' + noBase.map((e) => this.esc(e.name)).join(', ') + ' ' + (noBase.length > 1 ? 'have' : 'has') + ' not saved a base location, so ' + (noBase.length > 1 ? 'they get' : 'they get') + ' no suggested tickets. Save it in Settings (engineer) or App settings (head). Until then, tickets can still be given by hand.</div>' : '') +
      '<div style="display: flex; gap: 0.5rem; flex-wrap: wrap; margin-bottom: 0.75rem;">' +
        '<button type="button" class="btn btn-primary btn-sm" onclick="window.teamPlan.suggest(false)"><i class="fas fa-wand-magic-sparkles"></i> Suggest for unassigned</button>' +
        '<button type="button" class="btn btn-outline btn-sm" onclick="window.teamPlan.suggest(true)">Re-plan all</button>' +
        '<button type="button" class="btn btn-outline btn-sm" onclick="window.teamPlan.reset()">Undo changes</button>' +
        (this.isHead() ? '<button type="button" class="btn btn-outline btn-sm" onclick="window.teamPlan.allocateAll()" title="All shared districts, by nearest base"><i class="fas fa-bolt"></i> Auto-allocate all districts</button>' : '') +
        '<label style="display: inline-flex; align-items: center; gap: 0.35rem; font-size: 0.8rem; margin-left: 0.25rem;"><input type="checkbox" ' + (this.balance ? 'checked ' : '') + 'onchange="window.teamPlan.balance = this.checked"> Also even out the number of tickets</label></div>' +
      (engs.length > 1 ? '<div style="display: flex; gap: 0.4rem; align-items: center; flex-wrap: wrap; margin-bottom: 0.75rem; font-size: 0.8rem;">Cover for leave: give all open tickets of ' +
        '<select id="tpFrom" style="padding: 0.3rem; border-radius: 8px; border: 1px solid var(--border-color);">' + engs.map((e) => '<option value="' + this.esc(e.id) + '">' + this.esc(e.name) + '</option>').join('') + '</select> to ' +
        '<select id="tpTo" style="padding: 0.3rem; border-radius: 8px; border: 1px solid var(--border-color);">' + engs.map((e, i) => '<option value="' + this.esc(e.id) + '"' + (i === 1 ? ' selected' : '') + '>' + this.esc(e.name) + '</option>').join('') + '</select>' +
        ' <button type="button" class="btn btn-outline btn-sm" onclick="window.teamPlan.cover()">Move</button></div>' : '') +
      (this.view === 'map'
        ? '<div id="tpMap" style="height: 50vh; min-height: 280px; border: 1px solid var(--border-color); border-radius: 12px; overflow: hidden; background: #e8eef5;"></div><div id="tpMapNote" style="font-size: 0.76rem; color: var(--text-muted); margin-top: 0.35rem;">Each dot is an open ticket, coloured by its owner (grey = unassigned). Squares are the engineers&#39; bases. Tap a dot to give it to someone.</div>'
        : '<div style="max-height: 46vh; overflow-y: auto; border: 1px solid var(--border-color); border-radius: 12px;"><table style="width: 100%; border-collapse: collapse;"><tbody>' + (rows || '<tr><td style="padding: 1rem; color: var(--text-muted);">No open tickets in this district.</td></tr>') + '</tbody></table>' +
          (tickets.length > shown.length ? '<div style="padding: 0.6rem; text-align: center;"><button type="button" class="btn btn-outline btn-sm" onclick="window.teamPlan.more()">Show ' + Math.min(120, tickets.length - shown.length) + ' more (' + (tickets.length - shown.length) + ' hidden)</button></div>' : '') + '</div>') +
      '<div style="display: flex; align-items: center; gap: 0.6rem; flex-wrap: wrap; margin-top: 0.85rem;">' +
        '<button type="button" class="btn btn-primary" id="tpSave" ' + (dirty ? '' : 'disabled') + ' onclick="window.teamPlan.save()"><i class="fas fa-floppy-disk"></i> Save plan' + (dirty ? ' (' + dirty + ' changes)' : '') + '</button>' +
        '<span id="tpStatus" style="font-size: 0.82rem; font-weight: 700;">' + this.esc(this.status) + '</span></div>';
    if (this.view === 'map') this.drawMap();
  }

  /** Map of the district's open tickets (dot colour = owner) and the engineers' bases. */
  async drawMap() {
    const box = document.getElementById('tpMap');
    if (!box) return;
    try { await window.mapPicker.load(); }
    catch (e) { box.innerHTML = '<div style="padding: 1rem; font-size: 0.85rem;">' + this.esc(e.message) + ' The list view still works.</div>'; return; }
    const el = document.getElementById('tpMap');
    if (!el || this.view !== 'map') return;
    if (this._map) { try { this._map.remove(); } catch (e) {} this._map = null; }
    const L = window.L, cur = this.current();
    if (!cur) return;
    const map = L.map(el);
    this._map = map;
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }).addTo(map);
    const pts = [];
    let noGps = 0;
    this.openTickets().forEach((c) => {
      const g = window.schoolDb && window.schoolDb.coords ? window.schoolDb.coords(c.udise) : null;
      if (!g) { noGps++; return; }
      const owner = this.draft[c.id] || null;
      const who = owner ? (cur.engineers.find((e) => e.id === owner) || {}).name : 'Unassigned';
      const buttons = cur.engineers.map((e) => '<button type="button" onclick="window.teamPlan.setOwner(' + c.id + ', \'' + e.id + '\')" style="margin: 2px 2px 0 0; padding: 3px 8px; border-radius: 8px; border: 1.5px solid ' + this.colour(e.id) + '; background: ' + (owner === e.id ? this.colour(e.id) : '#fff') + '; color: ' + (owner === e.id ? '#fff' : '#1c2430') + '; font-size: 12px; font-weight: 700; cursor: pointer;">' + this.esc(e.name) + '</button>').join('') +
        '<button type="button" onclick="window.teamPlan.setOwner(' + c.id + ', \'\')" style="margin-top: 2px; padding: 3px 8px; border-radius: 8px; border: 1.5px solid #8a94a3; background: #fff; font-size: 12px; cursor: pointer;">Unassign</button>';
      L.circleMarker([g.lat, g.lng], { radius: 7, color: '#fff', weight: 1.5, fillColor: this.colour(owner), fillOpacity: 0.95 }).addTo(map)
        .bindPopup('<div style="min-width: 190px;"><div style="font-weight: 800;">' + this.esc(c.schoolName) + '</div><div style="font-size: 12px; color: #5b6573; margin-bottom: 4px;">' + this.esc(c.block || '') + (this.km[c.id] != null ? ' &middot; ' + this.km[c.id] + ' km from base' : '') + '<br>Now: <b>' + this.esc(who) + '</b></div>' + buttons + '</div>');
      pts.push([g.lat, g.lng]);
    });
    cur.engineers.forEach((e) => {
      const b = window.splitPlanner && window.splitPlanner.parseGps(e.homeGps);
      if (!b) return;
      L.marker([b.lat, b.lng], { icon: L.divIcon({ className: '', iconSize: null, html: '<div style="transform: translate(-50%, -50%); background: ' + this.colour(e.id) + '; color: #fff; border: 2px solid #fff; border-radius: 6px; padding: 2px 6px; font: 800 11px sans-serif; box-shadow: 0 1px 4px rgba(0,0,0,.4); white-space: nowrap;">' + this.esc(String(e.name).slice(0, 16)) + '</div>' }) }).addTo(map).bindTooltip(this.esc(e.name) + ' base');
      pts.push([b.lat, b.lng]);
    });
    if (this._view) map.setView(this._view.c, this._view.z);
    else if (pts.length) map.fitBounds(pts, { padding: [24, 24], maxZoom: 15 });
    else map.setView([11.1271, 78.6569], 7);
    this._view = { c: map.getCenter(), z: map.getZoom() };   // keep this view when a change redraws the map
    map.on('moveend', () => { this._view = { c: map.getCenter(), z: map.getZoom() }; });
    setTimeout(() => { if (this._map === map) map.invalidateSize(); }, 80);
    const note = document.getElementById('tpMapNote');
    if (note && noGps) note.textContent += ' ' + noGps + ' ticket' + (noGps === 1 ? ' has' : 's have') + ' no school location, so ' + (noGps === 1 ? 'it is' : 'they are') + ' only in the list.';
  }

  /** Reporting Head: give every open ticket that has no owner, in every shared district, to the engineer with the nearest base. */
  async allocateAll() {
    if (!confirm('Give every open ticket that has no owner, in every shared district, to the engineer with the nearest base? You can still change any of them afterwards.')) return;
    this.status = 'Allocating...';
    this.render();
    try {
      const res = await window.authStore.authFetch('/api/allocate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || d.success === false) throw new Error(d.error || 'Could not allocate.');
      if (window.appStore) await window.appStore.fetchCloudCalls(true);
      this.status = d.allocated ? ('Allocated ' + d.allocated + ' tickets: ' + Object.keys(d.per).map((n) => n + ' ' + d.per[n]).join(', ') + '.') : 'Nothing to allocate: every open ticket already has an owner.';
      this.resetDraft();
    } catch (e) { this.status = e.message; }
    this.render();
  }

  setDistrict(name) { this.district = name; this.resetDraft(); this.status = ''; this._view = null; this.render(); }
  setView(v) { this.view = v; this.render(); }
  setOwner(callId, uid) { this.draft[callId] = uid || null; delete this.km[callId]; this.render(); }
  more() { this.limit += 120; this.render(); }
  reset() { this.resetDraft(); this.status = ''; this.render(); }

  suggest(all) {
    const cur = this.current();
    if (!cur || !window.splitPlanner) return;
    const k = cur.key;
    const calls = (window.appStore && window.appStore.calls) || [];
    const load = {};   // open tickets elsewhere, worked out by the server (includes districts the engineer covers alone)
    cur.engineers.forEach((e) => { load[e.id] = Object.keys(e.load || {}).filter((dk) => dk !== k).reduce((a, dk) => a + e.load[dk], 0); });
    const pool = this.openTickets().filter((c) => all || !this.draft[c.id]);
    if (!all) {   // tickets already given count as load too
      this.openTickets().filter((c) => this.draft[c.id]).forEach((c) => { load[this.draft[c.id]] = (load[this.draft[c.id]] || 0) + 1; });
    }
    const tickets = pool.map((c) => { const g = window.schoolDb && window.schoolDb.coords ? window.schoolDb.coords(c.udise) : null; return { id: c.id, lat: g ? g.lat : null, lng: g ? g.lng : null }; });
    const r = window.splitPlanner.suggestSplit({ tickets, engineers: cur.engineers, load, balance: this.balance });
    Object.keys(r.assign).forEach((id) => { this.draft[id] = r.assign[id]; });
    this.km = Object.assign(all ? {} : this.km, r.km);
    this.status = pool.length ? ('Suggested ' + pool.length + ' tickets' + (r.mode === 'load' ? ' by even load (fewer than two engineers have a base saved)' : (this.balance ? ' by nearest base, evened out' : ' by nearest base only') ) + '. Check it, then save.') : 'Every ticket already has an owner.';
    this.render();
  }

  cover() {
    const from = document.getElementById('tpFrom').value, to = document.getElementById('tpTo').value;
    if (from === to) { this.status = 'Pick two different engineers.'; this.render(); return; }
    let n = 0;
    Object.keys(this.draft).forEach((id) => { if (this.draft[id] === from) { this.draft[id] = to; delete this.km[id]; n++; } });
    this.status = n + ' ticket' + (n === 1 ? '' : 's') + ' moved. Save to apply.';
    this.render();
  }

  async save() {
    const changes = this.changes();
    if (!changes.length) return;
    const btn = document.getElementById('tpSave');
    if (btn) btn.disabled = true;
    try {
      const res = await window.authStore.authFetch('/api/owners', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ changes }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || d.success === false) throw new Error(d.refused ? d.refused + ' change(s) are not allowed for you.' : (d.error || 'Could not save the plan.'));
      if (window.appStore) await window.appStore.fetchCloudCalls(true);
      this.status = 'Saved: ' + d.changed + ' ticket' + (d.changed === 1 ? '' : 's') + ' updated. Your teammates see it within seconds.';
      this.resetDraft();
    } catch (e) {
      this.status = e.message;
    }
    this.render();
  }
}

window.teamPlan = new TeamPlan();
window.openTeamPlan = function () { window.teamPlan.open(); };
window.teamPlan.start();
