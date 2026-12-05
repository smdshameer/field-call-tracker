/**
 * App settings set by the Reporting Head (distance and travel, contact access, features on/off).
 * Loaded from /api/settings after login. The Reporting Head always sees everything; the switches
 * apply to field engineers. Data rules (who may read contacts) are enforced on the server as well.
 */
(function () {
  const DEFAULTS = {
    distance: { roadFactor: 1.35, ratePerKm: 5, dailyTarget: 3 },
    contacts: { engineersSeeAi: true, engineersSeeHm: true, engineersCanReport: true, engineersCanEdit: true, engineersOtherDistricts: false },
    features: { routePlanner: true, distanceFinder: true, aiContacts: true, hmContacts: true, engineerImport: false },
    accounts: { allowSignup: false, sessionMinutes: 30, tokenHours: 8, minPasswordLength: 8, maxFailedLogins: 10 },
    oem: { rules: {}, upsBasic: false, upsSteps: '', steps: {} },
    allocation: { auto: true },
    company: { companyName: 'KS Smart Solutions', projectName: 'Tamil Nadu School Project' },
  };
  const clone = (o) => JSON.parse(JSON.stringify(o));

  class AppSettings {
    constructor() {
      this.values = clone(DEFAULTS);
      this.defaults = clone(DEFAULTS);
      this.meta = { updatedAt: null, updatedBy: null, history: [] };
      this.loaded = false;
      this._lastLoad = 0;
      this._css();
      window.addEventListener('focus', () => { if (document.body.classList.contains('auth-active')) this.loadPublic(); if (Date.now() - this._lastLoad > 60000) this.load(); });
      this.pub = { allowSignup: false, minPasswordLength: 8 };
      setTimeout(() => this.load(), 0);   // page reload with a saved session
      this.loadPublic();
    }

    _css() {
      if (document.getElementById('appSettingsCss')) return;
      const st = document.createElement('style');
      st.id = 'appSettingsCss';
      // the menu styles in ledger.css force display:flex with two ids, so these rules must weigh more or the item stays visible
      const OVER = ':not(#_):not(#_):not(#_)';
      st.textContent =
        'html.feat-off-routePlanner #topNavRouteBtn' + OVER + ', html.feat-off-routePlanner #routePlannerBtn' + OVER + ', html.feat-off-routePlanner [onclick*="openRoutePlannerModal"]' + OVER + '{display:none!important}' +
        'html.rep-off [onclick*="\'hm-report\'"], html.rep-off [onclick*="\'gps-report\'"], html.rep-off [onclick*="\'report\'"], html.rep-off [onclick*="reportNoAi"]{display:none!important}' +
        'html.signup-off .auth-signup-btn, html.signup-off .auth-signup-divider, html.signup-off [onclick*="openFbSignupModal"]{display:none!important}' +
        'html.feat-off-engineerImport #importCallsBtn' + OVER + ', html.feat-off-engineerImport [onclick*="importModalOverlay"]' + OVER + ', html.feat-off-engineerImport #importModalOverlay' + OVER + '{display:none!important}' +
        'html.feat-off-distanceFinder #topNavGeoBtn' + OVER + ', html.feat-off-distanceFinder #geoDirectoryBtn' + OVER + ', html.feat-off-distanceFinder [onclick*="openTnSchoolGeoDirectory"]' + OVER + '{display:none!important}';
      document.head.appendChild(st);
    }

    /** Back to the standard values (used on logout so one user's switches never leak to the next). */
    clearLocal() {
      this.values = clone(DEFAULTS); this.loaded = false;
      const root = document.documentElement;
      for (const f of Object.keys(DEFAULTS.features)) root.classList.remove('feat-off-' + f);
      root.classList.remove('rep-off');
      this.loadPublic();   // the login screen shows again: ask whether signup is allowed
    }

    /** What the login screen needs before anyone is signed in: is self-signup allowed? */
    async loadPublic() {
      try {
        const res = await fetch('/api/public-settings', { cache: 'no-store' });
        const data = await res.json();
        if (res.ok && data.success) { this.pub = data; document.documentElement.classList.toggle('signup-off', !data.allowSignup); }
      } catch (e) { /* offline: keep the signup button hidden */ document.documentElement.classList.add('signup-off'); }
    }

    /** Idle time before sign-out, in milliseconds. */
    sessionMs() { return (this.values.accounts.sessionMinutes || 30) * 60000; }
    minPassword() { return (this.loaded ? this.values.accounts.minPasswordLength : this.pub.minPasswordLength) || 8; }

    isHead() { return !!(window.authStore && window.authStore.isReportingHead()); }

    /** A feature is on for the Reporting Head always, for engineers when the switch is on. */
    featureOn(name) { return this.isHead() || !!this.values.features[name]; }

    /** May this user read AI ('ai') or HM ('hm') contacts? */
    contactsOn(kind) {
      if (this.isHead()) return true;
      return kind === 'hm'
        ? !!(this.values.contacts.engineersSeeHm && this.values.features.hmContacts)
        : !!(this.values.contacts.engineersSeeAi && this.values.features.aiContacts);
    }

    canEdit() { return this.isHead() || !!this.values.contacts.engineersCanEdit; }
    canReport() { return this.isHead() || !!this.values.contacts.engineersCanReport; }
    roadFactor() { return this.values.distance.roadFactor; }

    /** Daily call target: the engineer's own setting wins, else the Reporting Head's default. */
    dailyTarget(user) {
      const own = user && user.dailyTargetGoal ? Number(user.dailyTargetGoal) : 0;
      return own > 0 ? own : this.values.distance.dailyTarget;
    }

    async load() {
      if (!window.authStore || !window.authStore.getToken()) return false;
      try {
        const res = await window.authStore.authFetch('/api/settings', { cache: 'no-store' });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.values) return false;
        this._take(data);
        return true;
      } catch (e) { return false; }
    }

    _take(data) {
      this.values = data.values;
      if (data.defaults) this.defaults = data.defaults;
      this.meta = { updatedAt: data.updatedAt, updatedBy: data.updatedBy, history: data.history || this.meta.history || [] };
      this.loaded = true;
      this._lastLoad = Date.now();
      this.apply();
      if (window.oemRules) window.oemRules.redraw();
    }

    /** Reporting Head: save a partial change, e.g. { distance: { roadFactor: 1.5 } }. */
    async save(change) { return this._post({ change }); }
    async reset() { return this._post({ reset: true }); }

    async _post(body) {
      const res = await window.authStore.authFetch('/api/settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.success === false) throw new Error(data.error || 'Could not save the settings');
      this._take({ ...data, defaults: this.defaults });
      return data;
    }

    /** Puts the settings to work: hides switched-off features, sets the default rate, refreshes the screens. */
    apply() {
      const root = document.documentElement;
      for (const f of Object.keys(DEFAULTS.features)) root.classList.toggle('feat-off-' + f, !this.featureOn(f));
      root.classList.toggle('rep-off', !this.canReport());
      if (window.authStore && window.authStore.currentUser) window.authStore.touchSession();   // idle timeout follows the new setting at once
      // default conveyance rate for engineers who have no personal rate
      const store = window.appStore;
      const user = window.authStore && window.authStore.currentUser;
      if (store && store.settings && !(user && parseFloat(user.conveyanceRate) > 0)) {
        store.settings.ratePerKm = this.values.distance.ratePerKm;
        if (typeof store.enrichCalls === 'function') { store.enrichCalls(); if (typeof store.notify === 'function') store.notify(); }
      }
      if (typeof window.dispatchEvent === 'function') window.dispatchEvent(new CustomEvent('appsettings:changed'));
    }
  }

  window.appSettings = new AppSettings();
})();
