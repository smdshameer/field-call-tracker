// Reporting Head "Review call": the Log Call drawer shows what the engineer recorded (read only), the proof,
// and the few things the Head manages. The engineer's form stays underneath, opened with "Edit visit entries".
// Only fields the Head actually changes are saved, so the engineer's record is never rewritten by a review.
(function () {
  const $ = (id) => document.getElementById(id);
  const esc = (t) => String(t === undefined || t === null ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const DETAILS = { headSchoolName: 'schoolName', headIssue: 'issue', headCategory: 'category', headContact: 'contactNo', headNote: 'headNote' };

  const fact = (label, value, wide) => '<div class="lg-fact' + (wide ? ' lg-wide' : '') + '"><dt>' + label + '</dt><dd>' + (value ? esc(value) : '<span class="lg-none">Not entered</span>') + '</dd></div>';
  const sec = (n, title, body) => '<section class="lg-sec"><h4 class="lg-sec-title"><span class="lg-step">' + n + '</span>' + title + '</h4>' + body + '</section>';
  const shot = (src, label) => '<figure class="lg-shot"><button type="button" data-view aria-label="View ' + label + ' large"><img src="' + esc(src) + '" alt="' + label + '"></button><figcaption>' + label + '</figcaption></figure>';
  const money = (v) => (v === null || v === undefined || v === '' ? '' : '₹' + v);
  const date = (d) => (/^\d{4}-\d{2}-\d{2}$/.test(d || '') ? d.split('-').reverse().join('-') : d || '');

  const review = {
    active: false,
    snapshot: {},
    call: null,

    open(call, isHead) {
      const form = $('editCallForm'), box = $('headReview'), note = $('headNoteBox');
      if (!form || !box) return;
      this.active = isHead;
      this.call = call;
      form.classList.toggle('head-mode', isHead);
      form.classList.remove('head-editing');
      form.noValidate = isHead;   // the visit fields are hidden until the Head asks to edit them
      box.hidden = !isHead;
      box.innerHTML = '';
      const del = $('deleteCallBtn');
      if (del) del.style.display = isHead ? '' : 'none';
      const save = form.querySelector('button[type="submit"]');
      if (save) save.innerHTML = '<i class="fas fa-save"></i> ' + (isHead ? 'Save changes' : 'Save Call Log');
      if (note) {
        note.hidden = isHead || !call.headNote;
        note.innerHTML = note.hidden ? '' : '<strong><i class="fas fa-comment-dots"></i> Note from the Reporting Head</strong><p>' + esc(call.headNote) + '</p>';
      }
      if (!isHead) return;

      const title = $('editDrawerTitle');
      if (title) title.textContent = 'Review call #' + call.id;
      const cost = $('editConveyanceCost');
      if (cost) cost.value = money(call.conveyanceCost);   // the amount as recorded, not recalculated at the Head's rate
      const costLabel = document.querySelector('label[for="editConveyanceCost"]');
      if (costLabel) costLabel.textContent = 'Travel amount (₹)';

      box.innerHTML = this.html(call);
      this.bind(box);
      this.snapshot = this.strings(window.tracker.readVisitForm(call.id));
    },

    html(call) {
      const photos = Array.isArray(call.sitePhotos) && call.sitePhotos.length ? call.sitePhotos : call.sitePhoto ? [call.sitePhoto] : [];
      const status = call.status || 'Not Started';
      const km = call.distanceKm === null || call.distanceKm === undefined || call.distanceKm === '' ? '' : call.distanceKm + ' km';

      const summary = '<section class="lg-sec lg-summary"><h4>' + esc(call.schoolName) + '</h4><p class="lg-problem">' + esc(call.issue || 'No problem written') + '</p><dl class="lg-facts">'
        + fact('Ticket number', call.ticketId || '#' + call.id) + fact('Age', (parseInt(call.ageDays, 10) || 0) + ' days')
        + fact('Status', status) + fact('Engineer', call.visitedBy || call.ownerName)
        + fact('UDISE code', call.udise) + fact('Block and district', [call.block, call.district].filter(Boolean).join(', ')) + '</dl></section>';

      const done = sec(1, 'What the engineer did', '<dl class="lg-facts">'
        + fact('Service done', call.actionTaken, true) + fact('Remarks', call.remark, true)
        + (call.reasonIncomplete ? fact('Why incomplete', call.reasonIncomplete, true) : '')
        + fact('Date closed', date(call.dateClosed)) + fact('Headmaster', call.hmName)
        + fact('Distance one way', km) + fact('Travel amount', money(call.conveyanceCost))
        + (call.materialsUsed ? fact('Parts replaced', call.materialsUsed) : '')
        + (call.missingMaterials ? fact('Parts still missing', call.missingMaterials) : '')
        + (Number(call.ownCashSpent) > 0 ? fact('Own money spent', money(call.ownCashSpent) + (call.ownCashReason ? ' for ' + call.ownCashReason : '')) : '')
        + '</dl>');

      const proof = sec(2, 'Proof', '<p class="lg-sec-help">' + photos.length + ' site photo(s). HM signed report ' + (call.hmSignedSheet ? 'attached.' : 'missing.') + ' Tap a photo to see it large.</p>'
        + '<div class="lg-shots">' + (call.hmSignedSheet ? shot(call.hmSignedSheet, 'HM report') : '') + photos.map((p, i) => shot(p, 'Photo ' + (i + 1))).join('') + '</div>'
        + (!photos.length && !call.hmSignedSheet ? '<p class="lg-none">No photos yet.</p>' : ''));

      const names = Array.from(($('editVisitedBy') || { options: [] }).options).map((o) => '<option value="' + esc(o.value) + '">' + esc(o.textContent) + '</option>').join('');
      const statuses = ['Not Started', 'In Progress', 'Completed', 'Incomplete', 'Cancelled'].map((s) => '<option>' + s + '</option>').join('');
      const ask = [];
      if (!photos.length) ask.push(['Please add the site photos.', 'Ask for site photos']);
      if (!call.hmSignedSheet) ask.push(['Please add the headmaster signed report.', 'Ask for HM report']);
      const manage = sec(3, 'Your actions', '<div class="lg-grid">'
        + '<div class="form-group"><label class="form-label" for="headStatus">Call status</label><select id="headStatus" class="form-control">' + statuses + '</select></div>'
        + '<div class="form-group"><label class="form-label" for="headEngineer">Engineer on this call</label><select id="headEngineer" class="form-control">' + names + '</select></div>'
        + '<div class="form-group lg-wide"><label class="form-label" for="headNote">Note for the engineer</label><textarea id="headNote" class="form-control" rows="2" maxlength="500" placeholder="The engineer sees this when opening the call">' + esc(call.headNote) + '</textarea>'
        + (ask.length ? '<div class="lg-asks">' + ask.map(([text, label]) => '<button type="button" class="btn btn-sm btn-outline" data-ask="' + text + '"><i class="fas fa-flag"></i> ' + label + '</button>').join('') + '</div>' : '')
        + '</div></div>');

      const types = ['TICKETING TOOL TICKET', 'HELPLINE TICKET', 'GOOGLE FORM - AI', 'KS SMART'];
      if (call.category && !types.includes(call.category)) types.push(call.category);
      const details = '<details class="lg-extras lg-sec"><summary>Edit ticket details</summary><div class="lg-grid">'
        + '<div class="form-group lg-wide"><label class="form-label" for="headSchoolName">School name</label><input type="text" id="headSchoolName" class="form-control" value="' + esc(call.schoolName) + '"></div>'
        + '<div class="form-group lg-wide"><label class="form-label" for="headIssue">Problem</label><textarea id="headIssue" class="form-control" rows="2">' + esc(call.issue) + '</textarea></div>'
        + '<div class="form-group"><label class="form-label" for="headCategory">Ticket type</label><select id="headCategory" class="form-control">' + types.map((t) => '<option' + (t === call.category ? ' selected' : '') + '>' + esc(t) + '</option>').join('') + '</select></div>'
        + '<div class="form-group"><label class="form-label" for="headContact">Contact number</label><input type="tel" id="headContact" class="form-control" value="' + esc(call.contactNo) + '"></div>'
        + '</div></details>';

      return summary + done + proof + manage + details
        + '<button type="button" id="headEditVisit" class="btn btn-outline lg-edit-visit" aria-expanded="false"><i class="fas fa-pen"></i> Edit visit entries</button>';
    },

    bind(box) {
      // status and engineer drive the form's own fields, so there is one value of each
      const link = (mine, real) => {
        const a = $(mine), b = $(real);
        a.value = b.value;
        a.addEventListener('change', () => { b.value = a.value; b.dispatchEvent(new Event('change', { bubbles: true })); });
      };
      link('headStatus', 'editStatus');
      link('headEngineer', 'editVisitedBy');
      this.details = this.readDetails();

      box.querySelectorAll('[data-ask]').forEach((btn) => btn.addEventListener('click', () => {
        const note = $('headNote'), text = btn.dataset.ask;
        if (!note.value.includes(text)) note.value = (note.value.trim() ? note.value.trim() + ' ' : '') + text;
        btn.disabled = true;
      }));
      // an HM report saved as a PDF is not a picture: offer it as a file instead
      box.querySelectorAll('.lg-shot img').forEach((img) => img.addEventListener('error', () => {
        const src = img.getAttribute('src') || '';
        if (!/^(blob:|data:application\/pdf)/.test(src)) return;
        img.closest('button').outerHTML = '<a class="btn btn-outline lg-asks-file" href="' + esc(src) + '" download="HM-report.pdf"><i class="fas fa-file-pdf"></i> Open PDF</a>';
      }));
      box.querySelectorAll('[data-view]').forEach((btn) => btn.addEventListener('click', () => {
        const overlay = $('viewHmSheetOverlay'), full = $('viewHmSheetFullImage');
        const label = btn.querySelector('img').alt, title = $('viewHmSheetTitle');
        if (title) title.textContent = label;
        if (overlay && full) { full.src = btn.querySelector('img').src; full.alt = label; overlay.classList.add('active'); }
      }));
      $('headEditVisit').addEventListener('click', (e) => {
        const open = $('editCallForm').classList.toggle('head-editing');
        e.currentTarget.setAttribute('aria-expanded', String(open));
        e.currentTarget.innerHTML = open ? '<i class="fas fa-eye-slash"></i> Hide visit entries' : '<i class="fas fa-pen"></i> Edit visit entries';
      });
    },

    readDetails() {
      const out = {};
      Object.entries(DETAILS).forEach(([id, key]) => { const el = $(id); if (el) out[key] = el.value.trim(); });
      return out;
    },

    strings(data) {
      return Object.fromEntries(Object.entries(data).map(([k, v]) => [k, JSON.stringify(v)]));
    },

    /** From the full form, just what the Head changed since the drawer opened. */
    changes(id, data) {
      const out = {};
      const moved = JSON.stringify(data.distanceKm) !== this.snapshot.distanceKm;
      Object.keys(data).forEach((k) => {
        if (['distanceKm', 'conveyanceCost', 'isManualInput', 'distanceSource'].includes(k)) { if (moved) out[k] = data[k]; }
        else if (JSON.stringify(data[k]) !== this.snapshot[k]) out[k] = data[k];
      });
      const now = this.readDetails();
      Object.keys(now).forEach((k) => { if (now[k] !== this.details[k] && (now[k] || (k !== 'schoolName' && k !== 'issue'))) out[k] = now[k]; });
      return out;
    },

    /** ₹/km for a distance the Head corrects: the ticket's own rate, else that of the engineer on it (never the Head's). */
    rateFor(call) {
      const km = parseFloat(call.distanceKm), cost = parseFloat(call.conveyanceCost);
      if (km > 0 && cost > 0) return cost / km;
      const list = (window.authStore && window.authStore.getAllEngineers && window.authStore.getAllEngineers()) || [];
      const eng = list.find((u) => u.name === call.visitedBy);
      return parseFloat(eng && eng.conveyanceRate) || parseFloat(window.appStore && window.appStore.settings && window.appStore.settings.ratePerKm) || 5;
    }
  };

  window.headReview = review;
})();
