/**
 * App settings as a grouped list, each row showing how it is set now. Wide screens keep the list beside the
 * open page; phones show the list, then one page with a link back. It only rearranges the cards that
 * adminViews.renderSettingsTab() builds; every field stays in the page, so Save still reads them all.
 */
(function () {
  // [key, icon, title, one line, card heading it holds, has fields that need Save]
  const CATS = [
    ['accounts', 'fa-users-gear', 'Engineers and passwords', 'Add, switch off, new password', 'Engineer accounts', false],
    ['signin', 'fa-shield-halved', 'Sign-in security', 'Self-signup, time-out, password length', 'Accounts and login', true],
    ['distance', 'fa-route', 'Distance and travel', 'Rate per km, daily target', 'Distance and travel', true],
    ['allocation', 'fa-people-arrows', 'Ticket allocation', 'Shared districts and base locations', 'Ticket allocation', true],
    ['features', 'fa-toggle-on', 'Features for engineers', 'Import, route planner, distances', 'Features for engineers', true],
    ['contacts', 'fa-address-book', 'Contacts and data', 'Who sees AI and HM numbers', 'Contacts and data', true],
    ['oem', 'fa-industry', 'OEM handling', 'Our team or the vendor, basic test lists', null, false],
    ['report', 'fa-heading', 'Report heading', 'Company and project name', 'Report heading', true],
    ['photos', 'fa-images', 'Photo storage', 'Where photos are kept', 'Photo storage', false],
    ['backups', 'fa-clock-rotate-left', 'Backups', 'Back up now, restore tickets', 'Backups', false],
    ['history', 'fa-list', 'Recent changes', 'Who changed which setting', 'Recent changes', false],
  ];
  const GROUPS = [['People', ['accounts', 'signin']], ['Daily work', ['distance', 'allocation', 'features', 'contacts', 'oem']], ['System', ['report', 'photos', 'backups', 'history']]];
  const wide = window.matchMedia('(min-width: 900px)');

  window.settingsCategory = window.settingsCategory || '';

  window.pickSetting = (key) => {
    window.settingsCategory = key;
    const root = document.querySelector('.lg-settings');
    if (!root) return;
    const shown = key || (wide.matches ? 'accounts' : '');   // on a wide screen the right-hand side is never empty
    root.classList.toggle('is-open', !!key);
    root.querySelectorAll('.lg-set-pane').forEach((p) => { p.hidden = p.dataset.cat !== shown; });
    root.querySelectorAll('.lg-set-nav [data-cat]').forEach((b) => { if (b.dataset.cat === shown) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
    const save = root.querySelector('.lg-set-save');
    const cat = CATS.find((c) => c[0] === shown);
    if (save) save.hidden = !(cat && cat[5]);
    const oem = shown === 'oem' && root.querySelector('.lg-set-oem');
    if (oem && !oem.firstChild && window.oemRules) oem.appendChild(window.oemRules.form({ done: describe }));
    window.scrollTo(0, 0);
    const main = root.querySelector('.lg-set-main');
    if (main) main.scrollTop = 0;
    describe();
    requestAnimationFrame(fit);
  };
  // wide screens: the list and the page scroll on their own, so both need to know where they start
  const fit = () => {
    const root = document.querySelector('.lg-settings');
    const nav = root && root.querySelector('.lg-set-nav');
    if (nav && nav.offsetParent) root.style.setProperty('--lg-set-top', Math.round(nav.getBoundingClientRect().top + window.scrollY) + 'px');
  };
  window.addEventListener('resize', fit);
  wide.addEventListener('change', () => window.pickSetting(window.settingsCategory));

  /** The second line of each card: how it is set now. Set with textContent (names come from users). */
  const describe = () => {
    const root = document.querySelector('.lg-settings');
    const S = window.appSettings;
    if (!root || !S) return;
    const v = S.values;
    const on = (list) => list.filter(Boolean).length;
    const set = (key, text, warn) => {
      const line = root.querySelector('.lg-set-nav [data-cat="' + key + '"] small');
      if (!line) return;
      if (line.textContent !== text) line.textContent = text;
      line.classList.toggle('is-warn', !!warn);
    };
    const logins = [...root.querySelectorAll('#adminAccountsBody tr')].filter((tr) => tr.cells.length > 1);
    if (logins.length) {
      const off = logins.filter((tr) => /switched off|disabled/i.test(tr.cells[4] ? tr.cells[4].textContent : '')).length;
      set('accounts', (logins.length - off) + ' active' + (off ? ', ' + off + ' switched off' : ''));
    }
    set('signin', v.accounts.allowSignup ? 'Anyone can register' : 'Only you add engineers', v.accounts.allowSignup);
    set('distance', 'Rs ' + v.distance.ratePerKm + ' per km, ' + v.distance.dailyTarget + ' calls a day');
    set('contacts', on([v.contacts.engineersSeeAi, v.contacts.engineersSeeHm]) === 2 ? 'Engineers see AI and HM' : v.contacts.engineersSeeAi ? 'Engineers see AI only' : v.contacts.engineersSeeHm ? 'Engineers see HM only' : 'Hidden from engineers');
    set('features', on([v.features.engineerImport, v.features.routePlanner, v.features.distanceFinder]) + ' of 3 switched on');
    set('allocation', v.allocation.auto ? 'Automatic' : 'By hand in Team plan');
    set('report', v.company.companyName);
    const rules = Object.keys((v.oem && v.oem.rules) || {}).length;
    set('oem', rules || (v.oem && v.oem.upsBasic) ? rules + ' OEM rule' + (rules === 1 ? '' : 's') + (v.oem.upsBasic ? ', UPS basic only' : '') : 'All handled by our team');
    set('history', S.meta.updatedAt ? 'Last change ' + new Date(S.meta.updatedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : 'No changes yet');
  };

  // the account list arrives after the page is drawn
  const followAccounts = () => {
    const body = document.getElementById('adminAccountsBody');
    if (body) new MutationObserver(describe).observe(body, { childList: true });
  };

  window.findSetting = (text) => {
    const q = String(text || '').trim().toLowerCase();
    const root = document.querySelector('.lg-settings');
    if (!root) return;
    root.querySelectorAll('.lg-set-nav [data-cat]').forEach((b) => {
      const pane = root.querySelector('.lg-set-pane[data-cat="' + b.dataset.cat + '"]');
      b.hidden = !!q && !(b.textContent + ' ' + (pane ? pane.textContent : '')).toLowerCase().includes(q);
    });
    root.querySelectorAll('.lg-set-group').forEach((g) => { g.hidden = !g.querySelector('[data-cat]:not([hidden])'); });
  };

  window.findEngineer = (text) => {
    const q = String(text || '').trim().toLowerCase();
    document.querySelectorAll('#adminAccountsBody tr').forEach((tr) => { tr.style.display = !q || tr.textContent.toLowerCase().includes(q) ? '' : 'none'; });
  };

  const dirty = () => { const root = document.querySelector('.lg-settings'); return !!root && root.classList.contains('is-dirty'); };
  const edited = (e) => {
    const t = e.target;
    if (t && /^set[A-Z]/.test(t.id || '') && t.closest('.lg-settings')) t.closest('.lg-settings').classList.add('is-dirty');
  };
  document.addEventListener('input', edited);
  document.addEventListener('change', edited);
  // leaving with unsaved changes asks first
  document.addEventListener('click', (e) => {
    const leaving = e.target.closest && e.target.closest('.admin-blue-banner button, .sidebar-menu-btn, #ledgerBottomBar button');
    if (leaving && dirty() && !window.confirm('Leave without saving your changes?')) { e.preventDefault(); e.stopPropagation(); }
    else if (leaving && dirty()) document.querySelector('.lg-settings').classList.remove('is-dirty');
  }, true);

  window.turnSignupOff = () => {
    window.pickSetting('signin');
    const box = document.getElementById('setSignup');
    if (box) { box.checked = false; box.dispatchEvent(new Event('change', { bubbles: true })); }
  };

  window.settingsLayout = (html) => {
    const source = document.createElement('div');
    source.innerHTML = html;
    const cards = [...(source.firstElementChild || source).children];
    const heading = (node) => (node.querySelector('div') ? node.querySelector('div').textContent.trim() : '');

    const root = document.createElement('div');
    root.className = 'lg-settings';
    const nav = document.createElement('nav');
    nav.className = 'lg-set-nav';
    nav.setAttribute('aria-label', 'Settings');
    nav.innerHTML = '<input type="search" class="form-control" placeholder="Find a setting" aria-label="Find a setting" oninput="window.findSetting(this.value)" onkeydown="if(event.key===\'Enter\'){event.preventDefault(); const b=[...this.parentNode.querySelectorAll(\'[data-cat]\')].find(x=>!x.hidden); if(b) b.click();}">';
    const main = document.createElement('div');
    main.className = 'lg-set-main';
    main.innerHTML = '<button type="button" class="btn btn-outline btn-sm lg-set-back" onclick="window.pickSetting(\'\')"><i class="fas fa-arrow-left"></i> All settings</button>';

    if (window.appSettings && window.appSettings.values.accounts.allowSignup) {
      root.insertAdjacentHTML('beforeend', '<div class="lg-set-alert" role="alert"><i class="fas fa-triangle-exclamation" aria-hidden="true"></i><span><strong>Anyone with the link can create an account.</strong> Turn self-signup off if your engineers already have accounts.</span><button type="button" class="btn btn-sm btn-primary" onclick="window.turnSignupOff()">Turn off</button></div>');
    }
    const used = new Set();
    const item = (key, icon, title, line) => '<button type="button" data-cat="' + key + '" onclick="window.pickSetting(\'' + key + '\')"><i class="fas ' + icon + '" aria-hidden="true"></i><span><strong>' + title + '</strong><small>' + line + '</small></span><i class="fas fa-chevron-right lg-set-chev" aria-hidden="true"></i></button>';
    for (const [group, keys] of GROUPS) {
      let rows = '';
      for (const key of keys) {
        const [, icon, title, line, head] = CATS.find((c) => c[0] === key);
        const card = head && cards.find((c) => !used.has(c) && heading(c).startsWith(head));
        if (head && !card) continue;
        rows += item(key, icon, title, line);
        const pane = document.createElement('section');
        pane.className = 'lg-set-pane';
        pane.dataset.cat = key;
        pane.innerHTML = '<header class="lg-set-head"><h3>' + title + '</h3></header>';
        if (!card) {
          pane.insertAdjacentHTML('beforeend', '<div class="lg-set-card lg-set-oem"></div>');
        } else {
          used.add(card);
          // the card's own heading becomes the page heading: its explanation under the title, its buttons below
          const top = card.firstElementChild;
          const [, intro, extra] = top.children;
          if (intro) pane.firstElementChild.appendChild(intro);
          top.remove();
          card.classList.add('lg-set-card');
          if (key === 'accounts') {
            pane.insertAdjacentHTML('beforeend', '<div class="lg-set-tools"><input type="search" class="form-control lg-set-find" placeholder="Search name, ID or district" aria-label="Search engineers" oninput="window.findEngineer(this.value)"><button type="button" class="btn btn-primary btn-sm" onclick="window.adminViews.openAddEngineerModal()"><i class="fas fa-user-plus"></i> Add engineer</button></div>');
          }
          pane.appendChild(card);
          if (extra) { extra.className = 'lg-set-extra'; extra.removeAttribute('style'); pane.appendChild(extra); }
        }
        main.appendChild(pane);
      }
      if (rows) nav.insertAdjacentHTML('beforeend', '<div class="lg-set-group"><h4>' + group + '</h4><div>' + rows + '</div></div>');
    }

    // the Save bar, the "last changed" line and anything not recognised
    const rest = cards.filter((c) => !used.has(c));
    const bar = rest.find((c) => c.querySelector('#adminSettingsStatus'));
    if (bar) { const wrap = document.createElement('div'); wrap.className = 'lg-set-save'; wrap.insertAdjacentHTML('beforeend', '<div class="lg-set-unsaved">You have changes that are not saved yet.</div>'); wrap.appendChild(bar); main.appendChild(wrap); }
    rest.filter((c) => c !== bar).forEach((c) => main.appendChild(c));

    root.append(nav, main);
    const out = document.createElement('div');
    out.appendChild(root);
    setTimeout(() => { window.pickSetting(window.settingsCategory); followAccounts(); }, 0);
    return out.innerHTML;
  };
})();

// Settings take the whole window (no side menu). Several places switch views, so watch the admin view itself.
(function () {
  const watch = () => {
    const view = document.getElementById('adminMainView');
    if (!view) return;
    const sync = () => {
      const inside = view.style.display !== 'none' && !!view.querySelector('.lg-settings');
      document.documentElement.classList.toggle('lg-settings-full', inside);
      if (!inside) window.settingsCategory = '';
    };
    new MutationObserver(sync).observe(view, { attributes: true, attributeFilter: ['style'], childList: true });
    sync();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watch); else watch();
})();

// Top bar on PCs: the avatar with the first word of the name ("Admin", not "Admin (Reporting Head)"); the full name on hover.
(function () {
  const shorten = () => {
    const name = document.getElementById('userNameDisplay');
    if (!name) return;
    const full = name.textContent.trim();
    const short = full.replace(/\(.*?\)/g, '').trim().split(/\s+/)[0] || full;
    if (name.dataset.short !== short) name.dataset.short = short;
    const bar = document.getElementById('userProfileBar');
    if (bar && bar.title !== full) bar.title = full;
  };
  const watch = () => {
    const name = document.getElementById('userNameDisplay');
    if (!name) return;
    new MutationObserver(shorten).observe(name, { childList: true, characterData: true, subtree: true });
    shorten();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watch); else watch();
})();
