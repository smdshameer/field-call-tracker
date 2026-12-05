/**
 * Layout helpers for the "field ledger" design (css/ledger.css):
 * - phones: a bottom bar that differs for engineers and the Reporting Head; the logo goes back to the calls, the menu is at the top left
 * - laptops/PCs (1200 px and up): the side menu stays open on the left
 * All buttons call the same functions as the existing top-bar and menu buttons.
 */
(function () {
  const PIN_AT = 1200;

  function openAdd() {
    const b = document.getElementById('topNavAddCallBtn');
    if (b) b.click();
  }
  // the company logo is the way back to the calls (the bottom bar has no Calls button)
  function showCalls() {
    if (typeof window.showMainCallsDashboard === 'function') window.showMainCallsDashboard();
    window.scrollTo(0, 0);
  }

  const isHead = () => !!(window.authStore && window.authStore.isReportingHead && window.authStore.isReportingHead());
  const call = (name) => () => { if (typeof window[name] === 'function') window[name](); };

  /** Ask before making the Excel file; engineers can also share the day's text on WhatsApp. */
  function askReport() {
    document.getElementById('lgReportAsk')?.remove();
    const head = isHead();
    const overlay = document.createElement('div');
    overlay.id = 'lgReportAsk';
    overlay.innerHTML = '<div role="dialog" aria-modal="true" aria-labelledby="lgReportTitle">'
      + '<h2 id="lgReportTitle">' + (head ? 'Download the Excel report?' : 'Download your daily report?') + '</h2>'
      + '<p>' + (head ? 'An Excel file of all call records will be saved to this device.' : 'An Excel file of your calls will be saved to this device.') + '</p>'
      + '<button type="button" class="btn btn-primary" data-do="download"><i class="fas fa-file-excel" aria-hidden="true"></i> Yes, download</button>'
      + (head ? '' : '<button type="button" class="btn btn-outline" data-do="share"><i class="fab fa-whatsapp" aria-hidden="true"></i> Share as WhatsApp text</button>')
      + '<button type="button" class="btn btn-outline" data-do="cancel">Cancel</button></div>';
    overlay.addEventListener('click', async (e) => {
      const button = e.target.closest('button');
      if (!button) { if (e.target === overlay) overlay.remove(); return; }
      if (button.dataset.do === 'download') {
        button.disabled = true;
        button.textContent = 'Preparing the file...';
        try { await window.exportDailyCallsExcel(); } finally { overlay.remove(); }
        return;
      }
      overlay.remove();
      if (button.dataset.do === 'share') window.openShareModal();
    });
    overlay.addEventListener('keydown', (e) => { if (e.key === 'Escape') overlay.remove(); });
    document.body.appendChild(overlay);
    overlay.querySelector('button').focus();
  }

  // [class, icon, label, action]; "Add call" stays in the middle for everyone
  const ADD = ['lg-add', 'fa-plus', 'Add call', openAdd];
  const CONTACTS = ['lg-contacts', 'fa-address-book', 'Contacts', call('openHmContacts')];
  const BARS = {
    engineer: [CONTACTS,
      ['lg-map', 'fa-map-location-dot', 'Map search', call('openTnSchoolGeoDirectory')],
      ADD,
      ['lg-route', 'fa-route', 'Route', call('openRoutePlannerModal')],
      ['lg-report', 'fa-paper-plane', 'Daily report', askReport]],
    head: [CONTACTS,
      ['lg-search', 'fa-magnifying-glass', 'Search', () => window.adminViews && window.adminViews.showSection('search')],
      ADD,
      ['lg-team', 'fa-people-arrows', 'Team plan', call('openTeamPlan')],
      ['lg-report', 'fa-file-excel', 'Excel report', askReport]],
  };

  function buildBottomBar() {
    if (document.getElementById('ledgerBottomBar')) return;
    const nav = document.createElement('nav');
    nav.id = 'ledgerBottomBar';
    nav.setAttribute('aria-label', 'Main');
    document.body.appendChild(nav);
    // signing in or out changes the body class: the buttons depend on who is signed in
    new MutationObserver(drawBar).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    drawBar();
    const brand = document.querySelector('.navbar .brand-wrapper');
    if (brand) brand.addEventListener('click', (e) => { if (!e.target.closest('button, #userDistrictBadge')) showCalls(); });
  }

  function drawBar() {
    const nav = document.getElementById('ledgerBottomBar');
    const role = isHead() ? 'head' : 'engineer';
    if (!nav || nav.dataset.role === role) return;
    nav.dataset.role = role;
    nav.replaceChildren();
    for (const [cls, icon, label, fn] of BARS[role]) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = cls;
      b.innerHTML = '<i class="fas ' + icon + '" aria-hidden="true"></i><span>' + label + '</span>';
      b.addEventListener('click', fn);
      nav.appendChild(b);
    }
    syncFeatures();
  }

  // switched-off features (App Settings) hide their bottom-bar button too
  function syncFeatures() {
    const root = document.documentElement;
    const hide = (cls, off) => { const b = document.querySelector('#ledgerBottomBar .' + cls); if (b) b.style.visibility = off ? 'hidden' : ''; };
    hide('lg-map', root.classList.contains('feat-off-distanceFinder'));
    hide('lg-route', root.classList.contains('feat-off-routePlanner'));
    hide('lg-contacts', !!(window.appSettings && !window.appSettings.contactsOn('hm')));
  }

  // ---- the side menu: a "Menu" header with a close button; on wide screens it can be hidden and shown ----
  const HIDE_KEY = 'KSSMART_MENU_HIDDEN';
  const pinned = () => document.documentElement.classList.contains('lg-pinned');
  function setHidden(on) {
    document.documentElement.classList.toggle('lg-menu-hidden', on);
    try { localStorage.setItem(HIDE_KEY, on ? '1' : ''); } catch (e) {}
    const b = document.getElementById('lgMenuClose');
    if (b) b.setAttribute('aria-label', pinned() ? 'Hide menu' : 'Close menu');
  }
  function buildMenuHead() {
    const drawer = document.querySelector('#appSidebarOverlay .sidebar-drawer');
    if (!drawer || document.getElementById('lgMenuHead')) return;
    const head = document.createElement('div');
    head.id = 'lgMenuHead';
    head.setAttribute('aria-label', 'Menu');
    head.innerHTML = '<button type="button" id="lgMenuClose" aria-label="Close menu" title="Close menu"><i class="fas fa-xmark" aria-hidden="true"></i></button>';
    const card = drawer.querySelector('.sidebar-user-card');   // the close button sits inside the name panel so it stays with it
    (card || drawer).insertBefore(head, (card || drawer).firstChild);
    head.querySelector('button').addEventListener('click', (e) => {
      e.stopPropagation();
      if (pinned()) setHidden(true);
      else if (window.closeAppSidebar) window.closeAppSidebar();
    });
  }
  // ---- scroll buttons: shown only when the menu is longer than the screen ----
  function buildScrollButtons() {
    const drawer = document.querySelector('#appSidebarOverlay .sidebar-drawer');
    if (!drawer || document.getElementById('lgMenuDown')) return;
    const mk = (id, cls, icon, label, dir) => {
      const w = document.createElement('div'); w.className = 'lg-scrollwrap ' + cls;
      w.innerHTML = '<button type="button" id="' + id + '" aria-label="' + label + '" title="' + label + '"><i class="fas ' + icon + '" aria-hidden="true"></i></button>';
      w.firstChild.addEventListener('click', (e) => { e.stopPropagation(); drawer.scrollBy({ top: dir * Math.max(120, drawer.clientHeight * 0.7), behavior: 'smooth' }); });
      return w;
    };
    drawer.insertBefore(mk('lgMenuUp', 'up', 'fa-chevron-up', 'Scroll up', -1), drawer.firstChild.nextSibling || null);
    drawer.appendChild(mk('lgMenuDown', 'down', 'fa-chevron-down', 'Scroll down', 1));
    const sync = () => {
      const more = drawer.scrollHeight - drawer.clientHeight > 6;
      const up = document.getElementById('lgMenuUp'), dn = document.getElementById('lgMenuDown');
      if (up) up.parentNode.classList.toggle('show', more && drawer.scrollTop > 6);
      if (dn) dn.parentNode.classList.toggle('show', more && drawer.scrollTop + drawer.clientHeight < drawer.scrollHeight - 6);
    };
    drawer.addEventListener('scroll', sync, { passive: true });
    window.addEventListener('resize', sync);
    new MutationObserver(sync).observe(drawer, { childList: true, subtree: true });
    new MutationObserver(sync).observe(document.getElementById('appSidebarOverlay'), { attributes: true, attributeFilter: ['class'] });
    setTimeout(sync, 300); window.lgMenuSync = sync;
  }
  function wrapToggle() {
    const orig = window.toggleAppSidebar;
    if (typeof orig !== 'function' || orig._lg) return;
    // on wide screens the menu button shows / hides the pinned menu instead of sliding a drawer
    window.toggleAppSidebar = function (e) {
      if (pinned()) { if (e && e.stopPropagation) e.stopPropagation(); setHidden(!document.documentElement.classList.contains('lg-menu-hidden')); return; }
      return orig.apply(this, arguments);
    };
    window.toggleAppSidebar._lg = true;
  }

  // ---- "you are here" in the side menu ----
  let current = 'dashboard';
  window.lgMarkNav = function () {
    document.querySelectorAll('#appSidebarMenuList .sidebar-menu-btn[data-nav]').forEach((b) => {
      if (b.dataset.nav === current) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
  };
  function wrapNav() {
    const dash = window.showMainCallsDashboard;
    if (typeof dash === 'function' && !dash._lg) {
      window.showMainCallsDashboard = function () { current = 'dashboard'; window.lgMarkNav(); return dash.apply(this, arguments); };
      window.showMainCallsDashboard._lg = true;
    }
    const av = window.adminViews;
    if (av && typeof av.showSection === 'function' && !av.showSection._lg) {
      const show = av.showSection;
      av.showSection = function (name) { current = name; window.lgMarkNav(); return show.apply(this, arguments); };
      av.showSection._lg = true;
    }
    window.lgMarkNav();
  }

  // ---- KPI cards are filters: say so, and show which one is on ----
  const KPI = { kpiCardTotal: 'ALL', kpiCardCompleted: 'Completed', kpiCardInProgress: 'In Progress', kpiCardNotStarted: 'Not Started' };
  window.lgSyncKpi = function () {
    const sel = document.getElementById('statusFilter');
    const on = sel ? sel.value : 'ALL';
    for (const id in KPI) {
      const c = document.getElementById(id);
      if (!c) continue;
      if (!c.hasAttribute('role')) {
        c.setAttribute('role', 'button'); c.tabIndex = 0;
        c.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); c.click(); } });
      }
      c.setAttribute('aria-pressed', String(on === KPI[id]));
    }
  };

  // ---- tables on the Reporting Head pages become cards on phones: each cell carries its column name ----
  let labelTimer = 0;
  function labelTables() {
    document.querySelectorAll('#adminMainView table').forEach((t) => {
      const heads = [...t.querySelectorAll('thead th')].map((h) => h.textContent.replace(/\s+/g, ' ').trim());
      if (!heads.length) return;
      t.classList.add('lg-cards');
      if (heads.includes('Rank')) t.classList.add('lg-perf');
      t.querySelectorAll('tbody tr').forEach((tr) => {
        if (tr.dataset.lgDone === String(tr.children.length)) return;
        tr.dataset.lgDone = String(tr.children.length);
        if ([...tr.children].some((td) => td.colSpan > 1)) { tr.classList.add('lg-note'); return; }
        [...tr.children].forEach((td, i) => { if (heads[i]) td.setAttribute('data-label', heads[i]); });
      });
    });
  }
  function watchTables() {
    const root = document.getElementById('adminMainView');
    if (!root) return;
    new MutationObserver(() => { clearTimeout(labelTimer); labelTimer = setTimeout(labelTables, 0); }).observe(root, { childList: true, subtree: true });
    labelTables();
  }

  // ---- the ticket list fills what is left under the filters: scroll the page until the filters reach the top bar, then only the tickets scroll ----
  function sizeTicketList() {
    const view = document.getElementById('fieldEngineerMainView');
    const tr = view && view.querySelector('.table-card .table-responsive');
    const f = view && view.querySelector('.filter-card');
    const nav = document.getElementById('appMainNavbar');
    if (!tr || !f || !nav || !view.offsetHeight) return;
    if (window.innerWidth < 768) return;   // phones: the tickets are part of the page, no box to size
    const card = tr.closest('.table-card');
    const head = card && card.querySelector('.table-header-bar');
    const gap = parseFloat(getComputedStyle(view).rowGap) || 16;
    const below = document.documentElement.scrollHeight - (tr.getBoundingClientRect().bottom + window.scrollY);   // padding, bottom bar, anything under the list
    const h = window.innerHeight - nav.offsetHeight - 8 - f.offsetHeight - gap - (head ? head.offsetHeight : 0) - below - 2;
    const v = Math.max(220, Math.round(h)) + 'px';
    if (document.documentElement.style.getPropertyValue('--lg-list-h') !== v) document.documentElement.style.setProperty('--lg-list-h', v);
  }
  // phones: the charts fold into one button above the filters, so the ticket list is the last thing on the page
  function buildChartsToggle() {
    const grid = document.querySelector('#fieldEngineerMainView .dashboard-overview-grid');
    if (!grid || document.getElementById('lgChartsToggle')) return;
    const b = document.createElement('button');
    b.type = 'button'; b.id = 'lgChartsToggle'; b.setAttribute('aria-expanded', 'false');
    b.innerHTML = '<span><i class="fas fa-chart-pie" aria-hidden="true"></i> Charts and summary</span><i class="fas fa-chevron-down" aria-hidden="true"></i>';
    b.addEventListener('click', () => {
      const view = document.getElementById('fieldEngineerMainView');
      const open = view.classList.toggle('lg-charts-open');
      b.setAttribute('aria-expanded', String(open));
      setTimeout(sizeTicketList, 30);
    });
    grid.parentNode.insertBefore(b, grid);
  }

  // phones: the search box and one filter button stay at the top while you scroll; the four drop-downs open under the button
  function buildFilterToggle() {
    const row = document.querySelector('#fieldEngineerMainView .filter-card .filter-row');
    if (!row || document.getElementById('lgFilterBtn')) return;
    const card = row.closest('.filter-card');
    const b = document.createElement('button');
    b.type = 'button'; b.id = 'lgFilterBtn'; b.setAttribute('aria-expanded', 'false'); b.setAttribute('aria-label', 'Filters');
    b.innerHTML = '<i class="fas fa-sliders" aria-hidden="true"></i><span id="lgFilterCount" hidden>0</span>';
    const sb = row.querySelector('.search-box');
    if (sb) sb.after(b); else row.prepend(b);
    b.addEventListener('click', () => { const open = card.classList.toggle('lg-filters-open'); b.setAttribute('aria-expanded', String(open)); });
    const count = () => {
      const t = window.tracker || {};
      const n = ['filterDistrict', 'filterBlock', 'filterStatus', 'filterCategory', 'filterOwner', 'filterZone'].filter((k) => t[k] && t[k] !== 'ALL').length;
      const c = document.getElementById('lgFilterCount');
      if (c) { if (c.textContent !== String(n)) c.textContent = n; if (c.hidden !== !n) c.hidden = !n; }
      if (b.classList.contains('has-filters') !== (n > 0)) b.classList.toggle('has-filters', n > 0);
    };
    card.addEventListener('change', () => setTimeout(count, 50));
    card.addEventListener('click', () => setTimeout(count, 80));
    setInterval(() => { if (!document.hidden) count(); }, 2500);   // also follows filters set by the KPI cards and the bell
    count();
  }

  function watchTicketList() {
    let t = 0;
    const run = () => { clearTimeout(t); t = setTimeout(sizeTicketList, 30); };
    window.addEventListener('resize', run, { passive: true });
    window.addEventListener('load', run);
    const f = document.querySelector('#fieldEngineerMainView .filter-card');
    if (f) { new MutationObserver(run).observe(f, { attributes: true, childList: true, subtree: true }); if (window.ResizeObserver) new ResizeObserver(run).observe(f); }
    run();
    // wheel and touch over the list scroll the PAGE first, until the filters have reached the top (laptops and tablets only:
    // on phones the list is part of the page and these non-passive listeners would make every scroll wait for JavaScript)
    if (window.matchMedia && window.matchMedia('(min-width: 768px)').matches) {
      const atEnd = () => window.scrollY >= document.documentElement.scrollHeight - window.innerHeight - 2;
      document.addEventListener('wheel', (e) => {
        const list = e.target.closest && e.target.closest('#fieldEngineerMainView .table-responsive');
        if (e.ctrlKey || !list || !e.deltaY || window.innerWidth < 768) return;
        if (e.deltaY > 0) {
          if (!atEnd()) { window.scrollBy(0, e.deltaY); e.preventDefault(); }          // down: the page first, then the list
        } else if (list.scrollTop <= 0 && window.scrollY > 0) {
          window.scrollBy(0, e.deltaY); e.preventDefault();                                // up: the list first, then the page (from anywhere over the list)
        }
      }, { passive: false });
      let y0 = 0;
      document.addEventListener('touchstart', (e) => { y0 = e.touches[0].clientY; }, { passive: true });
      document.addEventListener('touchmove', (e) => {
        const list = e.target.closest && e.target.closest('#fieldEngineerMainView .table-responsive');
        if (!list || window.innerWidth < 768) return;   // phones: the tickets are part of the page, the page scrolls normally
        const dy = y0 - e.touches[0].clientY;
        if (dy > 0 && !atEnd() && e.cancelable) { window.scrollBy(0, dy); y0 = e.touches[0].clientY; e.preventDefault(); }
        else if (dy < 0 && list.scrollTop <= 0 && window.scrollY > 0 && e.cancelable) { window.scrollBy(0, dy); y0 = e.touches[0].clientY; e.preventDefault(); }
      }, { passive: false });
    }
  }

  function syncPin() {
    const root = document.documentElement;
    const nav = document.getElementById('appMainNavbar');
    if (nav) { const v = nav.offsetHeight + 'px'; if (root.style.getPropertyValue('--lg-nav-h') !== v) root.style.setProperty('--lg-nav-h', v); }
    const pin = window.innerWidth >= PIN_AT;
    root.classList.toggle('lg-pinned', pin);
    if (pin && typeof window.renderAppSidebar === 'function' && !root.dataset.lgMenu) {
      try { window.renderAppSidebar(); root.dataset.lgMenu = '1'; } catch (e) {}
    }
    if (!pin) delete root.dataset.lgMenu;
  }

  function start() {
    buildBottomBar();
    buildMenuHead();
    buildScrollButtons();
    watchTables();
    wrapToggle();
    try { if (localStorage.getItem(HIDE_KEY) === '1') document.documentElement.classList.add('lg-menu-hidden'); } catch (e) {}
    syncPin();
    syncFeatures();
    wrapNav();
    buildChartsToggle();
    buildFilterToggle();
    watchTicketList();
    window.lgSyncKpi();
    const sf = document.getElementById('statusFilter');
    if (sf) sf.addEventListener('change', window.lgSyncKpi);
    document.addEventListener('click', () => setTimeout(window.lgSyncKpi, 0));   // card taps and "Clear filters"
    let pinT = 0;
    window.addEventListener('resize', () => { cancelAnimationFrame(pinT); pinT = requestAnimationFrame(syncPin); }, { passive: true });
    window.addEventListener('appsettings:changed', () => { syncFeatures(); if (typeof window.renderAppSidebar === 'function') window.renderAppSidebar(); });
    new MutationObserver(syncFeatures).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    // the menu's contents depend on who is signed in: redraw it after sign-in
    const origShow = window.hideAuthPageAndShowDashboard;
    if (typeof origShow === 'function' && !origShow._lg) {
      window.hideAuthPageAndShowDashboard = function () { const r = origShow.apply(this, arguments); delete document.documentElement.dataset.lgMenu; setTimeout(syncPin, 0); return r; };
      window.hideAuthPageAndShowDashboard._lg = true;
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
