/**
 * AI (Administrator cum Instructor, hired by the government) directory client.
 * Contact numbers come from the server (/api/ai-directory) after login: an engineer receives only their own
 * district, the Reporting Head any district. Nothing is stored on the device; it is cleared on logout.
 */
(function () {
  const norm = (s) => window.districtKey ? window.districtKey(s) : String(s || '').toUpperCase().replace(/[^A-Z]/g, '').replace(/^THE/, '')
    .replace(/KKUDI/g, 'KUDI').replace(/KANCHEEPURAM/g, 'KANCHIPURAM').replace(/VILLUPURAM|VILUPPURAM/g, 'VILUPPURAM');

  class AiDirectory {
    constructor() {
      this.docs = new Map();      // normalised district -> { district, ais, bySchool }
      this.pending = new Map();
      this.denied = new Set();    // districts the server would not give us
    }

    clear() { this.docs.clear(); this.pending.clear(); this.denied.clear(); this._districts = null; }

    /** Reporting Head: list of districts with AI counts. */
    async districts() {
      if (this._districts) return this._districts;
      if (!window.authStore || !window.authStore.getToken()) return [];
      try {
        const res = await window.authStore.authFetch('/api/ai-directory', { cache: 'no-store' });
        const data = await res.json().catch(() => ({}));
        if (res.ok && Array.isArray(data.districts)) this._districts = data.districts;
      } catch (e) { /* offline */ }
      return this._districts || [];
    }

    /** Downloads one district's AI contacts as a CSV file (opens in Excel). */
    async exportCsv(district) {
      const doc = await this.ensure(district);
      if (!doc) return false;
      const q = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
      const lines = ['District,Block,AI name,Phone,Hub UDISE,Hub school,Schools covered,Covered UDISE codes'];
      for (const a of doc.ais) lines.push([doc.district, a.block, a.name, a.phone, a.hub, a.hubName, a.spokes.length, a.spokes.join(' ')].map(q).join(','));
      const blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'AI-contacts-' + doc.district.replace(/[^A-Za-z0-9]+/g, '-') + '.csv';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      return true;
    }

    /** Loads one district (engineers: always their own). Resolves to the district doc or null. */
    ensure(district) {
      const k = norm(district);
      if (!k) return Promise.resolve(null);
      if (window.appSettings && !window.appSettings.contactsOn('ai')) return Promise.resolve(null);   // switched off for engineers
      if (this.docs.has(k)) return Promise.resolve(this.docs.get(k));
      if (this.denied.has(k)) return Promise.resolve(null);
      if (!window.authStore || !window.authStore.getToken()) return Promise.resolve(null);
      if (this.pending.has(k)) return this.pending.get(k);
      const p = (async () => {
        try {
          const head = window.authStore.isReportingHead();
          const url = '/api/ai-directory?district=' + encodeURIComponent(district);   // the server decides which districts this user may have
          const res = await window.authStore.authFetch(url, { cache: 'no-store' });
          const data = await res.json().catch(() => ({}));
          if (res.ok && Array.isArray(data.data)) {
            this.docs.set(norm(data.district), this._index(data));
            if (norm(data.district) !== k) this.denied.add(k);   // engineer asked for another district: server gave their own
          } else {
            this.denied.add(k);
          }
        } catch (e) { /* offline: try again next time */ }
        this.pending.delete(k);
        return this.docs.get(k) || null;
      })();
      this.pending.set(k, p);
      return p;
    }

    _index(data) {
      const ais = data.data.map((r) => ({ id: r[0], name: r[1], phone: r[2], hub: r[3], hubName: r[4], block: r[5], spokes: r[6] || [] }));
      const bySchool = new Map();
      const add = (u, entry) => { (bySchool.get(u) || bySchool.set(u, []).get(u)).push(entry); };
      for (const a of ais) {
        if (a.hub) add(a.hub, { ai: a, role: 'hub' });
        for (const s of a.spokes) add(s, { ai: a, role: 'spoke' });
      }
      // corrections saved by the Reporting Head override the Excel values
      const fixes = data.fixes || {};
      for (const a of ais) {
        const f = fixes[a.id + '|' + a.hub];
        if (!f) continue;
        a.phone = f.phone;
        if (f.name) a.name = f.name;
        a.fixed = { at: f.at, byName: f.byName, note: f.note };
      }
      // an AI added by hand for a school that had none (fix key "ADD-<udise>|<udise>")
      for (const [key, f] of Object.entries(fixes)) {
        const m = /^ADD-(\d{11})\|/.exec(key);
        if (!m || !(f.phone || f.name)) continue;
        const sc = window.schoolDb && window.schoolDb.get(m[1]);
        const a = { id: 'ADD-' + m[1], name: f.name || 'AI', phone: f.phone || '', hub: m[1], hubName: sc ? sc.schoolName : '', block: sc ? sc.block : '', spokes: [], added: true, fixed: { at: f.at, byName: f.byName, note: f.note } };
        ais.push(a);
        add(m[1], { ai: a, role: 'hub' });
      }
      // schools the Reporting Head assigned to an AI
      const assignments = data.assignments || {};
      const byKey = new Map(ais.map((a) => [a.id + '|' + a.hub, a]));
      for (const [udise, as] of Object.entries(assignments)) {
        const a = byKey.get(as.id + '|' + as.hub);
        if (!a) continue;
        (bySchool.get(udise) || bySchool.set(udise, []).get(udise)).push({ ai: a, role: 'assigned' });
        (a.assigned = a.assigned || []).push({ udise, byName: as.byName, at: as.at });
      }
      return { district: data.district, ais, bySchool };
    }

    /** Reporting Head: give a school without an AI to one (ai = null removes the assignment). */
    async assignSchool(district, udise, ai) {
      await this._send('assign', { district, udise, id: ai ? ai.id : '', hub: ai ? ai.hub : '' });
      this.docs.delete(norm(district));
      return this.ensure(district);
    }

    /** What is still missing in a district, using the live data (corrections and assignments included). */
    gaps(district) {
      const doc = this.forDistrict(district);
      if (!doc || !window.schoolDb || !window.schoolDb.ready) return null;
      const dkey = norm(doc.district);
      const schoolsNoAi = window.schoolDb.list.filter((s) => norm(s.district) === dkey && !(doc.bySchool.get(s.udise) || []).some((x) => x.ai.phone));
      return { doc, aisNoPhone: doc.ais.filter((a) => !a.phone), schoolsNoAi };
    }

    /** Downloads the open gaps of a district as one CSV: two kinds of rows to hand to whoever can find the numbers. */
    async exportGapsCsv(district) {
      await this.ensure(district);
      const g = this.gaps(district);
      if (!g) return false;
      const q = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
      const lines = ['What is missing,District,Block,UDISE,School or hub school,AI name,Type,Fill in here (phone or AI name)'];
      for (const a of g.aisNoPhone) lines.push(['AI has no phone number', g.doc.district, a.block, a.hub, a.hubName, a.name, '', ''].map(q).join(','));
      for (const s of g.schoolsNoAi) lines.push(['School has no AI', g.doc.district, s.block, s.udise, s.schoolName, '', s.type === 'HTL' ? 'Hi-Tech Lab' : 'Smart Board', ''].map(q).join(','));
      const blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'AI-gaps-' + g.doc.district.replace(/[^A-Za-z0-9]+/g, '-') + '.csv';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      return true;
    }

    async _send(path, body) {
      const res = await window.authStore.authFetch('/api/ai-directory/' + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.success === false) throw new Error(data.error || 'Could not save');
      return data;
    }

    /** Reporting Head: correct an AI's phone number / name (saved on the server with who and when). */
    async saveFix(district, ai, change) {
      const data = await this._send('fix', { district, id: ai.id, hub: ai.hub, phone: change.phone, name: change.name, note: change.note });
      ai.phone = data.fix.phone;
      if (data.fix.name) ai.name = data.fix.name;
      ai.fixed = { at: data.fix.at, byName: data.fix.byName, note: data.fix.note };
      return ai;
    }

    /** Add an AI (name and number) for a school that has none. */
    async addForSchool(district, udise, change) {
      await this._send('fix', { district, id: 'ADD-' + udise, hub: udise, phone: change.phone, name: change.name, note: change.note });
      this.docs.delete(norm(district));
      return this.ensure(district);
    }

    /** Anyone signed in: tell the Reporting Head a number is wrong or missing. */
    reportProblem(district, ai, report) {
      return this._send('report', { district, id: ai.id, hub: ai.hub, aiName: ai.name, note: report.note, suggestedPhone: report.suggestedPhone, kind: report.kind, suggestedLat: report.suggestedLat, suggestedLng: report.suggestedLng });
    }

    async reports() {
      const res = await window.authStore.authFetch('/api/ai-directory/reports', { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      return res.ok && Array.isArray(data.reports) ? data.reports : [];
    }

    resolveReport(reportId) { return this._send('resolve', { reportId }); }

    forDistrict(district) { return this.docs.get(norm(district)) || null; }

    /** AIs responsible for a school: [{ai, role:'hub'|'spoke'}] (empty when unknown or not loaded yet). */
    aiFor(udise) {
      if (window.appSettings && !window.appSettings.contactsOn('ai')) return [];
      const s = window.schoolDb && window.schoolDb.get(udise);
      const doc = s ? this.docs.get(norm(s.district)) : null;
      return (doc && doc.bySchool.get(String(udise))) || [];
    }

    telUrl(phone) { return 'tel:+91' + phone; }
    whatsappUrl(phone, text) { return 'https://wa.me/91' + phone + (text ? '?text=' + encodeURIComponent(text) : ''); }

    /** Ready-to-send WhatsApp text for a visit (uses only the engineer's own name and the ticket's school). */
    visitMessage(aiName, call) {
      const me = (window.authStore && window.authStore.currentUser && window.authStore.currentUser.name) || 'the field engineer';
      const issue = call && call.issue ? ' for: ' + String(call.issue).slice(0, 120) : '';
      return 'Hello ' + aiName + ', this is ' + me + ' from KS Smart Solutions. I will visit ' + ((call && call.schoolName) || 'your school') +
             issue + '. Please keep the lab open and a staff member available. Thank you.';
    }

    /** The AI who looks after a ticket's school: {ai, role} or null (only the first AI that has a phone number is preferred). */
    mainAiFor(udise) {
      const list = this.aiFor(udise);
      return list.find((x) => x.ai.phone) || list[0] || null;
    }

    /** Small "AI: name  [call] [WhatsApp]" strip for a ticket/stop. Returns '' when the AI is unknown. */
    chip(call, big) {
      if (!call || !call.udise) return '';
      const m = this.mainAiFor(call.udise);
      if (!m) return '';
      const a = m.ai;
      const via = m.role === 'spoke' && a.hubName ? ' <span style="opacity:.75;font-weight:500">(from ' + a.hubName + ')</span>' : '';
      const btn = 'display:inline-flex;align-items:center;justify-content:center;min-width:' + (big ? '38px' : '28px') + ';height:' + (big ? '38px' : '28px') + ';border-radius:8px;text-decoration:none;font-size:' + (big ? '1rem' : '.8rem') + ';';
      const stop = 'event.stopPropagation()';
      const actions = a.phone
        ? '<a href="' + this.telUrl(a.phone) + '" onclick="' + stop + '" title="Call ' + a.name + '" style="' + btn + 'background:var(--lg-green,#1565d8);color:#fff"><i class="fas fa-phone"></i></a>' +
          '<a href="' + this.whatsappUrl(a.phone, this.visitMessage(a.name, call)) + '" target="_blank" rel="noopener" onclick="' + stop + '" title="WhatsApp ' + a.name + ' that you are coming" style="' + btn + 'background:#16a34a;color:#fff"><i class="fab fa-whatsapp"></i></a>'
        : '<span style="font-size:.72rem;color:#b45309;font-weight:700">no phone on file</span>';
      return '<div class="ai-chip" style="display:flex;flex-direction:column;align-items:flex-start;gap:.3rem;margin-top:.25rem;font-size:' + (big ? '.9rem' : '.75rem') + ';color:#047857;font-weight:700">' +
             '<span><i class="fas fa-user-tie" style="margin-right:.35rem"></i>AI: ' + a.name + via + '</span>' + '<span style="display:inline-flex;gap:.4rem;flex-wrap:nowrap">' + actions + '</span></div>';
    }

    /** Loads the districts of the given tickets (engineers: their own district only). Resolves true when new data arrived. */
    async loadForCalls(calls) {
      const wanted = new Set();
      const head = window.authStore && window.authStore.isReportingHead();
      const u = window.authStore && window.authStore.currentUser;
      if (!head && u && u.district) {
        wanted.add(u.district);
        for (const c of calls) { if (c.district) wanted.add(c.district); if (wanted.size >= 8) break; }   // tickets of extra districts
      }
      else if (head && window.schoolDb && window.schoolDb.ready) {
        for (const c of calls) { const s = window.schoolDb.get(c.udise); if (s) wanted.add(s.district); if (wanted.size >= 8) break; }
      }
      let fresh = false;
      for (const d of wanted) {
        if (this.forDistrict(d)) continue;
        const doc = await this.ensure(d);
        if (doc) fresh = true;
      }
      return fresh;
    }
  }

  window.aiDirectory = new AiDirectory();
})();
