/**
 * Field Call Tracker - the four numbers at the top (Total, Completed, In progress, Not started).
 * The counting is done by updateGlobalKpiCards() in index.html; this keeps it up to date whenever the tickets change.
 */
class FieldCallDashboard {
  constructor() {
    this.init();
  }

  init() {
    const renderFn = () => {
      if (window.appStore && window.appStore.calls) this.updateDashboard(window.appStore.calls, window.appStore.settings);
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', renderFn);
    else renderFn();

    if (window.appStore) window.appStore.subscribe((calls, settings) => this.updateDashboard(calls, settings));
  }

  updateDashboard(calls, settings) {
    if (!calls || !Array.isArray(calls)) return;
    try {
      if (typeof window.updateGlobalKpiCards === 'function') window.updateGlobalKpiCards(calls, settings);
    } catch (e) {}
    if (window.lgSyncKpi) window.lgSyncKpi();
  }
}

// Global Dashboard Instance
window.dashboard = new FieldCallDashboard();
