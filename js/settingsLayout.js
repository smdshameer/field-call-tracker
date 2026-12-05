/**
 * App settings laid out like the Windows Settings app: categories on the left, one page at a time on the right
 * (on phones the list first, then the page with a back button). It only rearranges the cards that
 * adminViews.renderSettingsTab() builds; every field stays in the page, so Save still reads them all.
 */
(function () {
  // [key, icon, title, one line, card heading it holds, has fields that need Save]
  const CATS = [
    ['accounts', 'fa-users-gear', 'Engineers and passwords', 'Add, switch off, new password', 'Engineer accounts', false],
    ['signin', 'fa-shield-halved', 'Sign-in security', 'Self-signup, time-out, password length', 'Accounts and login', true],
    ['distance', 'fa-route', 'Distance and travel', 'Rate per km, daily target', 'Distance and travel', true],
    ['contacts', 'fa-address-book', 'Contacts and data', 'Who sees AI and HM numbers', 'Contacts and data', true],
    ['features', 'fa-toggle-on', 'Features for engineers', 'Import, route planner, distances', 'Features for engineers', true],
    ['allocation', 'fa-people-arrows', 'Ticket allocation', 'Shared districts and base locations', 'Ticket allocation', true],
    ['report', 'fa-heading', 'Report heading', 'Company and project name', 'Report heading', true],
    ['photos', 'fa-images', 'Photo storage', 'Google Drive', 'Photo storage', false],
    ['backups', 'fa-clock-rotate-left', 'Backups', 'Back up now, restore tickets', 'Backups', false],
    ['history', 'fa-list', 'Recent changes', 'Who changed which setting', 'Recent changes', false],
  ];

  window.settingsCategory = window.settingsCategory || '';

  window.pickSetting = (key) => {
    window.settingsCategory = key;
    const root = document.querySelector('.lg-settings');
    if (!root) return;
    const shown = key || 'accounts';
    root.classList.toggle('is-open', !!key);
    root.querySelectorAll('.lg-set-nav [data-cat]').forEach((b) => b.setAttribute('aria-current', String(b.dataset.cat === shown)));
    root.querySelectorAll('.lg-set-pane').forEach((p) => { p.hidden = p.dataset.cat !== shown; });
    const save = root.querySelector('.lg-set-save');
    if (save) save.hidden = !CATS.find((c) => c[0] === shown)[5];
    if (window.innerWidth < 768) window.scrollTo(0, 0);
  };

  window.findSetting = (text) => {
    const q = String(text || '').trim().toLowerCase();
    const root = document.querySelector('.lg-settings');
    if (!root) return;
    root.querySelectorAll('.lg-set-nav [data-cat]').forEach((b) => {
      const pane = root.querySelector('.lg-set-pane[data-cat="' + b.dataset.cat + '"]');
      b.hidden = !!q && !(b.textContent + ' ' + (pane ? pane.textContent : '')).toLowerCase().includes(q);
    });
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
    nav.innerHTML = '<input type="search" class="form-control" placeholder="Find a setting" aria-label="Find a setting" oninput="window.findSetting(this.value)">';
    const main = document.createElement('div');
    main.className = 'lg-set-main';
    main.innerHTML = '<button type="button" class="btn btn-outline btn-sm lg-set-back" onclick="window.pickSetting(\'\')"><i class="fas fa-arrow-left"></i> All settings</button>';

    const used = new Set();
    const item = (key, icon, title, line, onclick) => '<button type="button" data-cat="' + key + '" onclick="' + onclick + '"><i class="fas ' + icon + '" aria-hidden="true"></i><span><strong>' + title + '</strong><small>' + line + '</small></span></button>';
    for (const [key, icon, title, line, head] of CATS) {
      const card = cards.find((c) => !used.has(c) && heading(c).startsWith(head));
      if (!card) continue;
      used.add(card);
      nav.insertAdjacentHTML('beforeend', item(key, icon, title, line, "window.pickSetting('" + key + "')"));
      const pane = document.createElement('section');
      pane.className = 'lg-set-pane';
      pane.dataset.cat = key;
      pane.innerHTML = '<h3>' + title + '</h3>' + (key === 'accounts' ? '<button type="button" class="btn btn-primary btn-sm" style="margin-bottom:0.75rem;" onclick="window.adminViews.openAddEngineerModal()"><i class="fas fa-user-plus"></i> Add engineer</button>' : '');
      pane.appendChild(card);
      main.appendChild(pane);
    }
    nav.insertAdjacentHTML('beforeend', item('oem', 'fa-industry', 'OEM handling', 'Our team or the vendor, basic test lists', 'window.openOemRules()'));

    // the Save bar, the "last changed" line and anything not recognised
    const rest = cards.filter((c) => !used.has(c));
    const bar = rest.find((c) => c.querySelector('#adminSettingsStatus'));
    if (bar) { const wrap = document.createElement('div'); wrap.className = 'lg-set-save'; wrap.appendChild(bar); main.appendChild(wrap); }
    rest.filter((c) => c !== bar).forEach((c) => main.appendChild(c));

    root.append(nav, main);
    const out = document.createElement('div');
    out.appendChild(root);
    setTimeout(() => window.pickSetting(window.settingsCategory), 0);
    return out.innerHTML;
  };
})();

// Settings take the whole window (no side menu). Several places switch views, so watch the admin view itself.
(function () {
  const watch = () => {
    const view = document.getElementById('adminMainView');
    if (!view) return;
    const sync = () => document.documentElement.classList.toggle('lg-settings-full', view.style.display !== 'none' && !!view.querySelector('.lg-settings'));
    new MutationObserver(sync).observe(view, { attributes: true, attributeFilter: ['style'], childList: true });
    sync();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watch); else watch();
})();
