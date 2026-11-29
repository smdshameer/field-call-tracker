/**
 * KS Smart Solutions - Authentication (server-side)
 * Login, signup, OTP reset and sessions are verified by the Worker (/api/login etc).
 * The browser only holds a signed token; no passwords or user database are stored locally.
 */

const TAMILNADU_DISTRICTS = [
  "Ariyalur", "Chengalpattu", "Chennai", "Coimbatore", "Cuddalore",
  "Dharmapuri", "Dindigul", "Erode", "Kallakurichi", "Kanchipuram",
  "Kanyakumari", "Karur", "Krishnagiri", "Madurai", "Mayiladuthurai",
  "Nagapattinam", "Namakkal", "Nilgiris", "Perambalur", "Pudukkottai",
  "Ramanathapuram", "Ranipet", "Salem", "Sivaganga", "Tenkasi",
  "Thanjavur", "Theni", "Thoothukudi", "Tiruchirappalli", "Tirunelveli",
  "Tirupathur", "Tiruppur", "Tiruvallur", "Tiruvannamalai", "Tiruvarur",
  "Vellore", "Viluppuram", "Virudhunagar"
];

const SESSION_EXPIRY_MS = 30 * 60 * 1000; // 30 minutes inactivity timeout
const SESSION_STORAGE_KEY = 'KSSMART_ACTIVE_SESSION_V5';
const LEGACY_KEYS = [
  'KSSMART_USERS_V1', 'KSSMART_USERS_V2', 'KSSMART_USERS_V3',
  'KSSMART_SESSION_V1', 'KSSMART_SESSION_V2', 'KSSMART_SESSION_V3', 'KSSMART_ACTIVE_SESSION_V4'
];
const CALL_CACHE_KEYS = ['KSSMART_CENTRAL_CACHED_CALLS', 'NAGAPATTINAM_FIELD_CALLS_V1', 'KSSMART_CENTRAL_DB_VERSION'];

class AuthStore {
  constructor() {
    this.users = [];          // populated for REPORTING_HEAD only (via refreshUsers)
    this.currentUser = null;
    this.sessionData = null;
    this.token = null;
    this._resetIdentifier = null;
    this._heartbeatInterval = null;
    this.init();
  }

