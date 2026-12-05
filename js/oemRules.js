/**
 * Who handles each ticket, set by the Reporting Head (settings group "oem"). With no rules everything is "Our team"
 * and nothing on screen changes.
 *   rules[OEM] = 'vendor' (the maker attends) | 'basic' (basic checks, then vendor); anything else = our team
 *   upsBasic   = our team only does basic checks on UPS faults
 *   steps[type] = the company's list for an equipment type (js/checklists.js has the drafts)
 * Ticks are kept on the ticket (ticket.basicChecks = { type, done, by, on }), whoever fixes it.
 * A ticket passed on keeps ticket.vendor = { sentOn, ref, note, checks, by }. Nothing is ever deleted or left out.
 */
(function () {
  const config = () => (window.appSettings && window.appSettings.values && window.appSettings.values.oem) || { rules: {}, upsBasic: false, upsSteps: '', steps: {} };
  const name = (c) => String((c && c.oem) || '').trim().toUpperCase();
  const isHead = () => !!(window.authStore && window.authStore.isReportingHead && window.authStore.isReportingHead());
  const LABELS = { vendor: 'Vendor handles', basic: 'Basic checks only', sent: 'With vendor' };

  const handling = (c) => {
    if (c && c.vendor && c.vendor.sentOn) return 'sent';
    const { rules, upsBasic } = config();
    const rule = (rules || {})[name(c)] || 'team';
    return rule === 'team' && upsBasic && /\bups\b/i.test(String(c.issue || '')) ? 'basic' : rule;
  };

  /** Engineers do not see tickets the maker attends; the head sees everything. */
  const visible = (c) => isHead() || handling(c) !== 'vendor';

  const el = (tag, style, text) => {
    const n = document.createElement(tag);
    if (style) n.style.cssText = style;
    if (text !== undefined) n.textContent = text;
    return n;
  };

  const redraw = () => {
    if (!window.appStore) return;
    if (window.dashboard) window.dashboard.updateDashboard(window.appStore.calls, window.appStore.settings);
    if (window.tracker) window.tracker.render();
  };

  const tag = (c) => {
    const h = handling(c);
    return LABELS[h] ? '<span class="badge lg-vendor-tag">' + LABELS[h] + '</span>' : '';
  };

  /** The list for one equipment type: the head's own, else the draft. */
  const stepsFor = (type) => {
    const { steps, upsSteps } = config();
    const own = String((steps || {})[type] || (type === 'ups' ? upsSteps : '') || '').split('\n').map((x) => x.trim()).filter(Boolean);
    return { list: own.length ? own : window.checklists.draft(type), draft: !own.length };
  };
  const typeOf = (call) => (call.basicChecks && call.basicChecks.type) || window.checklists.detect((call.equipment || '') + ' ' + (call.issue || ''));

  /** The basic tests of one ticket; every tick is saved at once. */
  const checklist = (call, open) => {
    const details = el('details', 'border:1px solid var(--border-color);border-radius:10px;padding:0.5rem 0.75rem;margin-bottom:0.75rem;');
    details.open = open;
    const summary = el('summary', 'cursor:pointer;font-weight:800;min-height:32px;');
    const pick = el('select', 'width:100%;margin:0.4rem 0;');
    pick.className = 'form-control';
    pick.setAttribute('aria-label', 'Equipment');
    window.checklists.types.forEach(({ key, label }) => { const o = el('option', '', label); o.value = key; pick.append(o); });
    pick.value = typeOf(call);
    const list = el('div');
    const done = new Set((call.basicChecks && call.basicChecks.done) || []);
    const draw = () => {
      const { list: steps, draft } = stepsFor(pick.value);
      const count = () => { summary.textContent = 'Basic tests: ' + window.checklists.label(pick.value) + ' (' + steps.filter((x) => done.has(x)).length + ' of ' + steps.length + ' done)'; };
      count();
      list.replaceChildren();
      if (draft) list.append(el('div', 'font-size:0.75rem;color:var(--text-muted);', 'General draft, not yet your company\'s approved list. Outside checks only.'));
      steps.forEach((step) => {
        const label = el('label', 'display:flex;gap:0.6rem;align-items:center;min-height:38px;');
        const tick = el('input', 'flex:0 0 auto;width:20px;height:20px;');
        tick.type = 'checkbox'; tick.checked = done.has(step);
        tick.onchange = () => {
          if (tick.checked) done.add(step); else done.delete(step);
          count();
          window.appStore.updateCall(call.id, { basicChecks: { type: pick.value, done: [...done], on: window.appStore._today(), by: (window.authStore.currentUser && window.authStore.currentUser.name) || '' } });
        };
        label.append(tick, el('span', '', step));
        list.append(label);
      });
    };
    pick.onchange = () => { done.clear(); draw(); };
    draw();
    details.append(summary, pick, list);
    return details;
  };

  /** The boxes at the top of an opened ticket: basic tests, and the vendor. */
  const panel = (call) => {
    const anchor = document.getElementById('headNoteBox');
    if (!anchor) return;
    let box = document.getElementById('oemPanel');
    if (!box) { box = el('div'); box.id = 'oemPanel'; anchor.parentNode.insertBefore(box, anchor); }
    box.replaceChildren();
    const h = handling(call);
    if (h !== 'vendor') box.append(checklist(call, h === 'basic'));
    if (h === 'team') return;

    const card = el('div', 'border:1px solid #e8a317;border-radius:10px;padding:0.75rem;margin-bottom:0.75rem;');
    card.append(el('div', 'font-weight:800;', LABELS[h] + (name(call) ? ' · ' + name(call) : '')));
    const save = (vendor) => { window.appStore.updateCall(call.id, { vendor }); const now = window.appStore.getCallById(call.id); if (now) panel(now); redraw(); };
    const button = (text, primary, onclick) => {
      const b = el('button', 'margin-top:0.5rem;min-height:40px;', text);
      b.type = 'button'; b.className = 'btn ' + (primary ? 'btn-primary' : 'btn-outline'); b.onclick = onclick;
      return b;
    };

    if (h === 'sent') {
      const v = call.vendor;
      const days = Math.max(0, Math.round((new Date(window.appStore._today()) - new Date(v.sentOn)) / 86400000));
      card.append(el('div', '', 'Sent on ' + v.sentOn + ' (' + days + ' day(s) ago)' + (v.by ? ' by ' + v.by : '')));
      if (v.ref) card.append(el('div', '', 'Vendor reference: ' + v.ref));
      if (v.note) card.append(el('div', 'overflow-wrap:anywhere;', 'Note: ' + v.note));
      if ((v.checks || []).length) card.append(el('div', '', 'Checked: ' + v.checks.join('; ')));
      card.append(button('Take back from vendor', false, () => save(null)));
    } else {
      if (h === 'basic') card.append(el('div', 'margin:0.35rem 0;color:var(--text-secondary);', 'Basic tests only, no board-level work. Tick them above.'));
      const field = (label, placeholder) => {
        const input = el('input', 'margin-top:0.4rem;width:100%;');
        input.className = 'form-control'; input.placeholder = placeholder; input.maxLength = 200;
        input.setAttribute('aria-label', label);
        card.append(input);
        return input;
      };
      const ref = field('Vendor reference number', 'Vendor reference number, if any');
      const note = field('Note for the vendor', 'Note: serial number, what is wrong');
      card.append(button('Send to vendor', true, () => {
        const now = window.appStore.getCallById(call.id) || call;
        save({
          sentOn: window.appStore._today(), ref: ref.value.trim(), note: note.value.trim(),
          checks: (now.basicChecks && now.basicChecks.done) || [],
          by: (window.authStore.currentUser && window.authStore.currentUser.name) || '',
        });
      }));
    }
    box.append(card);
  };

  /** Reporting Head: choose who handles each OEM. The editor is a page in App settings and a pop-up from the side menu. */
  const form = ({ done, cancelled } = {}) => {
    const { rules, upsBasic, upsSteps, steps: saved } = config();
    const box = el('div');
    box.append(el('p', 'margin:0 0 10px;color:var(--text-secondary);', 'Applies to all tickets, old and new. Engineers do not see "Vendor" tickets. Nothing is deleted.'));
    const names = [...new Set([...(window.appStore ? window.appStore.calls.map(name) : []), ...Object.keys(rules || {})])].filter(Boolean).sort();
    const picks = names.map((oem) => {
      const row = el('div', 'display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;padding:6px 0;border-top:1px solid var(--border-color);');
      const select = el('select', 'flex:0 1 240px;max-width:100%;');
      select.className = 'form-control';
      select.setAttribute('aria-label', 'Who handles ' + oem);
      [['team', 'Our team'], ['vendor', 'Vendor'], ['basic', 'Basic checks, then vendor']].forEach(([v, t]) => { const o = el('option', '', t); o.value = v; select.append(o); });
      select.value = (rules || {})[oem] || 'team';
      row.append(el('strong', '', oem), select);
      box.append(row);
      return [oem, select];
    });
    if (!names.length) box.append(el('p', '', 'No tickets with an OEM yet.'));

    const label = el('label', 'display:flex;gap:8px;align-items:center;min-height:40px;border-top:1px solid var(--border-color);margin-top:6px;');
    const ups = el('input');
    ups.type = 'checkbox'; ups.checked = !!upsBasic;
    label.append(ups, el('span', 'font-weight:700;', 'UPS faults: our team does basic checks only'));
    const own = { ...(saved || {}) };
    if (!own.ups && upsSteps) own.ups = upsSteps;
    const which = el('select', 'width:100%;margin-top:4px;');
    which.className = 'form-control';
    which.setAttribute('aria-label', 'Equipment list to edit');
    window.checklists.types.forEach(({ key, label: text }) => { const o = el('option', '', text); o.value = key; which.append(o); });
    const steps = el('textarea', 'width:100%;margin-top:4px;');
    steps.className = 'form-control'; steps.rows = 8; steps.maxLength = 1500;
    steps.setAttribute('aria-label', 'Basic test steps, one on each line');
    const show = () => { steps.value = own[which.value] || window.checklists.draft(which.value).join('\n'); };
    steps.oninput = () => {
      const text = steps.value.trim();
      if (text && text !== window.checklists.draft(which.value).join('\n')) own[which.value] = steps.value; else delete own[which.value];
    };
    which.onchange = show;
    show();
    const status = el('div', 'margin-top:6px;color:#b42318;');
    const bar = el('div', 'display:flex;gap:8px;justify-content:flex-end;margin-top:12px;');
    const cancel = el('button', '', 'Cancel');
    cancel.type = 'button'; cancel.className = 'btn btn-outline'; cancel.onclick = () => cancelled();
    const ok = el('button', '', 'Save');
    ok.type = 'button'; ok.className = 'btn btn-primary';
    ok.onclick = async () => {
      ok.disabled = true; status.textContent = '';
      try {
        const chosen = Object.fromEntries(picks.filter(([, s]) => s.value !== 'team').map(([oem, s]) => [oem, s.value]));
        await window.appSettings.save({ oem: { rules: chosen, upsBasic: ups.checked, upsSteps: '', steps: own } });
        redraw();
        ok.disabled = false; status.style.color = '#047857'; status.textContent = 'Saved.';
        if (done) done();
      } catch (e) { status.style.color = '#b42318'; status.textContent = e.message; ok.disabled = false; }
    };
    if (cancelled) bar.append(cancel);
    bar.append(ok);
    box.append(label, el('div', 'font-weight:700;margin-top:10px;', 'Basic test lists (drafts: change them to your company\'s steps)'), which, steps, status, bar);
    return box;
  };

  const open = () => {
    if (!isHead()) return;
    if (document.querySelector('.lg-settings')?.offsetParent) { window.pickSetting('oem'); return; }
    document.getElementById('oemOverlay')?.remove();
    const overlay = el('div', 'position:fixed;inset:0;z-index:10050;background:rgba(14,19,27,.55);display:flex;align-items:flex-start;justify-content:center;padding:16px;overflow:auto;');
    overlay.id = 'oemOverlay';
    const box = el('div', 'background:var(--bg-card);color:var(--text-primary);border-radius:12px;width:min(560px,100%);padding:16px;margin-top:24px;');
    const close = () => overlay.remove();
    box.append(el('h2', 'margin:0 0 4px;font-size:1.15rem;', 'Who handles each OEM'), form({ done: close, cancelled: close }));
    overlay.append(box);
    document.body.append(overlay);
  };

  window.openOemRules = open;
  window.oemRules = { form, stepsFor, typeOf, handling, visible, tag, panel, redraw };
})();
