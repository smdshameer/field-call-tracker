/**
 * Headmaster (HM) contact directory client. Same privacy rules as the AI directory:
 * numbers come from /api/hm-directory after login (engineers: own district only) and are cleared on logout.
 */
(function () {
  const norm = (s) => window.districtKey ? window.districtKey(s) : String(s || '').toUpperCase().replace(/[^A-Z]/g, '').replace(/^THE/, '')
    .replace(/KKUDI/g, 'KUDI').replace(/KANCHEEPURAM/g, 'KANCHIPURAM').replace(/VILLUPURAM|VILUPPURAM/g, 'VILUPPURAM');

  class HmDirectory {
    constructor() { this.docs = new Map(); this.pending = new Map(); this.denied = new Set(); }

    clear() { this.docs.clear(); this.pending.clear(); this.denied.clear(); }

    ensure(district) {
      const k = norm(district);
      if (!k) return Promise.resolve(null);
      if (window.appSettings && !window.appSettings.contactsOn('hm')) return Promise.resolve(null);
      if (this.docs.has(k)) return Promise.resolve(this.docs.get(k));
      if (this.denied.has(k)) return Promise.resolve(null);
      if (!window.authStore || !window.authStore.getToken()) return Promise.resolve(null);
      if (this.pending.has(k)) return this.pending.get(k);
      const p = (async () => {
        try {
          const head = window.authStore.isReportingHead();
          const res = await window.authStore.authFetch('/api/hm-directory?district=' + encodeURIComponent(district), { cache: 'no-store' });
          const data = await res.json().catch(() => ({}));
          if (res.ok && Array.isArray(data.data)) {
            const bySchool = new Map(data.data.map((r) => [r[0], { name: r[1], phone: r[2] }]));
            // corrections saved by the Reporting Head override the Excel values (an empty phone removes the number)
            for (const [udise, f] of Object.entries(data.fixes || {})) {
              const cur = bySchool.get(udise) || { name: '' };
              if (!f.phone) bySchool.delete(udise);
              else bySchool.set(udise, { name: f.name || cur.name, phone: f.phone, fixed: { at: f.at, byName: f.byName, note: f.note } });
            }
            this.docs.set(norm(data.district), { district: data.district, bySchool });
            if (norm(data.district) !== k) this.denied.add(k);
          } else {
            this.denied.add(k);
          }
        } catch (e) { /* offline */ }
        this.pending.delete(k);
        return this.docs.get(k) || null;
      })();
      this.pending.set(k, p);
      return p;
    }

    /** Reporting Head: correct a headmaster's number or name (saved on the server with who and when). */
    async saveFix(district, udise, change) {
      const res = await window.authStore.authFetch('/api/hm-directory/fix', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ district, udise, phone: change.phone, name: change.name, note: change.note }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.success === false) throw new Error(data.error || 'Could not save');
      this.docs.delete(norm(district));
      return this.ensure(district);
    }

    /** The loaded document of a district (spelling-tolerant), or null. */
    docFor(district) { return this.docs.get(norm(district)) || null; }

    /** Headmaster of a school: {name, phone} or null. */
    hmFor(udise) {
      if (window.appSettings && !window.appSettings.contactsOn('hm')) return null;
      const s = window.schoolDb && window.schoolDb.get(udise);
      const doc = s ? this.docs.get(norm(s.district)) : null;
      return (doc && doc.bySchool.get(String(udise))) || null;
    }

    telUrl(phone) { return 'tel:+91' + phone; }
    whatsappUrl(phone, text) { return 'https://wa.me/91' + phone + (text ? '?text=' + encodeURIComponent(text) : ''); }

    visitMessage(call) {
      const me = (window.authStore && window.authStore.currentUser && window.authStore.currentUser.name) || 'the field engineer';
      const issue = call && call.issue ? ' for: ' + String(call.issue).slice(0, 120) : '';
      return 'Hello Sir/Madam, this is ' + me + ' from KS Smart Solutions. I will visit ' + ((call && call.schoolName) || 'your school') + issue +
             '. Please keep the lab open. Thank you.';
    }

    /** "HM: name [call] [WhatsApp]" strip for a ticket or stop; '' when unknown. */
    chip(call, big) {
      if (!call || !call.udise) return '';
      const h = this.hmFor(call.udise);
      if (!h) return '';
      const btn = 'display:inline-flex;align-items:center;justify-content:center;min-width:' + (big ? '38px' : '28px') + ';height:' + (big ? '38px' : '28px') + ';border-radius:8px;text-decoration:none;font-size:' + (big ? '1rem' : '.8rem') + ';';
      const stop = 'event.stopPropagation()';
      return '<div class="hm-chip" style="display:flex;flex-direction:column;align-items:flex-start;gap:.3rem;margin-top:.25rem;font-size:' + (big ? '.9rem' : '.75rem') + ';color:#7c3aed;font-weight:700">' +
        '<span><i class="fas fa-user-graduate" style="margin-right:.35rem"></i>HM: ' + (h.name || 'Headmaster') + '</span>' +
        '<span style="display:inline-flex;gap:.4rem;flex-wrap:nowrap"><a href="' + this.telUrl(h.phone) + '" onclick="' + stop + '" title="Call the headmaster" style="' + btn + 'background:#7c3aed;color:#fff"><i class="fas fa-phone"></i></a>' +
        '<a href="' + this.whatsappUrl(h.phone, this.visitMessage(call)) + '" target="_blank" rel="noopener" onclick="' + stop + '" title="WhatsApp the headmaster that you are coming" style="' + btn + 'background:#16a34a;color:#fff"><i class="fab fa-whatsapp"></i></a></span></div>';
    }

    /** Loads the districts of the given tickets (engineers: own district). Resolves true when new data arrived. */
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
        if (this.docs.has(norm(d))) continue;
        if (await this.ensure(d)) fresh = true;
      }
      return fresh;
    }
  }

  window.hmDirectory = new HmDirectory();
})();