  init() {
    // Purge the old client-side user database / plaintext passwords and legacy sessions
    try { LEGACY_KEYS.forEach(k => { localStorage.removeItem(k); sessionStorage.removeItem(k); }); } catch (e) {}

    this.currentUser = null;
    this.sessionData = null;
    this.token = null;

    let raw = null;
    try { raw = sessionStorage.getItem(SESSION_STORAGE_KEY) || localStorage.getItem(SESSION_STORAGE_KEY); } catch (e) {}
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.user && parsed.token && parsed.expiresAt && Date.now() < parsed.expiresAt) {
          this.currentUser = parsed.user;
          this.token = parsed.token;
          this.sessionData = parsed;
          this.touchSession();
          if (this.isReportingHead()) this.refreshUsers();
        } else {
          this._clearSession();
        }
      } catch (e) {
        this._clearSession();
      }
    }
    this.startInactivityHeartbeat();
  }

  // ---- session plumbing ----
  getToken() { return this.token; }

  touchSession() {
    if (!this.currentUser || !this.token) return;
    const now = Date.now();
    this.sessionData = {
      user: this.currentUser,
      token: this.token,
      loggedInAt: (this.sessionData && this.sessionData.loggedInAt) || now,
      lastActiveAt: now,
      expiresAt: now + (window.appSettings ? window.appSettings.sessionMs() : SESSION_EXPIRY_MS)
    };
    try {
      sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(this.sessionData));
      localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(this.sessionData));
    } catch (e) {}
  }

  saveSession() {
    if (this.currentUser) {
      this.touchSession();
      if (window.appStore && typeof window.appStore.switchUser === 'function') {
        window.appStore.switchUser(this.currentUser);
      }
    } else {
      this._clearSession();
    }
  }

  _clearSession() {
    this.currentUser = null;
    this.token = null;
    this.sessionData = null;
    this.users = [];
    try {
      sessionStorage.removeItem(SESSION_STORAGE_KEY);
      localStorage.removeItem(SESSION_STORAGE_KEY);
      CALL_CACHE_KEYS.forEach(k => localStorage.removeItem(k));
    } catch (e) {}
    if (window.aiDirectory) window.aiDirectory.clear();   // contact numbers never outlive the session
    if (window.ticketDistance) window.ticketDistance.clear();
    if (window.hmDirectory) window.hmDirectory.clear();
    if (window.appSettings) window.appSettings.clearLocal();
    if (window.appStore) {
      window.appStore.calls = [];
      window.appStore.version = 0;
      if (typeof window.appStore.notify === 'function') window.appStore.notify();
    }
  }

  startInactivityHeartbeat() {
    ['mousedown', 'keydown', 'touchstart', 'scroll', 'click'].forEach(evt => {
      window.addEventListener(evt, () => { if (this.currentUser) this.touchSession(); }, { passive: true });
    });
    if (this._heartbeatInterval) clearInterval(this._heartbeatInterval);
    this._heartbeatInterval = setInterval(() => {
      if (this.currentUser && this.sessionData && Date.now() > this.sessionData.expiresAt) {
        console.warn('[AUTH] Session expired due to inactivity');
        this.logout(true);
      }
    }, 15000);
  }

  /** fetch() with the session token attached; a 401 logs the user out. */
  async authFetch(url, options = {}) {
    const headers = { ...(options.headers || {}) };
    if (this.token) headers['Authorization'] = 'Bearer ' + this.token;
    const res = await fetch(url, { ...options, headers });
    if (res.status === 401 && this.token) this.logout(true);
    return res;
  }

  async _post(path, body) {
    let res;
    try {
      res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    } catch (e) {
      throw new Error('Cannot reach the server. Check your internet connection.');
    }
    let data = {};
    try { data = await res.json(); } catch (e) {}
    if (!res.ok || data.success === false) throw new Error(data.error || 'Request failed (' + res.status + ')');
    return data;
  }

  _startSession(data) {
    this.currentUser = data.user;
    this.token = data.token;
    this.sessionData = null;
    this.saveSession();
    if (this.isReportingHead()) this.refreshUsers();
    if (window.schoolDb) window.schoolDb.applyFixes();
    if (window.appSettings) window.appSettings.load();
    if (typeof window.hideAuthPageAndShowDashboard === 'function') window.hideAuthPageAndShowDashboard();
    return this.currentUser;
  }

  // ---- account actions (all async, all server-verified) ----
  async login(identifier, password) {
    const id = (identifier || '').trim();
    if (!id) throw new Error('Please enter your Email, Mobile Number, or Employee ID.');
    if (!password) throw new Error('Please enter your account password.');
    return this._startSession(await this._post('/api/login', { identifier: id, password }));
  }

  async signup(name, email, contactNo, empId, district, password, role, homeBaseLocation = '') {
    if (!name || !name.trim()) throw new Error('Please enter your full name.');
    if (!(empId || '').toString().trim()) throw new Error('Please enter your employee ID.');
    if (!district || !district.trim()) throw new Error('Please select your assigned district.');
    if (!(contactNo || '').trim()) throw new Error('Please enter your mobile phone number.');
    if (!(email || '').trim()) throw new Error('Please enter your email address.');
    const minPw = window.appSettings ? window.appSettings.minPassword() : 8;
    if (!password || password.length < minPw) throw new Error('Please create a password (at least ' + minPw + ' characters).');
    return this._startSession(await this._post('/api/signup', {
      name, email, contactNo, empId, district, password, homeBaseLocation
    }));
  }

  /** Emails a one-time code to the address on file. Never reveals whether the account exists. */
  async sendPasswordResetOtp(identifier) {
    const id = (identifier || '').trim();
    if (!id) throw new Error('Please enter your registered Mobile Number, Email, or Employee ID.');
    await this._post('/api/send-otp', { identifier: id });
    this._resetIdentifier = id;
    return { success: true };
  }

  async verifyOtpAndResetPassword(otp, newPassword) {
    if (!this._resetIdentifier) throw new Error('No reset request found. Please request a new code first.');
    const code = (otp || '').toString().replace(/\D/g, '');
    if (code.length !== 6) throw new Error('Please enter the 6-digit code.');
    const minPw = window.appSettings ? window.appSettings.minPassword() : 8;
    if (!newPassword || newPassword.length < minPw) throw new Error('New password must be at least ' + minPw + ' characters.');
    await this._post('/api/reset-password', { identifier: this._resetIdentifier, otp: code, newPassword });
    const id = this._resetIdentifier;
    this._resetIdentifier = null;
    return this.login(id, newPassword);
  }

  logout(showExpiredNotice = false) {
    this._clearSession();
    if (typeof window.showAuthPageAndHideDashboard === 'function') {
      window.showAuthPageAndHideDashboard(showExpiredNotice);
    }
  }

  isReportingHead() {
    return !!this.currentUser && this.currentUser.role === 'REPORTING_HEAD';
  }

  async updateProfile(details) {
    if (!this.currentUser) return null;
    const res = await this.authFetch('/api/me', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(details)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.user) throw new Error(data.error || 'Could not save profile.');
    this.currentUser = data.user;   // server copy is authoritative (role/district/email can't be self-edited)
    this.saveSession();
    return this.currentUser;
  }

  // Engineers whose account has no district list yet get the one the Reporting Head already assigned them (once per page load).
  _backfillDistricts() {
    if (this._districtsBackfilled || !window.adminStore || !window.adminStore.state) return;
    const engs = window.adminStore.state.engineers || [];
    const todo = engs.filter(e => (e.assignedDistricts || []).length > 1 && this.users.some(u => String(u.empId) === String(e.empId) && !Array.isArray(u.districts)));
    this._districtsBackfilled = true;
    (async () => {   // one after another: each save rewrites the whole user list
      for (const e of todo) {
        const names = e.assignedDistricts.map(d => (window.canonicalDistrict ? window.canonicalDistrict(d) : d));
        try { await this.adminUpsertUser(e.empId, { districts: names }); } catch (err) {}
      }
    })();
  }

  // ---- Reporting Head user administration ----
  async refreshUsers() {
    if (!this.isReportingHead()) return [];
    try {
      const res = await this.authFetch('/api/users', { cache: 'no-store' });
      const data = await res.json();
      if (res.ok && Array.isArray(data.users)) this.users = data.users;
    } catch (e) {}
    this._backfillDistricts();
    return this.users;
  }

  /** Update (or create when no match) a user by empId. `patch.password` is hashed server-side. */
  async adminUpsertUser(empId, patch) {
    if (!this.isReportingHead()) throw new Error('Only the Reporting Head can manage users.');
    await this.refreshUsers();
    const list = this.users.map(u => ({ ...u }));
    const idx = list.findIndex(u => String(u.empId) === String(empId));
    if (idx >= 0) list[idx] = { ...list[idx], ...patch };
    else list.push({ role: 'FIELD_ENGINEER', empId, ...patch });
    const res = await this.authFetch('/api/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ users: list })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.success === false) throw new Error(data.error || 'Could not save users.');
    await this.refreshUsers();
  }

  /** Correct a wrong employee ID on a login account (Reporting Head only). Does nothing when the account has no such ID. */
  async adminChangeEmpId(oldId, newId) {
    if (!this.isReportingHead()) throw new Error('Only the Reporting Head can change employee IDs.');
    newId = String(newId || '').trim();
    if (!newId) throw new Error('Employee ID cannot be empty.');
    await this.refreshUsers();
    const list = this.users.map(u => ({ ...u }));
    const idx = list.findIndex(u => String(u.empId) === String(oldId));
    if (idx < 0) return false;
    if (list.some((u, i) => i !== idx && String(u.empId) === newId)) throw new Error('Employee ID ' + newId + ' already belongs to ' + (list.find((u, i) => i !== idx && String(u.empId) === newId).name || 'another account') + '.');
    list[idx].empId = newId;
    const res = await this.authFetch('/api/users', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ users: list }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.success === false) throw new Error(data.error || 'Could not save the new employee ID.');
    await this.refreshUsers();
    return true;
  }

  getAllEngineers() {
    return this.users.filter(u => u.role === 'FIELD_ENGINEER');
  }
}

// Global Auth Store Instance & Districts List
window.TAMILNADU_DISTRICTS = TAMILNADU_DISTRICTS;
window.authStore = new AuthStore();
