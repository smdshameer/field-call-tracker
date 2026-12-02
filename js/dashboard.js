/**
 * Field Call Tracker - KPI Aggregations & Dashboard Summary Engine
 */

class FieldCallDashboard {
  constructor() {
    this.statusChartRef = null;
    this.init();
  }

  init() {
    const renderFn = () => {
      if (window.appStore && window.appStore.calls) {
        this.updateDashboard(window.appStore.calls, window.appStore.settings);
      }
    };

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', renderFn);
    } else {
      renderFn();
    }

    // Subscribe to store updates
    if (window.appStore) {
      window.appStore.subscribe((calls, settings) => {
        this.updateDashboard(calls, settings);
      });
    }
  }

  /** Keeps the summary cards short: the busiest 5 rows, with a button to see the rest. */
  capRows(tbody, what) {
    const LIMIT = 5;
    const table = tbody.closest('table');
    if (!table) return;
    this.expanded = this.expanded || {};
    const rows = Array.from(tbody.rows);
    rows.forEach((r, i) => { r.style.display = (this.expanded[what] || i < LIMIT) ? '' : 'none'; });
    let btn = table.parentNode.querySelector('.cap-more[data-what="' + what + '"]');
    if (rows.length <= LIMIT) { if (btn) btn.remove(); return; }
    if (!btn) {
      btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-sm btn-outline cap-more';
      btn.dataset.what = what;
      btn.style.cssText = 'display:block;margin:0.5rem auto;font-weight:700;';
      table.insertAdjacentElement('afterend', btn);
    }
    btn.textContent = this.expanded[what] ? 'Show fewer' : 'Show all ' + rows.length + ' ' + what;
    btn.onclick = () => { this.expanded[what] = !this.expanded[what]; this.capRows(tbody, what); };
  }

  updateDashboard(calls, settings) {
    if (!calls || !Array.isArray(calls)) return;
    
    try {
      if (typeof window.updateGlobalKpiCards === 'function') {
        window.updateGlobalKpiCards(calls, settings);
      }
    } catch(e) {}

    const rate = (settings && settings.ratePerKm) ? parseFloat(settings.ratePerKm) : 5;
    
    // Normalize status for case-insensitive comparison
    const norm = (s) => (s || '').trim().toLowerCase();
    
    const totalCalls = calls.length;
    const completedCalls = calls.filter(c => norm(c.status) === 'completed').length;
    const inProgressCalls = calls.filter(c => norm(c.status) === 'in progress').length;
    const notStartedCalls = calls.filter(c => norm(c.status) === 'not started').length;
    const incompleteCalls = calls.filter(c => norm(c.status) === 'incomplete').length;

    // Total Expense & Distance (Calculated for all calls with logged distance / travel)
    const parseNum = (val) => {
      if (val === null || val === undefined || val === '') return null;
      const cleaned = String(val).replace(/[^0-9.]/g, '');
      if (cleaned === '') return null;
      const num = parseFloat(cleaned);
      return isNaN(num) ? null : num;
    };

    let totalDistance = 0;
    let totalConveyance = 0;
    calls.forEach(c => {
      const dist = parseNum(c.distanceKm);
      const costStored = parseNum(c.conveyanceCost);

      if (dist !== null && dist > 0) {
        totalDistance += dist;
        const cost = (costStored !== null && costStored >= 0) ? costStored : Math.round(dist * rate);
        totalConveyance += cost;
      } else if (costStored !== null && costStored > 0) {
        totalConveyance += costStored;
      }
    });

    // Average Ticket Age
    const avgAge = totalCalls > 0 
      ? Math.round(calls.reduce((acc, c) => acc + (parseInt(c.ageDays) || 0), 0) / totalCalls)
      : 0;

    // Update Dom Elements
    this.setElementText('kpiTotalCalls', totalCalls);
    this.setElementText('kpiCompleted', completedCalls);
    this.setElementText('kpiCompletedSubtext', `${totalCalls > 0 ? Math.round((completedCalls / totalCalls) * 100) : 0}% completion rate`);

    this.setElementText('kpiInProgress', inProgressCalls);
    this.setElementText('kpiNotStarted', notStartedCalls);
    this.setElementText('kpiIncomplete', incompleteCalls);

    this.setElementText('kpiConveyance', `₹${totalConveyance.toLocaleString('en-IN')}`);
    this.setElementText('kpiConveyanceSubtext', `${totalDistance.toLocaleString('en-IN')} km travelled`);

    this.setElementText('kpiAvgAge', `${avgAge} days`);
    if (window.lgSyncKpi) window.lgSyncKpi();

    // Live vs Down Schools Metrics (CCC Portal ReportData)
    const downCalls = calls.filter(c => (c.status && String(c.status).toLowerCase().includes('down')) || (c.category && String(c.category).includes('DOWN')) || (c.issue && String(c.issue).includes('DOWN')));
    const downCount = downCalls.length;
    const liveCount = totalCalls - downCount;
    const livePercent = totalCalls > 0 ? ((liveCount / totalCalls) * 100).toFixed(1) : '100';
    const downPercent = totalCalls > 0 ? ((downCount / totalCalls) * 100).toFixed(1) : '0';

    // Separated Breakdown: HiTech Labs vs Smart Boards
    const hitechCalls = calls.filter(c => (c.category && String(c.category).includes('HIGH')) || (c.issue && (String(c.issue).toLowerCase().includes('hitech') || String(c.issue).toLowerCase().includes('lab'))));
    const hitechDownCount = hitechCalls.filter(c => (c.status && String(c.status).toLowerCase().includes('down')) || (c.issue && String(c.issue).includes('DOWN'))).length;

    const smartBoardCalls = calls.filter(c => !hitechCalls.includes(c));
    const smartBoardDownCount = downCount - hitechDownCount;

    this.setElementText('countAllLabs', totalCalls);
    this.setElementText('countLiveLabs', liveCount);
    this.setElementText('countDownLabs', downCount);
    this.setElementText('labLiveCountDisplay', `${liveCount} (${livePercent}%)`);
    this.setElementText('labDownCountDisplay', `${downCount} (${downPercent}%)`);

    this.setElementText('hitechLabCountDisplay', `🖥️ ${hitechCalls.length} Total • ${hitechDownCount} Down`);
    this.setElementText('smartBoardCountDisplay', `📺 ${smartBoardCalls.length} Total • ${Math.max(0, smartBoardDownCount)} Down`);

    // 1. Populate Block Progress Table (Compact)
    const tableBody = document.getElementById('blockSummaryTableBody');
    if (tableBody) {
      // tickets from several districts (the Reporting Head): one row per district, not hundreds of blocks
      const field = new Set(calls.map(c => String(c.district || '').trim().toLowerCase()).filter(Boolean)).size > 1 ? 'district' : 'block';
      const panel = tableBody.closest('.panel');
      const title = panel && panel.querySelector('.panel-title span');
      if (title) title.textContent = 'Progress by ' + field;
      const th = tableBody.closest('table') && tableBody.closest('table').querySelector('thead th');
      if (th) th.textContent = field === 'district' ? 'District' : 'Block Name';
      const blockCount = {};
      calls.forEach(c => { const b = String(c[field] || '').trim(); if (b) blockCount[b] = (blockCount[b] || 0) + 1; });
      const blocks = Object.keys(blockCount).sort((x, y) => blockCount[y] - blockCount[x] || x.localeCompare(y));
      let tableHTML = '';
      blocks.forEach(b => {
        const bCalls = calls.filter(c => (c[field] || '').trim().toLowerCase() === b.toLowerCase());
        const bComp = bCalls.filter(c => norm(c.status) === 'completed').length;
        const percent = bCalls.length > 0 ? Math.round((bComp / bCalls.length) * 100) : 0;
        
        tableHTML += `
          <tr>
            <td style="font-weight: 700;">${b}</td>
            <td style="text-align: center; font-weight: 600;">${bCalls.length}</td>
            <td style="text-align: center; font-weight: 600; color: var(--status-completed-text);">${bComp}</td>
            <td>
              <div style="display: flex; align-items: center; gap: 0.5rem;">
                <div class="progress-bar-container" style="flex: none; width: 56px; height: 6px; margin: 0;">
                  <div class="progress-bar-fill" style="width: ${percent}%; background: ${percent === 100 ? '#166534' : '#1565d8'}"></div>
                </div>
                <span style="font-weight: 700; font-size: 0.78rem; min-width: 2.6em; text-align: right; font-variant-numeric: tabular-nums;">${percent}%</span>
              </div>
            </td>
          </tr>
        `;
      });
      tableBody.innerHTML = tableHTML;
      const old = tableBody.closest('table').parentNode.querySelector('.cap-more');
      if (old && old.dataset.what !== field + 's') old.remove();
      this.capRows(tableBody, field + 's');
    }

    // 2. Populate Ticket Category Summary Table
    const categoryTableBody = document.getElementById('categorySummaryTableBody') || document.getElementById('techSummaryTableBody');
    if (categoryTableBody) {
      const catMap = {};
      calls.forEach(c => {
        let cat = (c.category || 'TICKETING TOOL TICKET').trim().toUpperCase();

        if (!catMap[cat]) {
          catMap[cat] = { name: cat, total: 0, completed: 0 };
        }
        catMap[cat].total += 1;
        if (norm(c.status) === 'completed') {
          catMap[cat].completed += 1;
        }
      });

      const catList = Object.values(catMap).sort((a, b) => b.total - a.total);

      let catHTML = '';
      catList.forEach(c => {
        const rate = c.total > 0 ? Math.round((c.completed / c.total) * 100) : 0;
        let pillColor = 'var(--status-pending-text)';
        let pillBg = 'var(--status-pending-bg)';
        if (rate >= 75) {
          pillColor = 'var(--status-completed-text)';
          pillBg = 'var(--status-completed-bg)';
        } else if (rate >= 40) {
          pillColor = 'var(--status-progress-text)';
          pillBg = 'var(--status-progress-bg)';
        } else {
          pillColor = 'var(--status-incomplete-text)';
          pillBg = 'var(--status-incomplete-bg)';
        }

        catHTML += `
          <tr>
            <td style="font-weight: 700; font-size: 0.73rem; max-width: 140px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;" title="${c.name}">
              ${c.name}
            </td>
            <td style="text-align: center; font-weight: 600;">${c.total}</td>
            <td style="text-align: center; font-weight: 600; color: var(--status-completed-text);">${c.completed}</td>
            <td style="text-align: center;">
              <span class="badge" style="background: ${pillBg}; color: ${pillColor}; font-weight: 800; padding: 0.15rem 0.4rem; font-size: 0.72rem;">
                ${rate}%
              </span>
            </td>
          </tr>
        `;
      });

      categoryTableBody.innerHTML = catHTML;
      this.capRows(categoryTableBody, 'categories');
    }

    // 2. Render/Update Chart.js Doughnut Status Chart
    const ctx = document.getElementById('statusChart');
    if (ctx) {
      if (typeof Chart !== 'undefined') {
        const chartData = [completedCalls, inProgressCalls, notStartedCalls, incompleteCalls];
        const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
        const textColor = isDark ? '#cbd5e1' : '#475569';
        const borderColor = isDark ? '#16201a' : '#ffffff';
        // field ledger colours: done green, in progress marigold, not started slate, incomplete brick
        const sliceColours = isDark ? ['#6cc58c', '#f0b941', '#94a39a', '#f08a7e'] : ['#166534', '#e8a317', '#7b8794', '#b42318'];
        
        const existingChart = Chart.getChart(ctx);
        if (existingChart) {
          existingChart.data.datasets[0].data = chartData;
          existingChart.data.datasets[0].borderColor = borderColor;
          existingChart.data.datasets[0].backgroundColor = sliceColours;
          existingChart.options.plugins.legend.labels.color = textColor;
          existingChart.update();
          this.statusChartRef = existingChart;
        } else {
          // Initialize new Chart instance
          this.statusChartRef = new Chart(ctx, {
            type: 'doughnut',
            data: {
              labels: ['Completed', 'In Progress', 'Not Started', 'Incomplete'],
              datasets: [{
                data: chartData,
                backgroundColor: sliceColours,
                borderWidth: 2,
                borderColor: borderColor
              }]
            },
            options: {
              responsive: true,
              maintainAspectRatio: false,
              plugins: {
                legend: {
                  position: 'right',
                  labels: {
                    color: textColor,
                    font: {
                      family: 'Plus Jakarta Sans',
                      weight: 'bold',
                      size: 11
                    }
                  }
                }
              },
              cutout: '65%'
            }
          });
        }
      } else if (window.loadLib && !this._chartFailed) {
        // Chart.js loads after the page (it is no longer in the head): wait for it instead of replacing the canvas with the plain fallback
        window.loadLib('chart').then((ok) => { if (!ok) this._chartFailed = true; this.updateDashboard(calls, settings); });
      } else {
        // Fallback SVG Doughnut Chart rendering when Chart.js CDN is unavailable
        const total = totalCalls || 1;
        const pComp = Math.round((completedCalls / total) * 100);
        const pProg = Math.round((inProgressCalls / total) * 100);
        const pNot = Math.round((notStartedCalls / total) * 100);
        const parent = ctx.parentNode;
        if (parent) {
          parent.innerHTML = `
            <div style="display: flex; align-items: center; justify-content: space-around; width: 100%; height: 100%; min-height: 200px;">
              <svg viewBox="0 0 36 36" style="width: 140px; height: 140px; transform: rotate(-90deg);">
                <path d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831" fill="none" stroke="#6366f1" stroke-width="4.2" stroke-dasharray="${pNot}, 100" />
                <path d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831" fill="none" stroke="#10b981" stroke-width="4.2" stroke-dasharray="${pComp}, 100" stroke-dashoffset="${-pNot}" />
              </svg>
              <div style="font-size: 0.78rem; font-weight: 700; display: flex; flex-direction: column; gap: 0.45rem;">
                <div style="color: #10b981;">🟢 Completed: ${completedCalls} (${pComp}%)</div>
                <div style="color: #f59e0b;">🟠 In Progress: ${inProgressCalls} (${pProg}%)</div>
                <div style="color: #6366f1;">🔵 Not Started: ${notStartedCalls} (${pNot}%)</div>
                <div style="color: #f43f5e;">🔴 Incomplete: ${incompleteCalls}</div>
              </div>
            </div>
          `;
        }
      }
    }
  }

  setElementText(id, text) {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  }
}

// Global Dashboard Instance
window.dashboard = new FieldCallDashboard();
