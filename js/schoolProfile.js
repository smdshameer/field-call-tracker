/**
 * Search a school by UDISE code or name and see everything the app holds about it: details and location,
 * headmaster and AI contacts, its calls and its hardware complaints. window.openSchoolProfile() opens it.
 * Contacts follow the same server rules as everywhere else (engineers: their own district only).
 */
(function () {
  const esc = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const close = () => document.getElementById('lgSchool')?.remove();
  const section = (title, body) => '<section><h3>' + title + '</h3>' + body + '</section>';
  const none = (text) => '<p class="is-none">' + text + '</p>';

  function open(udise) {
    close();
    const overlay = document.createElement('div');
    overlay.id = 'lgSchool';
    overlay.innerHTML = '<div role="dialog" aria-modal="true" aria-label="Search a school">'
      + '<header><strong>Search a school</strong><button type="button" data-close aria-label="Close">&times;</button></header>'
      + '<input type="search" class="form-control" inputmode="search" placeholder="UDISE code or school name" aria-label="UDISE code or school name">'
      + '<div class="lg-school-body"></div></div>';
    document.body.appendChild(overlay);
    const input = overlay.querySelector('input');
    const body = overlay.querySelector('.lg-school-body');
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay || e.target.closest('[data-close]')) { close(); return; }
      const pick = e.target.closest('[data-udise]');
      if (pick) { input.value = pick.dataset.udise; show(body, pick.dataset.udise); return; }
      const call = e.target.closest('[data-call]');
      if (call) { close(); window.openLogCallDrawer(Number(call.dataset.call)); }
    });
    overlay.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
    input.addEventListener('input', () => find(body, input.value));
    body.innerHTML = none('Type an 11-digit UDISE code, or part of a school name.');
    window.schoolDb.load().then(() => { if (udise) { input.value = udise; show(body, udise); } else find(body, input.value); });
    input.focus();
  }

  function find(body, text) {
    const q = String(text || '').trim();
    if (q.length < 3) { body.innerHTML = none('Type an 11-digit UDISE code, or part of a school name.'); return; }
    if (/^\d{11}$/.test(q) && window.schoolDb.get(q)) { show(body, q); return; }
    const list = window.schoolDb.search(q, { limit: 25 });
    body.innerHTML = list.length
      ? list.map((s) => '<button type="button" class="lg-school-hit" data-udise="' + esc(s.udise) + '"><strong>' + esc(s.schoolName) + '</strong><span>' + esc(s.udise) + ' &middot; ' + esc(s.block) + ', ' + esc(s.district) + '</span></button>').join('')
      : none('No school matches.');
  }

  function person(title, name, phone, message, directory) {
    if (!name && !phone) return section(title, none('Not on file, or not shown for this district.'));
    return section(title, '<p><strong>' + esc(name || 'Not named') + '</strong><br>' + (phone ? esc(phone) : 'No number on file') + '</p>'
      + (phone ? '<div class="lg-school-actions"><a class="btn btn-primary btn-sm" href="' + esc(directory.telUrl(phone)) + '"><i class="fas fa-phone"></i> Call</a>'
        + '<a class="btn btn-outline btn-sm" target="_blank" rel="noopener" href="' + esc(directory.whatsappUrl(phone, message)) + '"><i class="fab fa-whatsapp"></i> WhatsApp</a></div>' : ''));
  }

  async function show(body, udise) {
    const s = window.schoolDb.get(udise);
    if (!s) { body.innerHTML = none('No school has this UDISE code.'); return; }
    body.dataset.shown = s.udise;
    body.innerHTML = none('Loading...');
    // contacts may be refused (another district) or offline: the rest still shows
    await Promise.all([window.hmDirectory, window.aiDirectory].map((d) => d && Promise.resolve(d.ensure(s.district)).catch(() => null)));
    if (body.dataset.shown !== s.udise) return;
    const hm = window.hmDirectory && window.hmDirectory.hmFor(s.udise);
    const aiHit = window.aiDirectory && window.aiDirectory.mainAiFor(s.udise);
    const ai = aiHit && aiHit.ai;
    const calls = ((window.appStore && window.appStore.calls) || []).filter((c) => String(c.udise) === s.udise)
      .sort((a, b) => (a.status === 'Completed') - (b.status === 'Completed') || (parseInt(b.ageDays, 10) || 0) - (parseInt(a.ageDays, 10) || 0));
    const defects = (((window.adminStore || {}).state || {}).defectLogs || []).filter((d) => String(d.udise) === s.udise);
    const detail = (label, value) => (value || value === 0 ? '<dt>' + label + '</dt><dd>' + esc(value) + '</dd>' : '');
    const open = calls.filter((c) => c.status !== 'Completed').length;

    body.innerHTML = '<h2>' + esc(s.schoolName) + '</h2>'
      + section('School', '<dl>' + detail('UDISE', s.udise) + detail('District', s.district) + detail('Block', s.block) + detail('Type', s.type) + detail('Pincode', s.pincode) + detail('Smart boards', s.smartboards) + '</dl>'
        + '<div class="lg-school-actions"><a class="btn btn-outline btn-sm" target="_blank" rel="noopener" href="' + esc(window.getSchoolMapUrl(s.udise, s.schoolName)) + '"><i class="fas fa-location-dot"></i> Open on map</a></div>')
      + person('Headmaster (HM)', hm && hm.name, hm && hm.phone, hm ? window.hmDirectory.visitMessage({ schoolName: s.schoolName }) : '', window.hmDirectory)
      + person('Instructor (AI)', ai && ai.name, ai && ai.phone, '', window.aiDirectory)
      + section('Calls (' + open + ' open, ' + (calls.length - open) + ' completed)', calls.length
        ? calls.map((c) => '<button type="button" class="lg-school-hit" data-call="' + Number(c.id) + '"><strong>' + (c.ticketId ? '#' + esc(c.ticketId) + ' ' : '') + esc(c.status) + ' &middot; ' + esc(c.ageDays) + ' d</strong><span>' + esc(c.issue || '-') + '</span></button>').join('')
        : none('No calls for this school in your list.'))
      + section('Hardware complaints (' + defects.length + ')', defects.length
        ? defects.map((d) => '<p>' + esc(d.qty) + ' &times; ' + esc(d.itemName) + ', ' + esc(d.defectType) + '<br><small>' + esc(d.labNo) + ' &middot; ' + esc(d.reportedDate) + '</small></p>').join('')
        : none('None recorded.'));
    body.scrollTop = 0;
  }

  window.openSchoolProfile = open;
})();
