/**
 * Layout helpers for the "field ledger" design (css/ledger.css):
 * - phones: a bottom bar with Calls, Map, Add, Route, Menu (thumb reach)
 * - laptops/PCs (1200 px and up): the side menu stays open on the left
 * All buttons call the same functions as the existing top-bar and menu buttons.
 */
(function () {
  const PIN_AT = 1200;

  function openAdd() {
    const b = document.getElementById('topNavAddCallBtn');
    if (b) b.click();
  }
  function scrollToCalls() {
    const t = document.querySelector('#fieldEngineerMainView .table-card') || document.querySelector('.table-card');
    if (t) t.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  }

  function buildBottomBar() {
    if (document.getElementById('ledgerBottomBar')) return;
    const nav = document.createElement('nav');
    nav.id = 'ledgerBottomBar';
    nav.setAttribute('aria-label', 'Main');
    const items = [
      ['lg-calls', 'fa-list-check', 'Calls', scrollToCalls],
      ['lg-map', 'fa-map-location-dot', 'Map', () => window.openTnSchoolGeoDirectory && window.openTnSchoolGeoDirectory()],
      ['lg-add', 'fa-plus', 'Add call', openAdd],
      ['lg-route', 'fa-route', 'Route', () => typeof window.openRoutePlannerModal === 'function' && window.openRoutePlannerModal()],
      ['lg-menu', 'fa-bars', 'Menu', (e) => window.toggleAppSidebar && window.toggleAppSidebar(e)],
    ];
    for (const [cls, icon, label, fn] of items) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = cls;
      b.innerHTML = '<i class="fas ' + icon + '" aria-hidden="true"></i><span>' + label + '</span>';
      b.addEventListener('click', fn);
      nav.appendChild(b);
    }
    document.body.appendChild(nav);
  }

  // switched-off features (App Settings) hide their bottom-bar button too
  function syncFeatures() {
    const root = document.documentElement;
    const hide = (cls, off) => { const b = document.querySelector('#ledgerBottomBar .' + cls); if (b) b.style.visibility = off ? 'hidden' : ''; };
    hide('lg-map', root.classList.contains('feat-off-distanceFinder'));
    hide('lg-route', root.classList.contains('feat-off-routePlanner'));
  }

  function syncPin() {
    const root = document.documentElement;
    const nav = document.getElementById('appMainNavbar');
    if (nav) root.style.setProperty('--lg-nav-h', nav.offsetHeight + 'px');
    const pin = window.innerWidth >= PIN_AT;
    root.classList.toggle('lg-pinned', pin);
    if (pin && typeof window.renderAppSidebar === 'function' && !root.dataset.lgMenu) {
      try { window.renderAppSidebar(); root.dataset.lgMenu = '1'; } catch (e) {}
    }
    if (!pin) delete root.dataset.lgMenu;
  }

  function start() {
    buildBottomBar();
    syncPin();
    syncFeatures();
    window.addEventListener('resize', syncPin);
    window.addEventListener('appsettings:changed', syncFeatures);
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
