/**
 * KS Smart Solutions - Statewide Admin Views & UI Controller (adminViews.js)
 * Tamil Nadu School ICT / Smart Classroom / Hi-Tech Lab Operations
 * COMPLETE: All tabs fully functional — Performance, CRUD Modals, Date Filtering, Bulk Import
 */

(function(window) {
  'use strict';

  class AdminViews {
    constructor() {
      this.currentTab = 'overview';
      this.searchQuery = '';
      this.schoolSearchQuery = '';
      this.schoolDistrictFilter = 'ALL';
      this.schoolBlockFilter = 'ALL';
      this.schoolCategoryFilter = 'ALL';
      this.dateRange = { start: '', end: '' };
      this.filteredCalls = null;
      this.filteredDefects = null;
    }

    init() {
      console.log('[AdminViews] Initialized — Full Feature Mode');
    }

    openAdminPortal() {
      this.showSection('overview');
    }

    closeAdminPortal() {
      if (typeof window.showMainCallsDashboard === 'function') {
        window.showMainCallsDashboard();
      } else {
        const fieldView = document.getElementById('fieldEngineerMainView');
        const adminView = document.getElementById('adminMainView');
        if (fieldView && adminView) {
          fieldView.style.display = 'block';
          adminView.style.display = 'none';
        }
      }
    }

    switchTab(tabName) {
      this.showSection(tabName);
    }

    showSection(sectionKey) {
      if ((sectionKey === 'engineers' || sectionKey === 'performance') && window.authStore && window.authStore.refreshUsers && window.adminStore) {
        const before = JSON.stringify((window.adminStore.state.engineers || []).map(e => e.empId + e.status + e.assignedDistricts.join()));
        window.authStore.refreshUsers().then(() => {   // the lists are the server accounts: fetch them, redraw only when they changed
          const after = JSON.stringify((window.adminStore.state.engineers || []).map(e => e.empId + e.status + e.assignedDistricts.join()));
          if (after !== before && this.currentTab === sectionKey) this.showSection(sectionKey);
        });
      }
      if ((sectionKey === 'assets' || sectionKey === 'overview') && window.adminStore && window.adminStore.syncDefects) {
        window.adminStore.syncDefects().then((changed) => { if (changed && this.currentTab === sectionKey) this.showSection(sectionKey); });
      }
      this.currentTab = sectionKey;
      this.filteredCalls = null;
      this.filteredDefects = null;
      const fieldView = document.getElementById('fieldEngineerMainView');
      const adminView = document.getElementById('adminMainView');
      if (fieldView && adminView) {
        fieldView.style.display = 'none';
        adminView.style.display = 'block';
      }
      this.render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    render() {
      const container = document.getElementById('adminMainView') || document.getElementById('adminPortalContent');
      if (!container) return;

      try {
        const store = window.adminStore || { state: { engineers: [], schoolsMaster: [], defectLogs: [], districtAllocations: {} } };
        const state = store.state || {};
        const calls = (window.appStore && Array.isArray(window.appStore.calls)) ? window.appStore.calls : [];

        const totalCalls = calls.length;
        const completedCalls = calls.filter(c => c.status === 'Completed').length;
        const inProgressCalls = calls.filter(c => c.status === 'In Progress').length;
        const notStartedCalls = calls.filter(c => c.status === 'Not Started').length;
        const criticalAgingCalls = calls.filter(c => c.status !== 'Completed' && parseInt(c.ageDays) >= 100).length;
        const totalDefects = (state.defectLogs && Array.isArray(state.defectLogs)) ? state.defectLogs.length : 0;

        let tabContentHtml = '';
        if (this.currentTab === 'overview') {
          tabContentHtml = this.renderOverviewTab(calls, totalCalls, completedCalls, inProgressCalls, notStartedCalls, criticalAgingCalls, totalDefects);
        } else if (this.currentTab === 'engineers') {
          tabContentHtml = this.renderEngineersTab();
        } else if (this.currentTab === 'schools') {
          tabContentHtml = this.renderSchoolsTab();
        } else if (this.currentTab === 'settings') {
          tabContentHtml = this.renderSettingsTab();
        } else if (this.currentTab === 'assets') {
          tabContentHtml = this.renderAssetsTab();
        } else if (this.currentTab === 'reports') {
          tabContentHtml = this.renderReportsTab(calls);
        } else if (this.currentTab === 'search') {
          tabContentHtml = this.renderSearchTab(calls);
        } else if (this.currentTab === 'performance') {
          tabContentHtml = this.renderPerformanceTab();
        }

        const tabMeta = {
          'performance': {
            title: 'Field Engineer Performance Leaderboard',
            icon: 'fa-ranking-star',
            sub: 'Resolution metrics, completion rates & critical aging calls per engineer',
            actionBtn: `<button type="button" onclick="window.adminViews.openAddEngineerModal()" class="btn" style="background: #ffffff; color: #1e40af; font-weight: 700; font-size: 0.82rem; padding: 0.45rem 1rem; border-radius: 8px; border: none; box-shadow: 0 2px 6px rgba(0,0,0,0.15); display: flex; align-items: center; gap: 0.4rem; cursor: pointer; transition: all 0.2s ease;"><i class="fas fa-plus"></i> New Engineer</button>`
          },
          'engineers': {
            title: 'Field Engineers & 38 District Allocations',
            icon: 'fa-user-gear',
            sub: 'Manage field engineers, assign 1 to 3 districts, and reset login PINs',
            actionBtn: `<button type="button" onclick="window.adminViews.openAddEngineerModal()" class="btn" style="background: #ffffff; color: #1e40af; font-weight: 700; font-size: 0.82rem; padding: 0.45rem 1rem; border-radius: 8px; border: none; box-shadow: 0 2px 6px rgba(0,0,0,0.15); display: flex; align-items: center; gap: 0.4rem; cursor: pointer; transition: all 0.2s ease;"><i class="fas fa-plus"></i> New Engineer</button>`
          },
          'settings': {
            title: 'App Settings',
            icon: 'fa-sliders',
            sub: 'Distance and travel, contact access and which features engineers can use',
            actionBtn: ''
          },
          'schools': {
            title: 'School & AI Contact Directory',
            icon: 'fa-address-book',
            sub: 'AI (Administrator cum Instructor, hired by the government) phone numbers for every district, from the department Excel files',
            actionBtn: `<button type="button" onclick="if(window.tnGeoDirectory){window.openHmContacts();}" class="btn" style="background: #ffffff; color: #1e40af; font-weight: 700; font-size: 0.82rem; padding: 0.45rem 1rem; border-radius: 8px; border: none;"><i class="fas fa-address-book"></i> Open school contacts</button>`
          },
          'assets': {
            title: 'Hardware defects',
            icon: 'fa-cubes-stacked',
            sub: 'What engineers found broken, missing or needing replacement, from every district',
            actionBtn: ''
          },
          'reports': {
            title: 'Reports by date',
            icon: 'fa-calendar-days',
            sub: 'Calls, defects and engineer visits in a date range',
            actionBtn: `<button type="button" onclick="if(window.exporter && typeof window.exporter.exportToExcel==='function') window.exporter.exportToExcel()" class="btn" style="background: #ffffff; color: #1e40af; font-weight: 700; font-size: 0.82rem; padding: 0.45rem 1rem; border-radius: 8px; border: none; box-shadow: 0 2px 6px rgba(0,0,0,0.15); display: flex; align-items: center; gap: 0.4rem; cursor: pointer; transition: all 0.2s ease;"><i class="fas fa-file-excel"></i> Export Excel</button>`
          },
          'search': {
            title: 'Search everything',
            icon: 'fa-magnifying-glass',
            sub: 'Schools, engineers, call tickets and defects',
            actionBtn: ''
          },
          'overview': {
            title: 'Statewide District Operations Breakdown',
            icon: 'fa-chart-pie',
            sub: 'Operational status and district breakdown across all 38 districts',
            actionBtn: `<button type="button" onclick="var m=document.getElementById('importModalOverlay'); if(m) m.classList.add('active');" class="btn" style="background: #ffffff; color: #1e40af; font-weight: 700; font-size: 0.82rem; padding: 0.45rem 1rem; border-radius: 8px; border: none; box-shadow: 0 2px 6px rgba(0,0,0,0.15); display: flex; align-items: center; gap: 0.4rem; cursor: pointer; transition: all 0.2s ease;"><i class="fas fa-file-import"></i> Import calls</button>`
          }
        };

        const meta = tabMeta[this.currentTab] || { title: 'Statewide Operations', icon: 'fa-shield-halved', sub: 'KS Smart Solutions Management', actionBtn: '' };

        container.innerHTML = `
          <div class="admin-section-container" style="display: flex; flex-direction: column; gap: 1.25rem; margin-bottom: 2.5rem;">
            
            <!-- Royal Blue Banner Header (Replicating Screenshot Design) -->
            <div class="admin-blue-banner" style="display: flex; align-items: center; justify-content: space-between; padding: 1.15rem 1.6rem; background: linear-gradient(135deg, #185adb 0%, #1e40af 100%); color: #ffffff; border-radius: 14px; box-shadow: 0 4px 15px rgba(24, 90, 219, 0.22); flex-wrap: wrap; gap: 1rem;">
              <div style="display: flex; align-items: center; gap: 1rem;">
                <div style="font-size: 1.5rem; color: #ffffff; opacity: 0.95; display: flex; align-items: center; justify-content: center;">
                  <i class="fas ${meta.icon}"></i>
                </div>
                <div>
                  <div style="font-size: 1.25rem; font-weight: 700; color: #ffffff; line-height: 1.2; letter-spacing: -0.01em;">${meta.title}</div>
                  <div style="font-size: 0.8rem; color: rgba(255, 255, 255, 0.82); margin-top: 0.22rem; font-weight: 400;">${meta.sub}</div>
                </div>
              </div>
              <div style="display: flex; align-items: center; gap: 0.65rem;">
                ${meta.actionBtn || ''}
                <button type="button" onclick="window.showMainCallsDashboard()" class="btn" style="background: rgba(255, 255, 255, 0.16); color: #ffffff; font-weight: 600; font-size: 0.82rem; padding: 0.45rem 1rem; border-radius: 8px; border: 1px solid rgba(255, 255, 255, 0.3); display: flex; align-items: center; gap: 0.4rem; cursor: pointer; transition: all 0.2s ease; backdrop-filter: blur(4px);">
                  <i class="fas fa-arrow-left"></i> Back
                </button>
              </div>
            </div>

            <!-- Section Body -->
            <div class="admin-tab-body">
              ${tabContentHtml}
            </div>
          </div>
        `;
      } catch (err) {
        console.error('[AdminViews] Render Error:', err);
        container.innerHTML = `
          <div style="padding: 2rem; text-align: center; color: var(--text-primary, #0f172a);">
            <i class="fas fa-exclamation-triangle" style="font-size: 2.5rem; color: #f59e0b; margin-bottom: 1rem;"></i>
            <h3>Statewide Admin Portal Loading</h3>
            <p style="color: var(--text-muted); margin-bottom: 1rem;">${err.message}</p>
            <button onclick="window.adminViews.render()" class="btn btn-primary btn-sm">Retry Load</button>
          </div>
        `;
      }
    }

    getTabStyle(tabKey) {
      const isActive = this.currentTab === tabKey;
      return `padding: 0.5rem 0.9rem; border-radius: 8px; font-size: 0.78rem; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 0.45rem; border: none; white-space: nowrap; background: ${isActive ? '#2563eb' : 'transparent'}; color: ${isActive ? '#ffffff' : 'var(--text-secondary, #475569)'}; transition: all 0.15s ease;`;
    }

    // ═══════════════════════════════════════════════════════
    // TAB 1: STATEWIDE OVERVIEW
    // ═══════════════════════════════════════════════════════
    renderOverviewTab(calls, total, completed, inProgress, notStarted, criticalAging, totalDefects) {
      const store = window.adminStore || {};
      const engCount = (store.state && store.state.engineers) ? store.state.engineers.filter(e => e.status === 'Active').length : 0;
      const schoolCount = (window.schoolDb && window.schoolDb.ready) ? window.schoolDb.list.length : ((store.state && store.state.schoolsMaster) ? store.state.schoolsMaster.length : 0);
      
      const districtMap = {};
      calls.forEach(c => {
        const d = (c.district || 'NAGAPATTINAM').toUpperCase();
        if (!districtMap[d]) districtMap[d] = { total: 0, completed: 0, pending: 0 };
        districtMap[d].total++;
        if (c.status === 'Completed') districtMap[d].completed++;
        else districtMap[d].pending++;
      });

      let districtCardsHtml = '';
      Object.keys(districtMap).forEach(d => {
        const data = districtMap[d];
        const pct = data.total > 0 ? Math.round((data.completed / data.total) * 100) : 0;
        const eng = (store.getEngineerForDistrict && typeof store.getEngineerForDistrict === 'function') ? store.getEngineerForDistrict(d) : null;
        districtCardsHtml += `
          <div class="panel" style="padding: 1.1rem; display: flex; flex-direction: column; gap: 0.5rem; transition: transform 0.25s cubic-bezier(0.16, 1, 0.3, 1), box-shadow 0.25s cubic-bezier(0.16, 1, 0.3, 1); cursor: pointer;" onmouseover="this.style.transform='translateY(-4px)'; this.style.boxShadow='0 12px 28px rgba(37,99,235,0.1)';" onmouseout="this.style.transform=''; this.style.boxShadow='';">
            <div style="display: flex; justify-content: space-between; align-items: flex-start;">
              <div>
                <div style="font-weight: 800; font-size: 0.95rem; color: var(--text-primary, #0f172a); display: flex; align-items: center; gap: 0.4rem;">
                  <i class="fas fa-location-dot" style="color: #2563eb; font-size: 0.85rem;"></i> ${d}
                </div>
                <div style="font-size: 0.72rem; color: var(--text-muted, #64748b); display: flex; align-items: center; gap: 0.3rem; margin-top: 0.2rem;">
                  <i class="fas fa-user-check" style="color: #10b981;"></i> Lead: <strong>${eng ? eng.name : 'Unassigned'}</strong>
                </div>
              </div>
              <span class="badge" style="background: ${pct >= 70 ? 'rgba(16,185,129,0.12)' : 'rgba(245,158,11,0.12)'}; color: ${pct >= 70 ? '#10b981' : '#d97706'}; font-size: 0.72rem; font-weight: 800; padding: 0.2rem 0.5rem; border-radius: 6px; border: 1px solid ${pct >= 70 ? 'rgba(16,185,129,0.25)' : 'rgba(245,158,11,0.25)'};">
                ${pct}% Resolved
              </span>
            </div>
            <div style="width: 100%; height: 7px; background: var(--bg-main, #f1f5f9); border-radius: 99px; overflow: hidden; margin: 0.25rem 0;">
              <div style="width: ${pct}%; height: 100%; background: linear-gradient(90deg, #3b82f6, #10b981); border-radius: 99px; transition: width 0.4s ease;"></div>
            </div>
            <div style="display: flex; justify-content: space-between; font-size: 0.75rem; color: var(--text-secondary, #475569); font-weight: 600;">
              <span>Total: <strong>${data.total}</strong></span>
              <span>Done: <strong style="color: #10b981;">${data.completed}</strong></span>
              <span>Pending: <strong style="color: #ef4444;">${data.pending}</strong></span>
            </div>
          </div>
        `;
      });

      return `
        <div style="display: flex; flex-direction: column; gap: 1.5rem;">
          <div class="kpi-grid" style="grid-template-columns: repeat(auto-fit, minmax(165px, 1fr)); gap: 12px;">
            ${this._kpiCard('Total Calls', total, 'blue', 'All Tamil Nadu Districts', 'fa-list-check')}
            ${this._kpiCard('Completed', completed, 'green', total > 0 ? Math.round((completed/total)*100) + '% Resolution' : '0%', 'fa-check-double')}
            ${this._kpiCard('In Progress', inProgress, 'amber', 'Under Inspection', 'fa-spinner')}
            ${this._kpiCard('Not Started', notStarted, 'purple', 'Awaiting Field Visit', 'fa-clock')}
            ${this._kpiCard('Critical (>100d)', criticalAging, 'red', 'Escalation Required', 'fa-triangle-exclamation')}
            ${this._kpiCard('Defect Logs', totalDefects, 'red', 'Hardware Issues', 'fa-wrench')}
            ${this._kpiCard('Active Engineers', engCount, 'blue', 'Field Team', 'fa-user-gear')}
            ${this._kpiCard('Schools Tracked', schoolCount, 'amber', 'In Directory', 'fa-school')}
          </div>

          <div class="panel" style="padding: 1.25rem;">
            <div style="font-size: 0.95rem; font-weight: 800; color: var(--text-primary, #0f172a); margin-bottom: 1rem; display: flex; align-items: center; justify-content: space-between;">
              <div style="display: flex; align-items: center; gap: 0.5rem;">
                <i class="fas fa-map-location-dot" style="color: #2563eb;"></i> District Operations Breakdown
              </div>
              <span class="badge" style="background: rgba(37,99,235,0.08); color: #2563eb; font-size: 0.72rem; font-weight: 700;">38 Districts</span>
            </div>
            <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 1rem;">
              ${districtCardsHtml || '<div style="color:var(--text-muted); padding: 1rem;">No calls registered.</div>'}
            </div>
          </div>
        </div>
      `;
    }

    _kpiCard(label, value, colorTheme, subtitle, iconClass) {
      const color = colorTheme || 'blue';
      const icon = iconClass || 'fa-chart-pie';
      return `
        <div class="stat-card ${color}">
          <div class="stat-card-body">
            <div class="flex items-center justify-between w-full" style="display: flex; justify-content: space-between; align-items: center; width: 100%;">
              <span class="stat-label">${label}</span>
              <div class="stat-icon ${color}"><i class="fas ${icon}"></i></div>
            </div>
            <span class="stat-value">${value}</span>
            <span class="stat-sub">${subtitle || ''}</span>
          </div>
        </div>
      `;
    }

    // ═══════════════════════════════════════════════════════
    // TAB: ENGINEER PERFORMANCE ANALYTICS (NEW)
    // ═══════════════════════════════════════════════════════
    renderPerformanceTab() {
      const store = window.adminStore;
      if (!store) return '<div>Store not loaded.</div>';

      const performances = store.getAllEngineersPerformance();

      let rankRows = '';
      performances.forEach((p, idx) => {
        const rankIcon = idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : '#' + (idx + 1);
        const barColor = p.completionRate >= 70 ? '#10b981' : p.completionRate >= 40 ? '#f59e0b' : '#ef4444';

        rankRows += `
          <tr style="border-bottom: 1px solid var(--border-color, #e2e8f0);">
            <td style="padding: 0.85rem 1rem; font-size: 1.1rem; text-align: center; font-weight: 800;">${rankIcon}</td>
            <td style="padding: 0.85rem 1rem;">
              <div style="font-weight: 700; font-size: 0.85rem; color: var(--text-primary, #0f172a);">${p.name} <span style="color: var(--text-muted); font-size: 0.72rem;">#${p.empId}</span></div>
              <div style="font-size: 0.7rem; color: var(--text-muted, #64748b);">${(p.districts || []).join(', ')}</div>
            </td>
            <td style="padding: 0.85rem 1rem; text-align: center; font-weight: 800; font-size: 0.9rem;">${p.totalCalls}</td>
            <td style="padding: 0.85rem 1rem; text-align: center; font-weight: 800; color: #10b981;">${p.completed}</td>
            <td style="padding: 0.85rem 1rem; text-align: center; font-weight: 700; color: #3b82f6;">${p.inProgress}</td>
            <td style="padding: 0.85rem 1rem; text-align: center; font-weight: 700; color: #f59e0b;">${p.notStarted}</td>
            <td style="padding: 0.85rem 1rem;">
              <div style="display: flex; align-items: center; gap: 0.5rem;">
                <div style="flex: 1; height: 8px; background: var(--bg-main, #f1f5f9); border-radius: 99px; overflow: hidden;">
                  <div style="width: ${p.completionRate}%; height: 100%; background: ${barColor}; border-radius: 99px; transition: width 0.3s;"></div>
                </div>
                <span style="font-weight: 900; font-size: 0.82rem; color: ${barColor}; min-width: 42px; text-align: right;">${p.completionRate}%</span>
              </div>
            </td>
            <td style="padding: 0.85rem 1rem; text-align: center; font-size: 0.8rem; color: var(--text-secondary);">${p.avgResolutionDays}d</td>
            <td style="padding: 0.85rem 1rem; text-align: center;">
              ${p.criticalAging > 0 ? '<span style="background: rgba(239,68,68,0.1); color: #ef4444; font-weight: 800; padding: 0.15rem 0.45rem; border-radius: 6px; font-size: 0.72rem;">' + p.criticalAging + ' Critical</span>' : '<span style="color: #10b981; font-size: 0.75rem;">✓ Clear</span>'}
            </td>
          </tr>
        `;
      });

      return `
        <div style="display: flex; flex-direction: column; gap: 1.5rem;">
          <div style="background: var(--bg-card, #ffffff); border: 1px solid var(--border-color, #e2e8f0); border-radius: 14px; overflow: hidden; box-shadow: var(--shadow-xs, 0 1px 3px rgba(0,0,0,0.05));">
            <div style="overflow-x: auto;">
              <table style="width: 100%; border-collapse: collapse; text-align: left;">
                <thead>
                  <tr style="background: var(--bg-main, #f8fafc); border-bottom: 1px solid var(--border-color, #e2e8f0); font-size: 0.72rem; font-weight: 800; text-transform: uppercase; color: var(--text-muted, #64748b);">
                    <th style="padding: 0.75rem 1rem; text-align: center; width: 50px;">Rank</th>
                    <th style="padding: 0.75rem 1rem;">Engineer</th>
                    <th style="padding: 0.75rem 1rem; text-align: center;">Total</th>
                    <th style="padding: 0.75rem 1rem; text-align: center;">Done</th>
                    <th style="padding: 0.75rem 1rem; text-align: center;">Active</th>
                    <th style="padding: 0.75rem 1rem; text-align: center;">Pending</th>
                    <th style="padding: 0.75rem 1rem; min-width: 180px;">Completion Rate</th>
                    <th style="padding: 0.75rem 1rem; text-align: center;">Avg Days</th>
                    <th style="padding: 0.75rem 1rem; text-align: center;">Aging</th>
                  </tr>
                </thead>
                <tbody>
                  ${rankRows || '<tr><td colspan="9" style="text-align:center; padding: 2rem; color:var(--text-muted);">No engineer data available.</td></tr>'}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      `;
    }

    // ═══════════════════════════════════════════════════════
    // TAB 2: ENGINEERS & DISTRICT ALLOCATION (with CRUD)
    // ═══════════════════════════════════════════════════════
    renderEngineersTab() {
      const store = window.adminStore || {};
      const engineers = (store.state && Array.isArray(store.state.engineers)) ? store.state.engineers : [];

      let engRows = '';
      if (!engineers.length) engRows = '<tr><td colspan="6" style="padding: 1.25rem; color: var(--text-muted, #64748b);">No engineer accounts yet. Add one with the button above, or sign in again if you have just logged in.</td></tr>';
      engineers.forEach(eng => {
        const isInactive = eng.status === 'Inactive';
        const rowOpacity = isInactive ? 'opacity: 0.5;' : '';
        const districtsBadge = (eng.assignedDistricts || []).map(d => 
          `<span style="background: rgba(37,99,235,0.08); color: #2563eb; border: 1px solid rgba(37,99,235,0.2); font-size: 0.7rem; font-weight: 700; padding: 0.15rem 0.45rem; border-radius: 6px; display: inline-block; margin: 2px;">${d}</span>`
        ).join('');

        engRows += `
          <tr style="border-bottom: 1px solid var(--border-color, #e2e8f0); ${rowOpacity}">
            <td style="padding: 0.85rem 1rem; font-weight: 800; font-size: 0.82rem; color: var(--text-primary, #0f172a);">#${eng.empId}</td>
            <td style="padding: 0.85rem 1rem;">
              <div style="font-weight: 700; font-size: 0.85rem; color: var(--text-primary, #0f172a);">${eng.name} ${isInactive ? '<span style="color:#ef4444; font-size:0.68rem;">(Inactive)</span>' : ''}</div>
              <div style="font-size: 0.72rem; color: var(--text-muted, #64748b);">${eng.email} • 📞 ${eng.phone}</div>
            </td>
            <td style="padding: 0.85rem 1rem; font-size: 0.8rem; font-weight: 600; color: var(--text-secondary, #475569);">📍 ${eng.baseLocation}</td>
            <td style="padding: 0.85rem 1rem;">
              <div style="display: flex; flex-wrap: wrap; gap: 4px; max-width: 320px;">
                ${districtsBadge || '<span style="color:var(--text-muted); font-size: 0.72rem;">No districts</span>'}
              </div>
            </td>
            <td style="padding: 0.85rem 1rem; font-size: 0.8rem;">
              <span class="badge" style="background: ${isInactive ? 'rgba(239,68,68,0.1)' : 'rgba(16,185,129,0.1)'}; color: ${isInactive ? '#ef4444' : '#10b981'}; font-weight: 800; padding: 0.2rem 0.5rem; border-radius: 6px;">${isInactive ? 'Off' : 'On'}</span>
              <div style="font-size: 0.7rem; color: var(--text-muted, #64748b); margin-top: 2px;">${eng.homeGps ? 'Base saved' : 'No base location'}</div>
            </td>
            <td style="padding: 0.85rem 1rem; text-align: right;">
              <div style="display: flex; align-items: center; justify-content: flex-end; gap: 0.35rem; flex-wrap: wrap;">
                <button type="button" onclick="window.adminViews.openEditEngineerModal('${eng.empId}')" class="btn btn-xs btn-outline" style="font-size: 0.68rem; font-weight: 700; padding: 0.2rem 0.45rem; cursor: pointer;" title="Edit Profile">
                  <i class="fas fa-pen-to-square"></i> Edit
                </button>
                <button type="button" onclick="window.adminViews.openAssignDistrictsModal('${eng.empId}')" class="btn btn-xs btn-outline" style="font-size: 0.68rem; font-weight: 700; padding: 0.2rem 0.45rem; cursor: pointer;" title="Assign Districts">
                  <i class="fas fa-map-pin"></i> Districts
                </button>
                <button type="button" onclick="window.adminViews.openResetPinModal('${eng.empId}')" class="btn btn-xs btn-outline" style="font-size: 0.68rem; font-weight: 700; color: #f59e0b; border-color: rgba(245,158,11,0.3); padding: 0.2rem 0.45rem; cursor: pointer;" title="Reset PIN">
                  <i class="fas fa-key"></i> Password
                </button>
                <button type="button" onclick="window.adminViews.toggleEngineerLogin('${eng.empId}', ${isInactive})" class="btn btn-xs btn-outline" style="font-size: 0.68rem; font-weight: 700; padding: 0.2rem 0.45rem; cursor: pointer;">${isInactive ? '<i class="fas fa-user-check"></i> Switch on' : '<i class="fas fa-user-slash"></i> Switch off'}</button>
              </div>
            </td>
          </tr>
        `;
      });

      return `
        <div style="display: flex; justify-content: flex-end; margin-bottom: 0.6rem;"><button type="button" class="btn btn-primary btn-sm" onclick="window.adminViews.downloadEngineerSheet()" title="Districts and their engineers, engineers with phone and base, schools handled"><i class="fas fa-file-excel"></i> Download Excel</button></div>
        <div style="background: var(--bg-card, #ffffff); border: 1px solid var(--border-color, #e2e8f0); border-radius: 14px; overflow: hidden; box-shadow: var(--shadow-xs, 0 1px 3px rgba(0,0,0,0.05));">
          <div style="overflow-x: auto;">
            <table style="width: 100%; border-collapse: collapse; text-align: left;">
              <thead>
                <tr style="background: var(--bg-main, #f8fafc); border-bottom: 1px solid var(--border-color, #e2e8f0); font-size: 0.72rem; font-weight: 800; text-transform: uppercase; color: var(--text-muted, #64748b);">
                  <th style="padding: 0.75rem 1rem;">Emp ID</th>
                  <th style="padding: 0.75rem 1rem;">Engineer</th>
                  <th style="padding: 0.75rem 1rem;">Base</th>
                  <th style="padding: 0.75rem 1rem;">Assigned Districts</th>
                  <th style="padding: 0.75rem 1rem;">Login</th>
                  <th style="padding: 0.75rem 1rem; text-align: right;">Actions</th>
                </tr>
              </thead>
              <tbody>${engRows}</tbody>
            </table>
          </div>
        </div>
      `;
    }

    // ═══════════════════════════════════════════════════════
    // TAB 3: SCHOOL & AI DIRECTORY (with SEARCH BAR & CRUD)
    // ═══════════════════════════════════════════════════════
    handleSchoolSearch(val) {
      this.schoolSearchQuery = val || '';
      this.updateSchoolTable();
    }

    handleSchoolDistrictFilter(val) {
      this.schoolDistrictFilter = val || 'ALL';
      this.updateSchoolTable();
    }

    handleSchoolCategoryFilter(val) {
      this.schoolCategoryFilter = val || 'ALL';
      this.updateSchoolTable();
    }

    handleSchoolBlockFilter(val) {
      this.schoolBlockFilter = val || 'ALL';
      this.updateSchoolTable();
    }

    clearSchoolFilters() {
      this.schoolSearchQuery = '';
      this.schoolDistrictFilter = 'ALL';
      this.schoolBlockFilter = 'ALL';
      this.schoolCategoryFilter = 'ALL';
      const searchInput = document.getElementById('adminSchoolSearchInput');
      const distSelect = document.getElementById('adminSchoolDistrictFilter');
      const blockSelect = document.getElementById('adminSchoolBlockFilter');
      const catSelect = document.getElementById('adminSchoolCategoryFilter');
      if (searchInput) searchInput.value = '';
      if (distSelect) distSelect.value = 'ALL';
      if (blockSelect) blockSelect.value = 'ALL';
      if (catSelect) catSelect.value = 'ALL';
      this.updateSchoolTable();
    }

    getFilteredSchools() {
      const store = window.adminStore || {};
      let schools = (store.state && Array.isArray(store.state.schoolsMaster)) ? store.state.schoolsMaster : [];
      const q = (this.schoolSearchQuery || '').trim().toLowerCase();
      const dist = this.schoolDistrictFilter || 'ALL';
      const block = this.schoolBlockFilter || 'ALL';
      const cat = this.schoolCategoryFilter || 'ALL';

      if (q) {
        schools = schools.filter(s => {
          return (s.schoolName && String(s.schoolName).toLowerCase().includes(q)) ||
                 (s.udise && String(s.udise).toLowerCase().includes(q)) ||
                 (s.district && String(s.district).toLowerCase().includes(q)) ||
                 (s.block && String(s.block).toLowerCase().includes(q)) ||
                 (s.aiName && String(s.aiName).toLowerCase().includes(q)) ||
                 (s.aiPhone && String(s.aiPhone).toLowerCase().includes(q)) ||
                 (s.category && String(s.category).toLowerCase().includes(q));
        });
      }

      if (dist !== 'ALL') {
        schools = schools.filter(s => s.district && s.district.toLowerCase() === dist.toLowerCase());
      }

      if (block !== 'ALL') {
        schools = schools.filter(s => s.block && s.block.toLowerCase() === block.toLowerCase());
      }

      if (cat !== 'ALL') {
        schools = schools.filter(s => s.category && s.category.toUpperCase() === cat.toUpperCase());
      }

      return schools;
    }

    renderSchoolRows(schools) {
      if (!schools || schools.length === 0) {
        return `
          <tr>
            <td colspan="6" style="text-align: center; padding: 2.5rem 1rem; color: var(--text-muted, #64748b);">
              <i class="fas fa-school-circle-xmark" style="font-size: 2.2rem; color: #94a3b8; margin-bottom: 0.6rem; display: block;"></i>
              <div style="font-weight: 700; font-size: 0.95rem; color: var(--text-primary, #0f172a); margin-bottom: 0.25rem;">No Matching Schools Found</div>
              <div style="font-size: 0.78rem; margin-bottom: 0.85rem;">No records matched your search query or selected filters.</div>
              <button type="button" onclick="window.adminViews.clearSchoolFilters()" class="btn btn-sm btn-primary" style="font-weight: 700; border-radius: 8px; font-size: 0.78rem; cursor: pointer;">
                <i class="fas fa-rotate-left"></i> Clear All Filters
              </button>
            </td>
          </tr>
        `;
      }

      return schools.map(s => {
        const catColor = { 'PUPS': '#d97706', 'PUMS': '#2563eb', 'GHSS': '#8b5cf6', 'HSS': '#059669', 'GHS': '#0ea5e9' }[s.category] || '#64748b';
        return `
          <tr style="border-bottom: 1px solid var(--border-color, #e2e8f0);">
            <td style="padding: 0.8rem 1rem; font-family: monospace; font-size: 0.78rem; font-weight: 800; color: #2563eb;">${s.udise}</td>
            <td style="padding: 0.8rem 1rem;">
              <div style="font-weight: 700; font-size: 0.82rem; color: var(--text-primary, #0f172a);">${s.schoolName}</div>
              <div style="font-size: 0.7rem; color: var(--text-muted, #64748b);">${s.district} • Block: ${s.block}</div>
            </td>
            <td style="padding: 0.8rem 1rem;">
              <span style="background: rgba(${catColor === '#d97706' ? '217,119,6' : catColor === '#2563eb' ? '37,99,235' : catColor === '#8b5cf6' ? '139,92,246' : '5,150,105'},0.1); color: ${catColor}; font-size: 0.72rem; font-weight: 800; padding: 0.18rem 0.5rem; border-radius: 6px;">${s.category}</span>
            </td>
            <td style="padding: 0.8rem 1rem;">
              <span style="background: ${s.labCount > 1 ? 'rgba(139,92,246,0.1)' : 'var(--bg-main, #f1f5f9)'}; color: ${s.labCount > 1 ? '#8b5cf6' : 'var(--text-secondary)'}; font-size: 0.72rem; font-weight: 800; padding: 0.18rem 0.5rem; border-radius: 6px;">
                ${s.labCount} ${s.labCount > 1 ? 'Labs (' + (s.labCount*10) + ' PCs)' : 'Lab'}
              </span>
            </td>
            <td style="padding: 0.8rem 1rem;">
              <div style="font-weight: 700; font-size: 0.8rem; color: var(--text-primary, #0f172a);">${s.aiName}</div>
              <div style="font-size: 0.68rem; color: var(--text-muted);">AI (Administrator-cum-Instructor)</div>
              ${s.aiAlsoHandlesUdises && s.aiAlsoHandlesUdises.length > 0 ? '<span style="font-size: 0.63rem; color: #8b5cf6; font-weight: 700;">★ Multi-school AI</span>' : ''}
            </td>
            <td style="padding: 0.8rem 1rem; text-align: right;">
              <div style="display: flex; align-items: center; justify-content: flex-end; gap: 0.35rem; flex-wrap: wrap;">
                <a href="tel:${s.aiPhone}" class="btn btn-xs btn-outline" style="font-size: 0.68rem; font-weight: 700; padding: 0.2rem 0.45rem; text-decoration: none; cursor: pointer;">
                  <i class="fas fa-phone"></i> ${s.aiPhone}
                </a>
                <button type="button" onclick="window.adminViews.openEditSchoolModal('${s.udise}')" class="btn btn-xs btn-outline" style="font-size: 0.68rem; font-weight: 700; padding: 0.2rem 0.45rem; cursor: pointer;">
                  <i class="fas fa-pen"></i> Edit
                </button>
                <button type="button" onclick="window.adminViews.confirmDeleteSchool('${s.udise}')" class="btn btn-xs btn-outline" style="font-size: 0.68rem; font-weight: 700; color: #ef4444; border-color: rgba(239,68,68,0.3); padding: 0.2rem 0.45rem; cursor: pointer;">
                  <i class="fas fa-trash"></i>
                </button>
              </div>
            </td>
          </tr>
        `;
      }).join('');
    }

    updateSchoolTable() {
      const tbody = document.getElementById('adminSchoolTableBody');
      const badge = document.getElementById('adminSchoolCountBadge');
      const summary = document.getElementById('adminSchoolCountSummary');
      const blockSelect = document.getElementById('adminSchoolBlockFilter');
      const store = window.adminStore || {};
      const allSchools = (store.state && Array.isArray(store.state.schoolsMaster)) ? store.state.schoolsMaster : [];
      const totalOriginal = allSchools.length;

      // Dynamically sync available blocks dropdown
      if (blockSelect) {
        const blocksSource = this.schoolDistrictFilter !== 'ALL' 
          ? allSchools.filter(s => s.district && s.district.toLowerCase() === this.schoolDistrictFilter.toLowerCase())
          : allSchools;
        const availableBlocks = [...new Set(blocksSource.map(s => (s.block || '').trim()).filter(b => b))].sort();
        
        // Check if current filter is valid in new district
        if (this.schoolBlockFilter !== 'ALL' && !availableBlocks.some(b => b.toLowerCase() === this.schoolBlockFilter.toLowerCase())) {
          this.schoolBlockFilter = 'ALL';
        }

        const blockOptsHtml = `<option value="ALL" ${this.schoolBlockFilter === 'ALL' ? 'selected' : ''}>All Blocks${availableBlocks.length > 0 ? ' (' + availableBlocks.length + ')' : ''}</option>` +
          availableBlocks.map(b => `<option value="${b}" ${this.schoolBlockFilter.toLowerCase() === b.toLowerCase() ? 'selected' : ''}>${b}</option>`).join('');
        blockSelect.innerHTML = blockOptsHtml;
      }

      const filtered = this.getFilteredSchools();

      if (tbody) {
        tbody.innerHTML = this.renderSchoolRows(filtered);
      }
      if (badge) {
        badge.innerHTML = `<i class="fas fa-list-check" style="color: #2563eb;"></i> Directory Records: <strong>${filtered.length}</strong> / ${totalOriginal} Schools`;
      }
      if (summary) {
        summary.innerHTML = `Showing <strong>${filtered.length}</strong> of <strong>${totalOriginal}</strong> schools in directory`;
      }
    }

    // ═══════════════════════════════════════════════════════
    // APP SETTINGS (Reporting Head)
    // ═══════════════════════════════════════════════════════
    async loadDriveStatus() {
      const el = document.getElementById('adminDriveStatus');
      if (!el) return;
      try {
        const d = await (await window.authStore.authFetch('/api/drive/status', { cache: 'no-store' })).json();
        if (!d.success) throw new Error(d.error);
        el.textContent = (d.connected ? 'New photos are saved to the Google Drive of ' + d.email + '.' : 'Google Drive is NOT connected: photos are kept in Cloudflare, which has little free space.') +
          (d.earlier && d.earlier.length ? ' Older photos are also read from: ' + d.earlier.join(', ') + '.' : '') +
          (d.ready ? '' : ' One-time setup is still needed before the Connect button appears.') +
          ' Photos only in Cloudflare: ' + d.waiting + '.' + (d.copied ? ' Copied to Drive, Cloudflare copy still kept: ' + d.copied + '.' : '') +
          (d.error ? ' Last problem (' + new Date(d.errorAt).toLocaleString('en-IN') + '): ' + d.error : '');
        const connect = document.getElementById('adminDriveConnect');
        if (connect) { connect.style.display = d.ready ? '' : 'none'; connect.querySelector('span').textContent = d.connected ? 'Change Google account' : 'Connect Google Drive'; }
        const off = document.getElementById('adminDriveOff');
        if (off) off.style.display = d.connected ? '' : 'none';
        const btn = document.getElementById('adminDriveMove');
        if (btn) btn.style.display = d.connected ? '' : 'none';
      } catch (e) { el.textContent = 'Could not check photo storage.'; }
    }

    async connectDrive() {
      try {
        const d = await (await window.authStore.authFetch('/api/drive/connect', { method: 'POST' })).json();
        if (!d.success) return alert(d.error);
        window.location.href = d.url;   // Google's own page: choose the account and allow
      } catch (e) { alert('Could not start. Check your connection.'); }
    }

    async disconnectDrive() {
      if (!confirm('Stop saving new photos to Google Drive? Photos already there still open.')) return;
      await window.authStore.authFetch('/api/drive/disconnect', { method: 'POST' });
      this.loadDriveStatus();
    }

    async movePhotosToDrive() {
      const el = document.getElementById('adminDriveStatus');
      if (el) el.textContent = 'Arranging photos...';
      try {
        const d = await (await window.authStore.authFetch('/api/drive/move', { method: 'POST' })).json();
        alert(d.left ? 'Filed ' + d.moved + ' photo(s). ' + d.left + ' still to do: press the button again.' : d.error ? 'Stopped: ' + d.error : d.moved ? 'Filed ' + d.moved + ' photo(s). All ticket folders are complete.' : 'All ticket folders are already complete.');
      } catch (e) { alert('Could not copy. Check your connection.'); }
      this.loadDriveStatus();
    }

    renderSettingsTab() {
      setTimeout(() => this.loadAccountsTable(), 80);
      setTimeout(() => this.loadAllocationTable(), 120);
      setTimeout(() => this.loadBackups(), 200);
      setTimeout(() => this.loadDriveStatus(), 160);
      const S = window.appSettings;
      if (!S) return '<div style="padding: 1.5rem;">Settings are not available.</div>';
      if (!S.loaded) { S.load().then(() => { if (this.currentTab === 'settings') this.render(); }); return '<div style="padding: 1.5rem; color: var(--text-muted, #64748b);">Loading settings...</div>'; }
      const v = S.values;
      const districts = (window.schoolDb && window.schoolDb.ready) ? window.schoolDb.districts : [];
      const card = (title, intro, body) => '<div style="background: var(--bg-card, #ffffff); border: 1px solid var(--border-color, #e2e8f0); border-radius: 14px; overflow: hidden; margin-bottom: 1rem;">' +
        '<div style="padding: 0.9rem 1.25rem; background: var(--bg-main, #f8fafc); border-bottom: 1px solid var(--border-color, #e2e8f0);"><div style="font-weight: 800;">' + title + '</div><div style="font-size: 0.78rem; color: var(--text-muted, #64748b); margin-top: 0.15rem;">' + intro + '</div></div>' +
        '<div style="padding: 0.4rem 1.25rem;">' + body + '</div></div>';
      const row = (label, help, control) => '<div style="display: flex; align-items: center; gap: 1rem; flex-wrap: wrap; padding: 0.8rem 0; border-bottom: 1px solid var(--border-color, #f1f5f9);">' +
        '<div style="flex: 1 1 260px;"><div style="font-weight: 700; font-size: 0.88rem;">' + label + '</div><div style="font-size: 0.75rem; color: var(--text-muted, #64748b); line-height: 1.4;">' + help + '</div></div>' + control + '</div>';
      const num = (id, val, min, max, step) => '<input type="number" id="' + id + '" value="' + val + '" min="' + min + '" max="' + max + '" step="' + step + '" style="width: 110px; height: 38px; border-radius: 8px; border: 1.5px solid var(--border-color, #cbd5e1); padding: 0 0.6rem; font-size: 0.9rem; font-weight: 700;">';
      const sw = (id, on) => '<label style="display: inline-flex; align-items: center; gap: 0.45rem; font-weight: 700; font-size: 0.85rem; cursor: pointer;"><input type="checkbox" id="' + id + '" ' + (on ? 'checked' : '') + ' style="width: 20px; height: 20px; cursor: pointer;"> <span>On</span></label>';
      const aiOn = v.features.aiContacts && v.contacts.engineersSeeAi;
      const hmOn = v.features.hmContacts && v.contacts.engineersSeeHm;
      const labels = { 'distance.roadFactor': 'Road-distance factor', 'distance.ratePerKm': 'Rate per km', 'distance.dailyTarget': 'Daily call target', 'contacts.engineersSeeAi': 'AI contacts (data)', 'contacts.engineersSeeHm': 'HM contacts (data)', 'contacts.engineersCanReport': 'Engineers can report', 'contacts.engineersCanEdit': 'Engineers can add or edit HM and AI numbers', 'contacts.engineersOtherDistricts': 'Other districts for engineers', 'accounts.allowSignup': 'Self-signup', 'accounts.sessionMinutes': 'Idle sign-out (min)', 'accounts.tokenHours': 'Login lifetime (h)', 'accounts.minPasswordLength': 'Shortest password', 'accounts.maxFailedLogins': 'Wrong passwords allowed', 'allocation.auto': 'Automatic allocation', 'company.companyName': 'Company name', 'company.projectName': 'Project name', 'features.engineerImport': 'Import calls for engineers', 'features.routePlanner': 'Route planner', 'features.distanceFinder': 'Distance finder', 'features.aiContacts': 'AI contacts', 'features.hmContacts': 'HM contacts' };
      const show = (x) => (x === true ? 'on' : x === false ? 'off' : x === '' ? '(own district)' : x);
      const hist = (S.meta.history || []).slice(0, 5).map(h => '<div style="font-size: 0.78rem; padding: 0.35rem 0; border-top: 1px solid var(--border-color, #f1f5f9);"><strong>' + h.byName + '</strong> &middot; ' + new Date(h.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) + (h.reset ? ' &middot; <em>reset to standard values</em>' : '') +
        '<div style="color: var(--text-muted, #64748b);">' + h.diff.map(d => (labels[d.key] || d.key) + ': ' + show(d.from) + ' to ' + show(d.to)).join(' &middot; ') + '</div></div>').join('');

      const page = '<div style="max-width: 860px;">' +
        card('Distance and travel', 'Used for every distance, conveyance amount and the daily target.',
          row('Road-distance factor', 'Estimated road km = straight-line km times this number. Raise it if estimates run low. Exact road distances (the button in the finder) ignore it.', num('setRoadFactor', v.distance.roadFactor, 1, 2.5, 0.05)) +
          row('Conveyance rate per km (Rs)', 'Used for engineers who have not set their own rate in their profile. Distances themselves are always measured from each engineer\'s base location on the map (see Engineer accounts below).', num('setRate', v.distance.ratePerKm, 0, 100, 0.5)) +
          row('Daily call target', 'Calls an engineer should complete per day (shown on the dashboard and in reports). An engineer\'s own target in their profile still wins.', num('setTarget', v.distance.dailyTarget, 1, 50, 1))) +
        card('Contacts and data', 'Who can see and correct phone numbers. You, the Reporting Head, always can. Switching a contact list off also stops the server from giving it to engineers.',
          row('AI contacts for engineers', 'Show the AI name and Call / WhatsApp buttons on tickets, routes and the finder.', sw('setAi', aiOn)) +
          row('Headmaster (HM) contacts for engineers', 'Show the headmaster name and Call / WhatsApp buttons.', sw('setHm', hmOn)) +
          row('Engineers can add or edit HM and AI numbers', 'Engineers save HM and AI numbers of their own district directly. Every change is kept with who made it and when; you can see it in the corrections download.', sw('setEdit', v.contacts.engineersCanEdit)) +
          row('Engineers can report wrong numbers and locations', 'Shows the flag buttons. Reports appear on the "School & AI Contact Directory" tab.', sw('setReport', v.contacts.engineersCanReport)) +
          row('Engineers can open other districts\' contacts', 'Off = an engineer sees contacts of their own district only.', sw('setOther', v.contacts.engineersOtherDistricts))) +
        card('Accounts and login', 'Who can create an account, how long a login lasts and how strict passwords are.',
          row('Allow people to create their own account', 'Off = only you can add engineers (recommended). On = a "Create New Account" button shows on the login screen and anyone can register as an engineer for any district.', sw('setSignup', v.accounts.allowSignup)) +
          row('Sign out after being idle (minutes)', 'An engineer who does nothing for this long must sign in again.', num('setSessionMin', v.accounts.sessionMinutes, 5, 480, 5)) +
          row('Longest a login lasts (hours)', 'Even an active engineer must sign in again after this long.', num('setTokenHours', v.accounts.tokenHours, 1, 72, 1)) +
          row('Shortest password allowed (characters)', 'Applies to new accounts, password resets and passwords you set.', num('setMinPw', v.accounts.minPasswordLength, 8, 20, 1)) +
          row('Wrong passwords before an account is locked', 'After this many wrong passwords in 15 minutes the account is locked for a while.', num('setMaxFails', v.accounts.maxFailedLogins, 3, 30, 1))) +
        '<div style="background: var(--bg-card, #ffffff); border: 1px solid var(--border-color, #e2e8f0); border-radius: 14px; overflow: hidden; margin-bottom: 1rem;">' +
          '<div style="padding: 0.9rem 1.25rem; background: var(--bg-main, #f8fafc); border-bottom: 1px solid var(--border-color, #e2e8f0);"><div style="font-weight: 800;">Engineer accounts</div><div style="font-size: 0.78rem; color: var(--text-muted, #64748b); margin-top: 0.15rem;">Switch a login off or on, or give someone a new password. A switched-off engineer is signed out within seconds. These buttons act at once and do not need Save.</div>' +
            '<div style="display: flex; gap: 0.5rem; flex-wrap: wrap; margin-top: 0.7rem;"><button type="button" class="btn btn-outline btn-sm" onclick="window.adminViews.downloadEngineerSheet()"><i class="fas fa-file-excel"></i> Download engineers &amp; schools (Excel)</button><button type="button" class="btn btn-outline btn-sm" onclick="window.adminViews.downloadAccountsBackup()"><i class="fas fa-floppy-disk"></i> Back up accounts (JSON)</button></div></div>' +
          '<div style="overflow-x: auto;"><table style="width: 100%; border-collapse: collapse; text-align: left;"><thead><tr style="font-size: 0.72rem; font-weight: 800; text-transform: uppercase; color: var(--text-muted, #64748b);"><th style="padding: 0.6rem 1rem;">Name</th><th style="padding: 0.6rem 1rem;">Employee ID</th><th style="padding: 0.6rem 1rem;">District</th><th style="padding: 0.6rem 1rem;">Base location (GPS)</th><th style="padding: 0.6rem 1rem;">Login</th><th style="padding: 0.6rem 1rem; text-align: right;">Actions</th></tr></thead><tbody id="adminAccountsBody"><tr><td colspan="6" style="padding: 1rem; color: var(--text-muted, #64748b);">Loading...</td></tr></tbody></table></div></div>' +
        card('Photo storage', 'Where site photos and HM report sheets are kept.',
          '<div style="padding: 0.8rem 0;"><div id="adminDriveStatus" style="font-size: 0.85rem; line-height: 1.5;">Checking...</div>' +
          '<div style="display: flex; gap: 0.5rem; flex-wrap: wrap; margin-top: 0.6rem;"><button type="button" class="btn btn-primary btn-sm" id="adminDriveConnect" style="display: none;" onclick="window.adminViews.connectDrive()"><i class="fab fa-google-drive"></i> <span>Connect Google Drive</span></button>' +
          '<button type="button" class="btn btn-outline btn-sm" id="adminDriveOff" style="display: none;" onclick="window.adminViews.disconnectDrive()">Stop using Drive</button></div>' +
          '<button type="button" class="btn btn-outline btn-sm" id="adminDriveMove" style="display: none; margin-top: 0.6rem;" onclick="window.adminViews.movePhotosToDrive()">Arrange photos in Drive</button></div>') +
        card('Backups', 'Tickets, owners, accounts, corrections, settings and defects are copied every night at 2 am; the last 14 copies are kept.',
          '<div id="adminBackupBox" style="font-size: 0.85rem; color: var(--text-muted, #64748b); padding: 0.8rem 0;">Loading...</div>') +
        card('Report heading', 'The first line of every engineer\'s daily WhatsApp report. Engineers no longer type this themselves.',
          row('Company name', 'For example KS Smart Solutions.', '<input type="text" id="setCompanyName" value="' + String(v.company.companyName).replace(/"/g, '&quot;') + '" maxlength="80" style="width: 260px; max-width: 100%; height: 38px; border-radius: 8px; border: 1.5px solid var(--border-color, #cbd5e1); padding: 0 0.6rem; font-size: 0.9rem;">') +
          row('Project name', 'For example Tamil Nadu School Project.', '<input type="text" id="setProjectName" value="' + String(v.company.projectName).replace(/"/g, '&quot;') + '" maxlength="80" style="width: 260px; max-width: 100%; height: 38px; border-radius: 8px; border: 1.5px solid var(--border-color, #cbd5e1); padding: 0 0.6rem; font-size: 0.9rem;">')) +
        card('Ticket allocation', 'Districts covered by two or more engineers: each ticket goes to the engineer whose base is nearest to the school.',
          row('Allocate new tickets automatically', 'On = every new ticket in a shared district gets an owner straight away. Off = tickets stay unassigned until you use Team plan. Tickets you or the team already assigned are never changed.', sw('setAllocAuto', v.allocation.auto)) +
          '<div style="padding: 0.8rem 0;"><div style="font-weight: 700; font-size: 0.88rem; margin-bottom: 0.15rem;">Base locations of engineers in shared districts</div>' +
          '<div style="font-size: 0.75rem; color: var(--text-muted, #64748b); margin-bottom: 0.5rem;">The split needs each engineer&#39;s starting point. Type a 6-digit pincode (the centre of that pincode&#39;s schools is used) or coordinates like 13.0827, 80.2707, then Save. Or pick the spot on the map. Without a base an engineer gets no tickets by distance.</div>' +
          '<div id="adminAllocBody" style="font-size: 0.85rem; color: var(--text-muted, #64748b);">Loading...</div>' +
          '<div style="display: flex; gap: 0.5rem; flex-wrap: wrap; align-items: center; margin-top: 0.75rem;">' +
            '<button type="button" class="btn btn-primary btn-sm" onclick="window.teamPlan && window.teamPlan.allocateAll()"><i class="fas fa-bolt"></i> Auto-allocate all open tickets now</button>' +
            '<button type="button" class="btn btn-outline btn-sm" onclick="window.openTeamPlan && window.openTeamPlan()"><i class="fas fa-people-arrows"></i> Open Team plan</button>' +
            '<span id="adminAllocStatus" style="font-size: 0.82rem; font-weight: 700;"></span></div></div>') +
        card('Features for engineers', 'Switch parts of the app off for engineers. They disappear from the menus.',
          row('Import calls (Excel or photo)', 'Off = only you, the Reporting Head, can import calls. Turn it on to give engineers the Import calls button in their menu.', sw('setImport', v.features.engineerImport)) +
          row('Route planner', 'Multi-stop route planning and the conveyance calculation.', sw('setRoute', v.features.routePlanner)) +
          row('Distance finder', 'The school directory with distances, AI contacts and visit plans.', sw('setFinder', v.features.distanceFinder))) +
        '<div style="display: flex; align-items: center; gap: 0.6rem; flex-wrap: wrap; margin: 0.25rem 0 1rem;">' +
          '<button type="button" class="btn btn-primary" style="font-weight: 800;" onclick="window.adminViews.saveSettings()"><i class="fas fa-floppy-disk"></i> Save changes</button>' +
          '<button type="button" class="btn btn-outline" onclick="window.adminViews.resetSettings()">Reset to standard values</button>' +
          '<span id="adminSettingsStatus" style="font-size: 0.82rem; font-weight: 700;"></span></div>' +
        '<div style="font-size: 0.78rem; color: var(--text-muted, #64748b); margin-bottom: 0.5rem;">' + (S.meta.updatedAt ? 'Last changed by <strong>' + S.meta.updatedBy + '</strong> on ' + new Date(S.meta.updatedAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'No changes yet: standard values are in use.') + ' Engineers get new settings when they next open the app or return to it.</div>' +
        (hist ? '<div style="background: var(--bg-card, #ffffff); border: 1px solid var(--border-color, #e2e8f0); border-radius: 14px; padding: 0.75rem 1.25rem;"><div style="font-weight: 800; font-size: 0.85rem; margin-bottom: 0.25rem;">Recent changes</div>' + hist + '</div>' : '') +
        '</div>';
      return window.settingsLayout ? window.settingsLayout(page) : page;   // categories like Windows Settings
    }

    /** Excel: one sheet of engineers, one sheet of the schools (with ticket counts) each engineer handles. */
    async downloadEngineerSheet() {
      if (!window.XLSX && window.loadLib) await window.loadLib('xlsx');
      if (!window.authStore || !window.XLSX) { alert('The Excel library could not be loaded. Check your connection and try again.'); return; }
      await window.authStore.refreshUsers();
      const dk = (d) => (window.districtKey ? window.districtKey(d) : String(d || '').toLowerCase());
      const canon = (d) => (window.canonicalDistrict ? window.canonicalDistrict(d) : d);
      const calls = (window.appStore && window.appStore.calls) || [];
      const engs = window.authStore.users.filter(u => u.role === 'FIELD_ENGINEER');
      const engRows = [], schoolRows = [], byDistrict = new Map();
      engs.forEach(u => {
        const names = [...new Set([u.district].concat(u.districts || []).filter(Boolean).map(canon))];
        names.forEach(n => { const l = byDistrict.get(n) || []; l.push(u.name + (u.disabled ? ' (switched off)' : '') + (u.contactNo ? ' ' + u.contactNo : '')); byDistrict.set(n, l); });
        const keys = new Set(names.map(dk));
        const mine = calls.filter(c => keys.has(dk(c.district)));
        const open = mine.filter(c => c.status !== 'Completed').length;
        const bySchool = new Map();
        mine.forEach(c => {
          const k = (c.udise || '') + '|' + (c.schoolName || '');
          const r = bySchool.get(k) || { Engineer: u.name, 'Employee ID': u.empId, District: canon(c.district), Block: c.block || '', UDISE: c.udise || '', School: c.schoolName || '', Tickets: 0, Open: 0 };
          r.Tickets++; if (c.status !== 'Completed') r.Open++;
          bySchool.set(k, r);
        });
        schoolRows.push(...bySchool.values());
        engRows.push({ Name: u.name, 'Employee ID': u.empId, Email: u.email || '', Phone: u.contactNo || '', Districts: names.join(', '), 'Base location (GPS)': u.homeGps || '', Login: u.disabled ? 'Off' : 'On', Schools: bySchool.size, Tickets: mine.length, 'Open tickets': open });
      });
      schoolRows.sort((a, b) => a.Engineer.localeCompare(b.Engineer) || a.District.localeCompare(b.District) || a.Block.localeCompare(b.Block) || a.School.localeCompare(b.School));
      const wb = XLSX.utils.book_new();
      const w1 = XLSX.utils.json_to_sheet(engRows); w1['!cols'] = [28, 12, 30, 14, 44, 20, 8, 9, 9, 12].map(w => ({ wch: w }));
      const w2 = XLSX.utils.json_to_sheet(schoolRows); w2['!cols'] = [26, 12, 16, 18, 13, 46, 9, 7].map(w => ({ wch: w }));
      const distRows = [...byDistrict.entries()].sort((a, b) => String(a[0]).localeCompare(String(b[0]))).map(([d, l]) => ({ District: d, 'Number of engineers': l.length, Engineers: l.join('; ') }));
      const w0 = XLSX.utils.json_to_sheet(distRows.length ? distRows : [{ District: '', 'Number of engineers': 0, Engineers: '' }]); w0['!cols'] = [22, 12, 70].map(w => ({ wch: w }));
      XLSX.utils.book_append_sheet(wb, w0, 'Districts and engineers');
      XLSX.utils.book_append_sheet(wb, w1, 'Engineers');
      XLSX.utils.book_append_sheet(wb, w2, 'Schools handled');
      XLSX.writeFile(wb, 'Engineers_and_Schools_' + new Date().toISOString().slice(0, 10) + '.xlsx');
    }

    /** JSON copy of every account (names, IDs, districts, base locations, on/off). Passwords are never included. */
    async downloadAccountsBackup() {
      if (!window.authStore) return;
      await window.authStore.refreshUsers();
      const users = window.authStore.users.map(u => { const { passHash, password, ...rest } = u; return rest; });
      const blob = new Blob([JSON.stringify({ savedAt: new Date().toISOString(), note: 'Passwords are not included; set new ones in App Settings after restoring.', users }, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'Engineer_accounts_backup_' + new Date().toISOString().slice(0, 10) + '.json';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    }

    async loadBackups() {
      const box = document.getElementById('adminBackupBox');
      if (!box || !window.authStore) return;
      try {
        const res = await window.authStore.authFetch('/api/backups', { cache: 'no-store' });
        const d = await res.json();
        if (!res.ok) throw new Error(d.error || 'Could not load');
        const rows = d.backups.map(b => {
          const when = new Date(b.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
          const label = /^\d{4}-\d{2}-\d{2}$/.test(b.date) ? b.date : (b.date.startsWith('before-delete') ? 'Safety copy before a delete' : 'Safety copy before a restore');
          return '<tr style="border-top: 1px solid var(--border-color, #f1f5f9);"><td style="padding: 0.45rem 0.5rem; font-weight: 700;">' + label + '</td><td style="padding: 0.45rem 0.5rem;">' + when + '</td><td style="padding: 0.45rem 0.5rem;">' + (b.bytes / 1048576).toFixed(1) + ' MB</td>' +
            '<td style="padding: 0.45rem 0.5rem; text-align: right;"><button type="button" class="btn btn-xs btn-outline" onclick="window.adminViews.restoreBackup(\'' + b.date + '\')">Restore tickets</button></td></tr>';
        }).join('');
        box.innerHTML = '<div style="margin-bottom: 0.6rem;"><button type="button" class="btn btn-primary btn-sm" onclick="window.adminViews.backupNow()"><i class="fas fa-database"></i> Back up now</button> <span id="adminBackupMsg" style="margin-left: 0.5rem; font-weight: 700;"></span></div>' +
          (rows ? '<div style="overflow-x: auto;"><table style="width: 100%; border-collapse: collapse; text-align: left; font-size: 0.82rem;"><thead><tr style="font-size: 0.72rem; font-weight: 800; color: var(--text-muted, #64748b);"><th style="padding: 0.4rem 0.5rem;">Copy</th><th style="padding: 0.4rem 0.5rem;">Taken</th><th style="padding: 0.4rem 0.5rem;">Size</th><th></th></tr></thead><tbody>' + rows + '</tbody></table></div>' : 'No copy yet. Press Back up now, or wait for tonight.');
      } catch (e) { box.textContent = 'Could not load the backups: ' + e.message; }
    }

    async backupNow() {
      const msg = document.getElementById('adminBackupMsg');
      if (msg) msg.textContent = 'Copying...';
      try {
        const res = await window.authStore.authFetch('/api/backups/run', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
        const d = await res.json();
        if (!res.ok || d.success === false) throw new Error(d.error || 'Failed');
        await this.loadBackups();
        const m2 = document.getElementById('adminBackupMsg'); if (m2) { m2.style.color = '#047857'; m2.textContent = 'Done: ' + d.keys + ' items copied.'; }
      } catch (e) { if (msg) { msg.style.color = '#b91c1c'; msg.textContent = e.message; } }
    }

    async restoreBackup(date) {
      if (!confirm('Put ALL tickets back to how they were in the copy "' + date + '"?\n\nTickets added or changed since then will be lost on every phone. A safety copy of the current tickets is taken first, so you can undo this.')) return;
      const msg = document.getElementById('adminBackupMsg');
      if (msg) { msg.style.color = ''; msg.textContent = 'Restoring...'; }
      try {
        const res = await window.authStore.authFetch('/api/backups/restore-calls', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ date }) });
        const d = await res.json();
        if (!res.ok || d.success === false) throw new Error(d.error || 'Failed');
        if (window.appStore && window.appStore.fetchCloudCalls) await window.appStore.fetchCloudCalls(true);
        await this.loadBackups();
        const m2 = document.getElementById('adminBackupMsg'); if (m2) { m2.style.color = '#047857'; m2.textContent = d.restored + ' tickets restored.'; }
      } catch (e) { if (msg) { msg.style.color = '#b91c1c'; msg.textContent = e.message; } }
    }

    async loadAccountsTable() {
      const body = document.getElementById('adminAccountsBody');
      if (!body || !window.authStore) return;
      await window.authStore.refreshUsers();
      const list = window.authStore.users.filter(u => u.role === 'FIELD_ENGINEER');
      if (!list.length) { body.innerHTML = '<tr><td colspan="6" style="padding: 1rem; color: var(--text-muted, #64748b);">No engineer accounts yet.</td></tr>'; return; }
      body.innerHTML = list.map(u => {
        const emp = String(u.empId).replace(/'/g, "\\'");
        return '<tr style="border-top: 1px solid var(--border-color, #f1f5f9);"><td style="padding: 0.6rem 1rem; font-weight: 700;">' + u.name + '</td><td style="padding: 0.6rem 1rem;">' + u.empId + '</td><td style="padding: 0.6rem 1rem;">' + (u.district || '') + '</td>' +
          '<td style="padding: 0.6rem 1rem; font-size: 0.8rem;">' + (u.homeGps ? '<span style="font-family: monospace;">' + u.homeGps + '</span> <a href="https://www.google.com/maps/search/?api=1&query=' + u.homeGps + '" target="_blank" rel="noopener">map</a>' : '<span style="color: #b45309; font-weight: 700;">not set</span>') + '</td>' +
          '<td style="padding: 0.6rem 1rem; font-weight: 800; color: ' + (u.disabled ? '#b91c1c' : '#047857') + ';">' + (u.disabled ? 'Switched off' : 'Active') + '</td>' +
          '<td style="padding: 0.6rem 1rem; text-align: right; white-space: nowrap;"><button type="button" class="btn btn-xs btn-outline" style="margin-right: 0.35rem;" onclick="window.adminViews.setAccountBase(\'' + emp + '\')">Set base</button><button type="button" class="btn btn-xs btn-outline" style="margin-right: 0.35rem;" onclick="window.adminViews.toggleAccount(\'' + emp + '\', ' + (u.disabled ? 'false' : 'true') + ')">' + (u.disabled ? 'Switch on' : 'Switch off') + '</button>' +
          '<button type="button" class="btn btn-xs btn-outline" onclick="window.adminViews.resetAccountPassword(\'' + emp + '\')">New password</button></td></tr>';
      }).join('');
    }

    /** Engineers who share a district with another engineer, with the shared district names. */
    sharedEngineers() {
      const users = (window.authStore.users || []).filter(u => u.role === 'FIELD_ENGINEER' && !u.disabled);
      const key = d => (window.districtKey ? window.districtKey(d) : String(d || '').toLowerCase());
      const canon = d => (window.canonicalDistrict ? window.canonicalDistrict(d) : d);
      const byD = new Map();
      users.forEach(u => {
        const seen = new Set();
        [u.district].concat(u.districts || []).filter(Boolean).forEach(d => {
          const k = key(d);
          if (!k || seen.has(k)) return;
          seen.add(k);
          if (!byD.has(k)) byD.set(k, { name: canon(d), list: [] });
          byD.get(k).list.push(u);
        });
      });
      const rows = new Map();
      [...byD.values()].filter(x => x.list.length > 1).forEach(x => x.list.forEach(u => {
        if (!rows.has(u.id)) rows.set(u.id, { u, districts: [] });
        rows.get(u.id).districts.push(x.name);
      }));
      return [...rows.values()].sort((a, b) => a.districts[0].localeCompare(b.districts[0]) || a.u.name.localeCompare(b.u.name));
    }

    async loadAllocationTable() {
      const body = document.getElementById('adminAllocBody');
      if (!body || !window.authStore) return;
      await window.authStore.refreshUsers();
      const rows = this.sharedEngineers();
      if (!rows.length) { body.innerHTML = 'No district is covered by more than one engineer yet.'; return; }
      const have = rows.filter(r => r.u.homeGps).length;
      const idOf = u => 'allocIn_' + String(u.empId).replace(/\W/g, '_');
      const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
      body.innerHTML = '<div style="margin-bottom: 0.4rem; font-weight: 700; color: ' + (have === rows.length ? '#047857' : '#b45309') + ';">' + have + ' of ' + rows.length + ' engineers have a base saved.</div>' +
        '<div style="overflow-x: auto;"><table style="width: 100%; border-collapse: collapse; text-align: left;"><tbody>' + rows.map(r => {
          const emp = String(r.u.empId).replace(/'/g, "\\'");
          return '<tr style="border-top: 1px solid var(--border-color, #f1f5f9);"><td style="padding: 0.5rem 0.6rem 0.5rem 0; font-weight: 700; color: var(--text-primary, #0f172a);">' + esc(r.u.name) + '<div style="font-size: 0.72rem; font-weight: 600; color: var(--text-muted, #64748b);">' + esc(r.districts.join(', ')) + '</div></td>' +
            '<td style="padding: 0.5rem 0.6rem; font-size: 0.8rem; white-space: nowrap;">' + (r.u.homeGps ? '<span style="font-family: monospace; color: #047857;">' + esc(r.u.homeGps) + '</span>' : '<span style="color: #b45309; font-weight: 700;">not set</span>') + '</td>' +
            '<td style="padding: 0.5rem 0; white-space: nowrap;"><input type="text" id="' + idOf(r.u) + '" placeholder="Pincode or 13.08, 80.27" style="width: 150px; height: 34px; border-radius: 8px; border: 1.5px solid var(--border-color, #cbd5e1); padding: 0 0.5rem; font-size: 0.82rem;"> ' +
            '<button type="button" class="btn btn-primary btn-sm" onclick="window.adminViews.setBaseFor(\'' + emp + '\', \'text\')">Save</button> ' +
            '<button type="button" class="btn btn-outline btn-sm" onclick="window.adminViews.setBaseFor(\'' + emp + '\', \'map\')">Map</button></td></tr>';
        }).join('') + '</tbody></table></div>';
    }

    /** Save an engineer's base from a pincode, typed coordinates or the map, then read it back from the server to prove it was kept. */
    async setBaseFor(empId, mode) {
      const say = (t, ok) => { const s = document.getElementById('adminAllocStatus'); if (s) { s.textContent = t; s.style.color = ok ? '#047857' : '#b91c1c'; } };
      const u = (window.authStore.users || []).find(x => String(x.empId) === String(empId));
      if (!u) { say('Engineer not found.', false); return; }
      let gps = null;
      try {
        if (mode === 'map') {
          const cur = String(u.homeGps || '').split(',').map(parseFloat);
          const p = await window.mapPicker.pick({ district: u.district || '', lat: cur[0], lng: cur[1], title: 'Base location of ' + (u.name || 'this engineer') });
          if (!p) { say('Cancelled. Nothing saved.', false); return; }
          gps = p.lat + ',' + p.lng;
        } else {
          const el = document.getElementById('allocIn_' + String(u.empId).replace(/\W/g, '_'));
          const text = ((el && el.value) || '').trim();
          if (!text) { say('Type a pincode or coordinates first.', false); return; }
          if (/^\d{6}$/.test(text)) {
            const pts = window.schoolDb && window.schoolDb.byUdise ? [...window.schoolDb.byUdise.values()].filter(s => String(s.pincode || '').trim() === text && typeof s.lat === 'number') : [];
            if (!pts.length) { say('No school with pincode ' + text + ' has a location. Use the Map button instead.', false); return; }
            gps = (pts.reduce((a, s) => a + s.lat, 0) / pts.length).toFixed(6) + ',' + (pts.reduce((a, s) => a + s.lng, 0) / pts.length).toFixed(6);
          } else {
            const m = text.match(/(-?\d{1,2}\.\d{2,})\s*[,/ ]\s*(-?\d{2,3}\.\d{2,})/);
            if (!m) { say('Could not read that. Type a 6-digit pincode or coordinates like 13.0827, 80.2707.', false); return; }
            gps = m[1] + ',' + m[2];
          }
        }
        say('Saving...', true);
        await window.authStore.adminUpsertUser(empId, { homeGps: gps });
        await window.authStore.refreshUsers();
        const back = ((window.authStore.users || []).find(x => String(x.empId) === String(empId)) || {}).homeGps;
        if (!back) throw new Error('The server did not keep the base location. Please try again.');
        await this.loadAllocationTable();
        say('Saved for ' + u.name + ': ' + back + '.', true);
      } catch (e) { say(e.message, false); }
    }

    /** Reporting Head: save an engineer's base location on the map (paste coordinates or a Google Maps link; empty clears it). */
    async setAccountBase(empId) {
      const s = document.getElementById('adminSettingsStatus');
      if (window.mapPicker) {   // pick the engineer's spot on a map
        const u = (window.authStore.users || []).find(x => String(x.empId) === String(empId)) || {};
        const cur = String(u.homeGps || '').split(',').map(parseFloat);
        const p = await window.mapPicker.pick({ district: u.district || '', lat: cur[0], lng: cur[1], title: 'Base location of ' + (u.name || 'this engineer') });
        if (!p) return;
        try { await window.authStore.adminUpsertUser(empId, { homeGps: p.lat + ',' + p.lng }); await this.loadAccountsTable(); if (s) { s.textContent = 'Base location saved.'; s.style.color = '#047857'; } }
        catch (e) { if (s) { s.textContent = e.message; s.style.color = '#b91c1c'; } }
        return;
      }
      const text = window.prompt('Paste this engineer\'s base location from Google Maps (right-click the spot, click the numbers to copy), for example 10.8658, 79.7966. Leave empty to clear it.');
      if (text === null) return;
      const m = String(text).match(/(-?\d{1,2}\.\d{3,})\s*[,/ ]\s*(-?\d{2,3}\.\d{3,})/);
      if (text.trim() !== '' && !m) { if (s) { s.textContent = 'Could not read that location.'; s.style.color = '#b91c1c'; } return; }
      try { await window.authStore.adminUpsertUser(empId, { homeGps: m ? m[1] + ',' + m[2] : '' }); await this.loadAccountsTable(); if (s) { s.textContent = m ? 'Base location saved.' : 'Base location cleared.'; s.style.color = '#047857'; } }
      catch (e) { if (s) { s.textContent = e.message; s.style.color = '#b91c1c'; } }
    }

    async toggleAccount(empId, disabled) {
      const s = document.getElementById('adminSettingsStatus');
      try { await window.authStore.adminUpsertUser(empId, { disabled }); await this.loadAccountsTable(); if (s) { s.textContent = disabled ? 'Account switched off.' : 'Account switched on.'; s.style.color = '#047857'; } }
      catch (e) { if (s) { s.textContent = e.message; s.style.color = '#b91c1c'; } }
    }

    /** In-page message (browser pop-ups are blocked inside some app windows). */
    _toast(msg, ok) {
      const t = document.createElement('div');
      t.textContent = msg;
      t.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:130000;max-width:90vw;padding:.7rem 1rem;border-radius:10px;font-weight:700;font-size:.88rem;color:#fff;box-shadow:0 8px 24px rgba(0,0,0,.25);background:' + (ok ? '#047857' : '#b91c1c');
      document.body.appendChild(t);
      setTimeout(() => t.remove(), 5000);
    }

    async resetAccountPassword(empId) {
      const min = window.appSettings ? window.appSettings.minPassword() : 8;
      const u = (window.authStore.users || []).find(x => String(x.empId) === String(empId)) || {};
      this._showModal('adminPwModal', 'New password for ' + (u.name || 'engineer #' + empId), `
        <div style="display:flex;flex-direction:column;gap:.6rem;padding:.5rem 0">
          <label style="font-size:.78rem;font-weight:700">Password (at least ${min} characters). Give it to the engineer; they can change it after signing in.</label>
          <input type="text" id="adminPwInput" class="form-input" autocomplete="off" style="width:100%;padding:.5rem .6rem;border-radius:6px;border:1px solid var(--border-color);box-sizing:border-box">
          <div id="adminPwMsg" style="font-size:.8rem;font-weight:700"></div>
        </div>`, async () => {
        const pw = document.getElementById('adminPwInput').value;
        const msg = document.getElementById('adminPwMsg');
        if (pw.length < min) { msg.textContent = 'Too short: at least ' + min + ' characters.'; msg.style.color = '#b91c1c'; return; }
        msg.textContent = 'Saving...'; msg.style.color = '';
        try {
          await window.authStore.adminUpsertUser(empId, { password: pw });
          this._closeModal('adminPwModal');
          this._toast('New password saved for ' + (u.name || 'the engineer') + '.', true);
        } catch (e) { msg.textContent = e.message; msg.style.color = '#b91c1c'; }
      }, 'Save password');
      setTimeout(() => { const i = document.getElementById('adminPwInput'); if (i) i.focus(); }, 50);
    }

    async saveSettings() {
      const g = (id) => document.getElementById(id);
      const status = g('adminSettingsStatus');
      const say = (t, ok) => { if (status) { status.textContent = t; status.style.color = ok ? '#047857' : '#b91c1c'; } };
      const ai = g('setAi').checked, hm = g('setHm').checked;
      const change = {
        distance: { roadFactor: parseFloat(g('setRoadFactor').value), ratePerKm: parseFloat(g('setRate').value), dailyTarget: parseInt(g('setTarget').value, 10) },
        contacts: { engineersSeeAi: ai, engineersSeeHm: hm, engineersCanReport: g('setReport').checked, engineersCanEdit: g('setEdit').checked, engineersOtherDistricts: g('setOther').checked },
        features: { routePlanner: g('setRoute').checked, distanceFinder: g('setFinder').checked, aiContacts: ai, hmContacts: hm, engineerImport: g('setImport').checked },
        allocation: { auto: g('setAllocAuto').checked },
        company: { companyName: g('setCompanyName').value.trim(), projectName: g('setProjectName').value.trim() },
        accounts: { allowSignup: g('setSignup').checked, sessionMinutes: parseInt(g('setSessionMin').value, 10), tokenHours: parseInt(g('setTokenHours').value, 10), minPasswordLength: parseInt(g('setMinPw').value, 10), maxFailedLogins: parseInt(g('setMaxFails').value, 10) }
      };
      for (const k of ['roadFactor', 'ratePerKm', 'dailyTarget']) if (Number.isNaN(change.distance[k])) { say('Please fill in every number.', false); return; }
      for (const k of ['sessionMinutes', 'tokenHours', 'minPasswordLength', 'maxFailedLogins']) if (Number.isNaN(change.accounts[k])) { say('Please fill in every number.', false); return; }
      if (!change.company.companyName || !change.company.projectName) { say('Company name and project name cannot be empty.', false); return; }
      say('Saving...', true);
      try {
        const r = await window.appSettings.save(change);
        this.render();
        const s2 = document.getElementById('adminSettingsStatus');
        if (s2) { s2.textContent = r.changed ? 'Saved. ' + r.changed + ' setting' + (r.changed > 1 ? 's' : '') + ' changed.' : 'Nothing changed.'; s2.style.color = '#047857'; }
      } catch (e) { say(e.message, false); }
    }

    async resetSettings() {
      if (!window.confirm('Put every setting back to its standard value?')) return;
      try { await window.appSettings.reset(); this.render(); } catch (e) { const s = document.getElementById('adminSettingsStatus'); if (s) { s.textContent = e.message; s.style.color = '#b91c1c'; } }
    }

    renderSchoolsTab() {
      setTimeout(() => this.loadAiDistrictTable(), 60);
      return `
        <div style="background: var(--bg-card, #ffffff); border: 1px solid var(--border-color, #e2e8f0); border-radius: 14px; overflow: hidden;">
          <div style="padding: 1rem 1.25rem; background: var(--bg-main, #f8fafc); border-bottom: 1px solid var(--border-color, #e2e8f0); font-size: 0.85rem; color: var(--text-secondary, #475569); line-height: 1.5;">
            <strong style="color: var(--text-primary, #0f172a);">AI contact numbers for all districts.</strong>
            Pick a district to call or WhatsApp an AI, see the schools each AI covers, or download the list.
            The numbers come from the department Excel files; to change one, update the Excel file and load it again.
            <span id="adminAiTotals" style="display: block; margin-top: 0.35rem; font-weight: 700; color: #1e40af;"></span>
            <span style="display: flex; align-items: center; gap: 0.6rem; flex-wrap: wrap; margin-top: 0.5rem;">
              <button type="button" class="btn btn-sm btn-outline" style="font-weight: 700;" onclick="window.adminViews.downloadCorrections()"><i class="fas fa-file-arrow-down"></i> Download all corrections</button>
              <span id="adminCorrStatus" style="font-size: 0.78rem;"></span>
            </span>
          </div>
          <div id="adminAiReports"></div>
          <div style="overflow-x: auto;">
            <table style="width: 100%; border-collapse: collapse; text-align: left;">
              <thead>
                <tr style="background: var(--bg-main, #f8fafc); border-bottom: 1px solid var(--border-color, #e2e8f0); font-size: 0.72rem; font-weight: 800; text-transform: uppercase; color: var(--text-muted, #64748b);">
                  <th style="padding: 0.75rem 1rem;">District</th>
                  <th style="padding: 0.75rem 1rem;">AIs</th>
                  <th style="padding: 0.75rem 1rem;" title="At the time the Excel data was loaded">No phone</th>
                  <th style="padding: 0.75rem 1rem;" title="At the time the Excel data was loaded">Schools without an AI</th>
                  <th style="padding: 0.75rem 1rem; text-align: right;">Actions</th>
                </tr>
              </thead>
              <tbody id="adminAiDistrictBody"><tr><td colspan="5" style="padding: 1.5rem 1rem; color: var(--text-muted, #64748b);">Loading districts...</td></tr></tbody>
            </table>
          </div>
        </div>`;
    }

    async loadAiReports() {
      const box = document.getElementById('adminAiReports');
      if (!box || !window.aiDirectory || !window.authStore || !window.authStore.isReportingHead()) return;
      const list = await window.aiDirectory.reports();
      if (!list.length) { box.innerHTML = ''; return; }
      box.innerHTML = '<div style="padding: 0.85rem 1.25rem; background: #fffbeb; border-bottom: 1px solid #fde68a;">' +
        '<div style="font-weight: 800; font-size: 0.85rem; margin-bottom: 0.5rem;">Reports from engineers (' + list.length + ')</div>' +
        list.map(r => '<div style="display: flex; gap: 0.5rem; flex-wrap: wrap; align-items: center; padding: 0.4rem 0; border-top: 1px solid #fde68a; font-size: 0.8rem;">' +
          '<div style="flex: 1 1 260px;"><span style="font-size: 0.7rem; font-weight: 800; text-transform: uppercase; color: #92400e;">' + ({ gps: 'School location', hm: 'Headmaster number', ai: 'AI number' }[r.kind] || 'AI number') + '</span> <strong>' + r.aiName + '</strong> (' + r.district + ') &middot; ' + (r.note || '') +
          (r.suggestedPhone ? ' &middot; suggested number <strong style="font-family: monospace;">' + r.suggestedPhone + '</strong>' : '') +
          (r.suggestedLat ? ' &middot; suggested location <strong style="font-family: monospace;">' + r.suggestedLat + ', ' + r.suggestedLng + '</strong>' : '') +
          '<div style="color: var(--text-muted, #64748b); font-size: 0.72rem;">from ' + r.byName + ', ' + new Date(r.at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) + '</div></div>' +
          '<button type="button" class="btn btn-xs btn-primary" onclick="window.adminViews.openAiReport(\'' + r.id + '\')">Open</button>' +
          '<button type="button" class="btn btn-xs btn-outline" onclick="window.adminViews.resolveAiReport(\'' + r.id + '\')">Done</button></div>').join('') + '</div>';
      this._aiReports = list;
    }

    openAiReport(id) {
      const r = (this._aiReports || []).find(x => x.id === id);
      if (!r) return;
      const g = window.tnGeoDirectory;
      g.selectedDistrict = r.district; g.selectedBlock = 'ALL';
      if (r.kind === 'gps' || r.kind === 'hm') { g.view = 'schools'; g.searchQuery = r.hub; g.sortBy = 'name'; g.noAiOnly = false; }
      else { g.view = 'ai'; g.searchQuery = r.aiName; }
      g.openModal();
    }

    async resolveAiReport(id) {
      try { await window.aiDirectory.resolveReport(id); } catch (e) { return; }
      this.loadAiReports();
    }

    async loadAiDistrictTable() {
      this.loadAiReports();
      const body = document.getElementById('adminAiDistrictBody');
      if (!body || !window.aiDirectory) return;
      let list = await window.aiDirectory.districts();
      const user = window.authStore && window.authStore.currentUser;
      if (!list.length && user && user.district) list = [{ district: String(user.district).toUpperCase(), ais: null }];   // engineers: own district only
      if (!list.length) { body.innerHTML = '<tr><td colspan="3" style="padding: 1.5rem 1rem; color: var(--text-muted, #64748b);">No AI directory has been loaded yet.</td></tr>'; return; }
      const total = list.reduce((n, d) => n + (d.ais || 0), 0);
      const totals = document.getElementById('adminAiTotals');
      if (totals && total) totals.textContent = total + ' AIs in ' + list.length + ' districts';
      body.innerHTML = list.map(d => {
        const name = d.district.replace(/'/g, "\\'");
        return '<tr style="border-bottom: 1px solid var(--border-color, #e2e8f0);">' +
          '<td style="padding: 0.7rem 1rem; font-weight: 700;">' + d.district + '</td>' +
          '<td style="padding: 0.7rem 1rem;">' + (d.ais == null ? '' : d.ais) + '</td>' +
          '<td style="padding: 0.7rem 1rem;' + (d.noPhone ? 'color:#b45309;font-weight:700' : '') + '">' + (d.noPhone == null ? '' : d.noPhone) + '</td>' +
          '<td style="padding: 0.7rem 1rem;">' + (d.uncovered == null ? '' : d.uncovered) + '</td>' +
          '<td style="padding: 0.7rem 1rem; text-align: right; white-space: nowrap;">' +
            '<button type="button" class="btn btn-xs btn-primary" style="font-weight: 700; margin-right: 0.35rem;" onclick="window.adminViews.openAiContacts(\'' + name + '\')"><i class="fas fa-address-book"></i> Open school contacts</button>' +
            '<button type="button" class="btn btn-xs btn-outline" style="font-weight: 700; margin-right: 0.35rem;" onclick="window.aiDirectory.exportCsv(\'' + name + '\')"><i class="fas fa-download"></i> Download</button>' +
            '<button type="button" class="btn btn-xs btn-outline" style="font-weight: 700;" onclick="window.aiDirectory.exportGapsCsv(\'' + name + '\')" title="What is missing in this district"><i class="fas fa-list-check"></i> Gaps list</button>' +
          '</td></tr>';
      }).join('');
    }

    /** One CSV with every correction made in the app (old value, new value, who, when) to update the Excel files. */
    async downloadCorrections() {
      const status = document.getElementById('adminCorrStatus');
      const say = (t) => { if (status) status.textContent = t; };
      say('Collecting corrections...');
      let c;
      try {
        const res = await window.authStore.authFetch('/api/corrections', { cache: 'no-store' });
        c = await res.json();
        if (!res.ok || !c.success) throw new Error(c.error || 'failed');
      } catch (e) { say('Could not load the corrections: ' + e.message); return; }

      const q = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
      const day = (t) => new Date(t).toISOString().slice(0, 10);
      const rows = [];
      const add = (kind, district, block, code, school, person, oldV, newV, r) => rows.push([kind, district, block, code, school, person, oldV, newV, r.byName, day(r.at), r.note || ''].map(q).join(','));
      const db = window.schoolDb && window.schoolDb.ready ? window.schoolDb : null;

      for (const r of c.ai) {
        if ((r.newPhone || '') !== (r.oldPhone || '')) add('AI phone number', r.district, r.block, r.id, r.hubName, r.newName, r.oldPhone, r.newPhone || '(removed)', r);
        if (r.newName && r.newName !== r.oldName) add('AI name', r.district, r.block, r.id, r.hubName, r.newName, r.oldName, r.newName, r);
      }
      for (const r of c.assignments) {
        const sc = db && db.get(r.udise);
        add('School given to an AI', r.district, sc ? sc.block : '', r.udise, sc ? sc.schoolName : '', r.aiName + ' (' + r.aiPhone + ')', 'no AI', r.aiName + ' - ' + r.hubName, r);
      }
      for (const r of c.hm) {
        const sc = db && db.get(r.udise);
        if ((r.newPhone || '') !== (r.oldPhone || '')) add('Headmaster phone number', r.district, sc ? sc.block : '', r.udise, sc ? sc.schoolName : '', r.newName, r.oldPhone, r.newPhone || '(removed)', r);
        if (r.newName && r.newName !== r.oldName) add('Headmaster name', r.district, sc ? sc.block : '', r.udise, sc ? sc.schoolName : '', r.newName, r.oldName, r.newName, r);
      }
      for (const r of c.gps) {
        const sc = db && db.get(r.udise);
        const oldLat = sc ? (sc.gpsFix ? sc.origLat : sc.lat) : null, oldLng = sc ? (sc.gpsFix ? sc.origLng : sc.lng) : null;
        add('School location', sc ? sc.district : '', sc ? sc.block : '', r.udise, sc ? sc.schoolName : '', '', oldLat != null ? oldLat + ', ' + oldLng : '', r.lat + ', ' + r.lng, r);
      }
      if (!rows.length) { say('No corrections have been made yet.'); return; }

      const header = ['What changed', 'District', 'Block', 'UDISE / AI id', 'School or hub school', 'Person', 'Old value (in Excel)', 'New value', 'Changed by', 'Date', 'Note'].join(',');
      const blob = new Blob(['\ufeff' + [header].concat(rows).join('\r\n')], { type: 'text/csv;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'corrections-' + day(Date.now()) + '.csv';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      say(rows.length + ' corrections downloaded.');
    }

    openAiContacts(district) {
      const g = window.tnGeoDirectory;
      if (!g) return;
      g.view = 'ai';
      g.selectedDistrict = district;
      g.selectedBlock = 'ALL';
      g.searchQuery = '';
      g.openModal();
    }

    // ═══════════════════════════════════════════════════════
    // TAB 4: ASSETS & DEFECT LOGS (Comprehensive Multi-Lab)
    // ═══════════════════════════════════════════════════════
    renderAssetsTab() {
      const store = window.adminStore || {};
      const state = store.state || {};
      const schools = (state.schoolsMaster && Array.isArray(state.schoolsMaster)) ? state.schoolsMaster : [];
      const defects = (state.defectLogs && Array.isArray(state.defectLogs)) ? state.defectLogs : [];
      const hardwareDefs = store.hardwareDefs || {};
      const hitechCatalog = hardwareDefs.HITECH_LAB || [];
      const smartCatalog = hardwareDefs.SMART_CLASSROOM || [];

      // Calculate totals across all schools
      const realDb = window.schoolDb && window.schoolDb.ready ? window.schoolDb.list : null;
      const totalSchools = realDb ? realDb.length : schools.length;
      let totalLabs = 0;
      if (realDb) totalLabs = realDb.filter(x => x.type === 'HTL').length;
      (realDb ? [] : schools).forEach(s => {
        totalLabs += (parseInt(s.labCount) || 1);
      });
      if (totalLabs === 0 && totalSchools > 0) totalLabs = totalSchools;

      const totalDefectCount = defects.reduce((sum, d) => sum + (parseInt(d.qty) || 1), 0);

      // Product complaint summary
      const summary = store.getProductComplaintSummary ? store.getProductComplaintSummary() : [];
      let summaryHtml = '';
      if (summary.length > 0) {
        let summaryRows = '';
        summary.forEach(s => {
          summaryRows += `
            <tr style="border-bottom: 1px solid var(--border-color, #e2e8f0);">
              <td style="padding: 0.7rem 1rem; font-weight: 700; font-size: 0.82rem; color: var(--text-primary);">${s.itemName}</td>
              <td style="padding: 0.7rem 1rem; font-weight: 800; font-size: 0.85rem; text-align: center;">${s.totalQty}</td>
              <td style="padding: 0.7rem 1rem; text-align: center; color: #f59e0b; font-weight: 700;">${s.faulty}</td>
              <td style="padding: 0.7rem 1rem; text-align: center; color: #ef4444; font-weight: 700;">${s.broken}</td>
              <td style="padding: 0.7rem 1rem; text-align: center; color: #8b5cf6; font-weight: 700;">${s.missing}</td>
              <td style="padding: 0.7rem 1rem; text-align: center; font-size: 0.8rem;">${s.schoolsAffected}</td>
            </tr>
          `;
        });

        summaryHtml = `
          <div style="background: var(--bg-card, #ffffff); border: 1px solid var(--border-color, #e2e8f0); border-radius: 14px; overflow: hidden; box-shadow: var(--shadow-xs, 0 1px 3px rgba(0,0,0,0.05));">
            <div style="padding: 1rem 1.25rem; border-bottom: 1px solid var(--border-color, #e2e8f0); background: var(--bg-main, #f8fafc); display: flex; justify-content: space-between; align-items: center;">
              <div>
                <div style="font-size: 0.95rem; font-weight: 800; color: var(--text-primary);"><i class="fas fa-chart-bar" style="color: #ef4444;"></i> Product Complaint Aggregation</div>
                <div style="font-size: 0.72rem; color: var(--text-muted);">Defect clustering and failure trends across all school labs</div>
              </div>
              <span class="badge" style="background: rgba(239,68,68,0.1); color: #ef4444; font-weight: 800; font-size: 0.72rem;">${summary.length} Affected Models</span>
            </div>
            <div style="overflow-x: auto;">
              <table style="width: 100%; border-collapse: collapse; text-align: left;">
                <thead>
                  <tr style="background: var(--bg-main, #f8fafc); font-size: 0.72rem; font-weight: 800; text-transform: uppercase; color: var(--text-muted);">
                    <th style="padding: 0.7rem 1rem;">Product Component</th>
                    <th style="padding: 0.7rem 1rem; text-align: center;">Total Defective</th>
                    <th style="padding: 0.7rem 1rem; text-align: center;">⚠ Faulty</th>
                    <th style="padding: 0.7rem 1rem; text-align: center;">💥 Broken</th>
                    <th style="padding: 0.7rem 1rem; text-align: center;">❌ Missing</th>
                    <th style="padding: 0.7rem 1rem; text-align: center;">Schools Affected</th>
                  </tr>
                </thead>
                <tbody>${summaryRows}</tbody>
              </table>
            </div>
          </div>
        `;
      }

      // Defect log table
      let defectRows = '';
      defects.forEach(d => {
        const typeColor = { 'Faulty': '#f59e0b', 'Broken': '#ef4444', 'Missing': '#8b5cf6', 'Needs Replacement': '#ef4444' }[d.defectType] || '#ef4444';
        defectRows += `
          <tr style="border-bottom: 1px solid var(--border-color, #e2e8f0);">
            <td style="padding: 0.8rem 1rem; font-size: 0.78rem; font-weight: 700; color: var(--text-muted);">${d.reportedDate || 'N/A'}</td>
            <td style="padding: 0.8rem 1rem;">
              <div style="font-weight: 700; font-size: 0.82rem; color: var(--text-primary);">${d.schoolName}</div>
              <div style="font-size: 0.7rem; color: var(--text-muted);">${d.district || 'NAGAPATTINAM'} • UDISE: ${d.udise || 'N/A'} • <strong>${d.labNo || 'Lab 1'}</strong>${d.reportedBy ? ' • by ' + d.reportedBy : ''}</div>
            </td>
            <td style="padding: 0.8rem 1rem; font-weight: 800; font-size: 0.82rem; color: #2563eb;">${d.qty || 1}x ${d.itemName}</td>
            <td style="padding: 0.8rem 1rem;">
              <span style="background: rgba(239,68,68,0.1); color: ${typeColor}; font-size: 0.72rem; font-weight: 800; padding: 0.18rem 0.5rem; border-radius: 6px;">${d.defectType || 'Faulty'}</span>
            </td>
            <td style="padding: 0.8rem 1rem; font-size: 0.75rem; color: var(--text-secondary); max-width: 220px;">${d.remarks || 'Field inspection ticket logged.'}</td>
            <td style="padding: 0.8rem 1rem; text-align: right;">
              <button type="button" onclick="window.adminViews.deleteDefect('${d.id}')" class="btn btn-xs btn-outline" style="color: #ef4444; border-color: rgba(239,68,68,0.3); font-size: 0.68rem; padding: 0.2rem 0.45rem; cursor: pointer;" title="Delete defect entry">
                <i class="fas fa-trash"></i>
              </button>
            </td>
          </tr>
        `;
      });

      return `
        <div style="display: flex; flex-direction: column; gap: 1.5rem;">
          
          <!-- 1. STATEWIDE MULTI-LAB KPI SUMMARY CARDS -->
          <div class="kpi-grid" style="grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 12px;">
            ${this._kpiCard('Schools Tracked', totalSchools, 'blue', 'In Directory', 'fa-school')}
            ${this._kpiCard('Hi-Tech Labs', totalLabs, 'amber', 'In the school list', 'fa-network-wired')}
            ${this._kpiCard('Logged Defects', totalDefectCount, totalDefectCount > 0 ? 'red' : 'green', totalDefectCount > 0 ? 'Needs Attention' : 'All Clear', 'fa-wrench')}
          </div>

          <!-- 2. PRODUCT COMPLAINT AGGREGATION (if any) -->
          ${summaryHtml}

          <!-- 4. LIVE HARDWARE DEFECT & REPLACEMENT LOG TABLE -->
          <div style="background: var(--bg-card, #ffffff); border: 1px solid var(--border-color, #e2e8f0); border-radius: 14px; overflow: hidden; box-shadow: var(--shadow-xs, 0 1px 3px rgba(0,0,0,0.05));">
            <div style="padding: 1.1rem 1.25rem; border-bottom: 1px solid var(--border-color, #e2e8f0); display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.5rem;">
              <div>
                <div style="font-size: 0.95rem; font-weight: 800; color: var(--text-primary);"><i class="fas fa-wrench" style="color: #8b5cf6;"></i> Live Hardware Defect & Replacement Log</div>
                <div style="font-size: 0.72rem; color: var(--text-muted);">Chain-reaction defect records from field inspections</div>
              </div>
              <span class="badge" style="background: rgba(37,99,235,0.08); color: #2563eb; font-weight: 800; font-size: 0.72rem;">${defects.length} Defect Log(s)</span>
            </div>
            <div style="overflow-x: auto;">
              <table style="width: 100%; border-collapse: collapse; text-align: left;">
                <thead>
                  <tr style="background: var(--bg-main, #f8fafc); font-size: 0.72rem; font-weight: 800; text-transform: uppercase; color: var(--text-muted);">
                    <th style="padding: 0.7rem 1rem;">Date</th>
                    <th style="padding: 0.7rem 1rem;">School & Lab</th>
                    <th style="padding: 0.7rem 1rem;">Item & Qty</th>
                    <th style="padding: 0.7rem 1rem;">Condition</th>
                    <th style="padding: 0.7rem 1rem;">Remarks</th>
                    <th style="padding: 0.7rem 1rem; text-align: right;">Action</th>
                  </tr>
                </thead>
                <tbody>
                  ${defectRows || '<tr><td colspan="6" style="text-align:center; padding: 2rem; color:var(--text-muted);">No hardware defects reported yet. Click "+ Log Defect" to record an issue.</td></tr>'}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      `;
    }

    // ═══════════════════════════════════════════════════════
    // TAB 5: CALENDAR REPORTS (REAL DATE FILTERING)
    // ═══════════════════════════════════════════════════════
    renderReportsTab(calls) {
      // Show filtered results if available
      let filteredResultsHtml = '';
      if (this.filteredCalls !== null) {
        const esc = (v) => String(v == null ? '' : v).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
        const fc = this.narrowed();
        const pick = (id, label, value, options) => '<label style="font-size: 0.8rem; font-weight: 600; color: var(--text-secondary);">' + label + ' <select id="' + id + '" class="form-input" style="padding: 0.3rem 0.5rem; font-size: 0.8rem;" onchange="window.adminViews.narrowReport()"><option value="">All</option>' +
          options.map((o) => '<option value="' + esc(o) + '"' + (o === value ? ' selected' : '') + '>' + esc(o) + '</option>').join('') + '</select></label>';
        const unique = (key, extra) => [...new Set(this.filteredCalls.map((c) => c[key] || extra).filter(Boolean))].sort();
        const canDelete = !!(window.authStore && window.authStore.isReportingHead());
        const rows = fc.slice(0, 500);
        this.shownCalls = rows;
        const fd = this.filteredDefects || [];
        const fcCompleted = fc.filter(c => c.status === 'Completed').length;
        const fcInProgress = fc.filter(c => c.status === 'In Progress').length;
        const fcNotStarted = fc.filter(c => c.status === 'Not Started' || !c.status).length;

        let callRows = '';
        rows.forEach((c, i) => {
          const statusColor = { 'Completed': '#10b981', 'In Progress': '#3b82f6', 'Not Started': '#f59e0b', 'Incomplete': '#b42318' }[c.status] || '#64748b';
          callRows += `
            <tr style="border-bottom: 1px solid var(--border-color, #e2e8f0);">
              ${canDelete ? '<td style="padding: 0.6rem 0.8rem;"><input type="checkbox" class="admin-pick" data-i="' + i + '" onchange="window.adminViews.countPicked()" aria-label="Select ticket"></td>' : ''}
              <td style="padding: 0.6rem 0.8rem; font-size: 0.76rem; color: var(--text-muted);">${c.ticketRaisedOn || c.dateRegistered || c.date || 'N/A'}</td>
              <td style="padding: 0.6rem 0.8rem; font-weight: 700; font-size: 0.8rem;">${c.schoolName || 'N/A'}</td>
              <td style="padding: 0.6rem 0.8rem; font-size: 0.76rem;">${c.district || 'N/A'}</td>
              <td style="padding: 0.6rem 0.8rem; font-size: 0.76rem; max-width: 200px;">${c.issue || 'Service Call'}</td>
              <td style="padding: 0.6rem 0.8rem;">
                <span style="background: rgba(0,0,0,0.05); color: ${statusColor}; font-weight: 800; font-size: 0.7rem; padding: 0.15rem 0.4rem; border-radius: 5px;">${c.status}</span>
              </td>
              <td style="padding: 0.6rem 0.8rem; font-size: 0.76rem; text-align: center;">${c.ageDays || 0}d</td>
            </tr>
          `;
        });

        filteredResultsHtml = `
          <div class="kpi-grid" style="grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; margin-bottom: 1.25rem;">
            ${this._kpiCard('Filtered Calls', fc.length, 'blue', this.dateRange.start + ' → ' + this.dateRange.end, 'fa-list-check')}
            ${this._kpiCard('Completed', fcCompleted, 'green', fc.length > 0 ? Math.round((fcCompleted/fc.length)*100) + '%' : '0%', 'fa-check-double')}
            ${this._kpiCard('In Progress', fcInProgress, 'amber', 'Active tickets', 'fa-spinner')}
            ${this._kpiCard('Not Started', fcNotStarted, 'purple', 'Pending tickets', 'fa-clock')}
            ${this._kpiCard('Defects', fd.length, 'red', 'In Selected Period', 'fa-wrench')}
          </div>

          <div style="background: var(--bg-card, #ffffff); border: 1px solid var(--border-color, #e2e8f0); border-radius: 12px; overflow: hidden;">
            <div style="padding: 0.85rem 1rem; border-bottom: 1px solid var(--border-color, #e2e8f0); font-weight: 800; font-size: 0.85rem; color: var(--text-primary);">
              <span>Filtered Results — ${fc.length} calls ${fc.length > 500 ? '(showing first 500; the Excel file has all)' : ''}</span>
              <button type="button" class="btn btn-primary btn-sm" style="float: right;" onclick="window.adminViews.downloadFilteredCalls()"><i class="fas fa-file-excel"></i> Download Excel</button>
            </div>
            <div style="display: flex; gap: 0.75rem; flex-wrap: wrap; align-items: center; padding: 0.6rem 1rem; border-bottom: 1px solid var(--border-color, #e2e8f0);">
              ${pick('adminReportDistrict', 'District', this.bulkDistrict, unique('district'))}
              ${pick('adminReportStatus', 'Status', this.bulkStatus, unique('status', 'Not Started'))}
              ${canDelete ? '<button type="button" id="adminBulkDeleteBtn" class="btn btn-sm" style="margin-left: auto; background: #b42318; color: #fff; font-weight: 700;" onclick="window.adminViews.deletePicked()" disabled><i class="fas fa-trash"></i> Delete selected</button>' : ''}
              <span id="adminBulkMsg" style="font-size: 0.8rem; font-weight: 700;">${esc(this.bulkMessage || '')}</span>
            </div>
            <div style="overflow-x: auto; max-height: 400px; overflow-y: auto;">
              <table style="width: 100%; border-collapse: collapse; text-align: left;">
                <thead>
                  <tr style="background: var(--bg-main, #f8fafc); font-size: 0.7rem; font-weight: 800; text-transform: uppercase; color: var(--text-muted); position: sticky; top: 0;">
                    ${canDelete ? '<th style="padding: 0.6rem 0.8rem;"><input type="checkbox" id="adminPickAll" onchange="window.adminViews.pickAll(this.checked)" aria-label="Select all shown"></th>' : ''}
                    <th style="padding: 0.6rem 0.8rem;">Date</th>
                    <th style="padding: 0.6rem 0.8rem;">School</th>
                    <th style="padding: 0.6rem 0.8rem;">District</th>
                    <th style="padding: 0.6rem 0.8rem;">Issue</th>
                    <th style="padding: 0.6rem 0.8rem;">Status</th>
                    <th style="padding: 0.6rem 0.8rem; text-align: center;">Age</th>
                  </tr>
                </thead>
                <tbody>${callRows || '<tr><td colspan="7" style="text-align:center; padding: 1.5rem; color:var(--text-muted);">No calls in selected period.</td></tr>'}</tbody>
              </table>
            </div>
          </div>
        `;
      }

      const qb = (label, fn) => '<button type="button" onclick="window.adminViews.quickRange(\'' + fn + '\')" class="btn btn-sm btn-outline" style="padding: 0.3rem 0.7rem; font-size: 0.8rem; border-radius: 999px; cursor: pointer;">' + label + '</button>';
      return `
        <div style="display: flex; flex-direction: column; gap: 1rem;">
          <div style="background: var(--bg-card, #ffffff); border: 1px solid var(--border-color, #e2e8f0); border-radius: 14px; padding: 0.9rem 1rem; display: flex; flex-direction: column; gap: 0.7rem;">
            <div style="display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap;">
              <span style="font-size: 0.85rem; color: var(--text-secondary); font-weight: 600;">Quick range</span>
              ${qb('Today', 'today')}${qb('Last 7 days', '7')}${qb('Last 30 days', '30')}${qb('This month', 'month')}${qb('All calls', 'all')}
            </div>
            <div style="display: flex; gap: 0.75rem; align-items: flex-end; flex-wrap: wrap;">
              <div style="display: flex; flex-direction: column; gap: 0.3rem;">
                <label style="font-size: 0.8rem; font-weight: 600; color: var(--text-secondary);">From</label>
                <input type="date" id="adminReportStartDate" class="form-input" style="padding: 0.4rem 0.6rem; font-size: 0.8rem; border-radius: 6px; border: 1px solid var(--border-color, #e2e8f0);">
              </div>
              <div style="display: flex; flex-direction: column; gap: 0.3rem;">
                <label style="font-size: 0.8rem; font-weight: 600; color: var(--text-secondary);">To</label>
                <input type="date" id="adminReportEndDate" class="form-input" style="padding: 0.4rem 0.6rem; font-size: 0.8rem; border-radius: 6px; border: 1px solid var(--border-color, #e2e8f0);">
              </div>
              <button type="button" onclick="window.adminViews.applyDateFilter()" class="btn btn-sm btn-primary" style="padding: 0.45rem 0.9rem; font-weight: 700; border-radius: 6px; cursor: pointer;">
                <i class="fas fa-filter"></i> Show records
              </button>
              ${this.filteredCalls !== null ? '<button type="button" onclick="window.adminViews.clearDateFilter()" class="btn btn-sm btn-outline" style="padding: 0.45rem 0.9rem; font-weight: 700; border-radius: 6px; cursor: pointer;"><i class="fas fa-times"></i> Clear</button>' : ''}
            </div>
          </div>

          ${filteredResultsHtml}

          ${!this.filteredCalls ? `<div style="padding: 0.2rem 0.25rem; color: var(--text-muted); font-size: 0.85rem;"><i class="fas fa-circle-info"></i> Pick a date range or a quick range, then press Show records.</div>` : ''}
        </div>
      `;
    }

    quickRange(kind) {
      if (kind === 'all') {   // every ticket, including ones without a readable date
        this.dateRange = { start: '2020-01-01', end: window.appStore._today() };
        this.bulkMessage = '';
        this.filteredCalls = ((window.appStore && window.appStore.calls) || []).slice();
        this.filteredDefects = window.adminStore ? window.adminStore.getFilteredDefects('', '') : [];
        this.render();
        return;
      }
      const iso = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().split('T')[0];
      const end = new Date(); let start = new Date();
      if (kind === '7') start.setDate(end.getDate() - 6);
      else if (kind === '30') start.setDate(end.getDate() - 29);
      else if (kind === 'month') start = new Date(end.getFullYear(), end.getMonth(), 1);
      const a = document.getElementById('adminReportStartDate'), b = document.getElementById('adminReportEndDate');
      if (a) a.value = iso(start); if (b) b.value = iso(end);
      this.applyDateFilter();
    }

    applyDateFilter() {
      const startEl = document.getElementById('adminReportStartDate');
      const endEl = document.getElementById('adminReportEndDate');
      const start = startEl ? startEl.value : '';
      const end = endEl ? endEl.value : '';

      if (!start && !end) {
        alert('Please select at least one date (From or To).');
        return;
      }

      this.dateRange = { start: start || '2020-01-01', end: end || window.appStore._today() };
      this.bulkMessage = '';
      
      const store = window.adminStore;
      this.filteredCalls = store ? store.getFilteredCalls(this.dateRange.start, this.dateRange.end) : [];
      this.filteredDefects = store ? store.getFilteredDefects(this.dateRange.start, this.dateRange.end) : [];
      
      this.render();
    }

    async downloadFilteredCalls() {
      const fc = this.narrowed();
      if (!fc.length) { alert('No records in the selected period.'); return; }
      if (!window.XLSX && window.loadLib) await window.loadLib('xlsx');
      if (!window.XLSX) { alert('The Excel library could not be loaded. Check your connection and try again.'); return; }
      const rows = fc.map((c, i) => ({ 'S.No': i + 1, 'Ticket': c.ticketId || '', 'Raised on': c.ticketRaisedOn || c.dateRegistered || '', 'District': c.district || '', 'Block': c.block || '', 'UDISE': c.udise || '', 'School': c.schoolName || '',
        'Issue': c.issue || '', 'Category': c.category || '', 'Status': c.status || '', 'Date closed': c.dateClosed || '', 'Age (days)': c.ageDays || 0, 'Distance (km)': c.distanceKm === '' || c.distanceKm == null ? '' : c.distanceKm, 'Conveyance (Rs)': c.conveyanceCost == null ? '' : c.conveyanceCost, 'Action taken': c.actionTaken || '', 'Engineer': c.visitedBy || c.ownerName || '' }));
      const ws = XLSX.utils.json_to_sheet(rows);
      ws['!cols'] = [6, 12, 12, 16, 16, 13, 40, 36, 24, 12, 12, 9, 12, 14, 36, 20].map(w => ({ wch: w }));
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Calls');
      XLSX.writeFile(wb, 'Calls_' + this.dateRange.start + '_to_' + this.dateRange.end + '.xlsx');
    }

    /** The date-filtered calls, narrowed by the district and status drop-downs. */
    narrowed() {
      return (this.filteredCalls || []).filter((c) => (!this.bulkDistrict || c.district === this.bulkDistrict) && (!this.bulkStatus || (c.status || 'Not Started') === this.bulkStatus));
    }

    narrowReport() {
      this.bulkDistrict = (document.getElementById('adminReportDistrict') || {}).value || '';
      this.bulkStatus = (document.getElementById('adminReportStatus') || {}).value || '';
      this.bulkMessage = '';
      this.render();
    }

    pickAll(on) {
      document.querySelectorAll('.admin-pick').forEach((b) => { b.checked = on; });
      this.countPicked();
    }

    countPicked() {
      const n = document.querySelectorAll('.admin-pick:checked').length;
      const btn = document.getElementById('adminBulkDeleteBtn');
      if (btn) { btn.disabled = !n; btn.innerHTML = '<i class="fas fa-trash"></i> Delete selected' + (n ? ' (' + n + ')' : ''); }
    }

    /** Reporting Head: delete the ticked tickets, only after a safety copy has been saved on the server. */
    async deletePicked() {
      const picked = [...document.querySelectorAll('.admin-pick:checked')].map((b) => this.shownCalls[Number(b.dataset.i)]).filter(Boolean);
      if (!picked.length || !window.authStore.isReportingHead()) return;
      const answer = prompt('Delete ' + picked.length + ' ticket(s) for everyone?\n\nA safety copy is saved first (App settings > Backups). Type DELETE to go ahead.');
      if (String(answer || '').trim().toUpperCase() !== 'DELETE') return;
      const say = (t) => { this.bulkMessage = t; const m = document.getElementById('adminBulkMsg'); if (m) m.textContent = t; };
      const btn = document.getElementById('adminBulkDeleteBtn');
      if (btn) btn.disabled = true;
      say('Saving a safety copy...');
      try {
        const res = await window.authStore.authFetch('/api/backups/before-delete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
        const d = await res.json().catch(() => ({}));
        if (!res.ok || d.success === false) throw new Error(d.error || 'Failed');
      } catch (e) {
        say('Nothing was deleted: the safety copy could not be saved. Check your connection and try again.');
        this.countPicked();
        return;
      }
      const n = window.appStore.deleteCalls(picked);
      const gone = new Set(picked);
      this.filteredCalls = (this.filteredCalls || []).filter((c) => !gone.has(c));
      this.bulkMessage = n + ' ticket(s) deleted.';
      this.render();
    }

    clearDateFilter() {
      this.bulkDistrict = this.bulkStatus = this.bulkMessage = '';
      this.filteredCalls = null;
      this.filteredDefects = null;
      this.dateRange = { start: '', end: '' };
      this.render();
    }

    // ═══════════════════════════════════════════════════════
    // TAB 6: UNIVERSAL SEARCH
    // ═══════════════════════════════════════════════════════
    renderSearchTab(calls) {
      return `
        <div style="background: var(--bg-card, #ffffff); border: 1px solid var(--border-color, #e2e8f0); border-radius: 14px; padding: 0.9rem 1rem; display: flex; flex-direction: column; gap: 0.75rem;">
          <div style="position: relative;">
            <i class="fas fa-search" style="position: absolute; left: 1rem; top: 50%; transform: translateY(-50%); color: var(--text-muted);"></i>
            <input type="text" id="adminUniversalSearchInput" autofocus oninput="window.adminViews.handleUniversalSearch(this.value)" placeholder="Search any UDISE, Engineer, District, or School..." style="width: 100%; padding: 0.75rem 1rem 0.75rem 2.75rem; border-radius: 10px; border: 1px solid var(--border-color, #e2e8f0); background: var(--bg-main, #f8fafc); font-size: 0.88rem; color: var(--text-primary); box-sizing: border-box;">
          </div>
          <div id="adminSearchResults" style="display: flex; flex-direction: column; gap: 0.75rem; max-height: 60vh; overflow-y: auto;">
            <div style="color: var(--text-muted); font-size: 0.85rem; padding: 0.1rem 0.25rem;"><i class="fas fa-circle-info"></i> Try a UDISE code, a school name, an engineer or a district.</div>
          </div>
        </div>
      `;
    }

    handleUniversalSearch(query) {
      const resultsEl = document.getElementById('adminSearchResults');
      if (!resultsEl) return;
      const q = (query || '').trim().toLowerCase();
      if (!q) {
        resultsEl.innerHTML = '<div style="color: var(--text-muted); font-size: 0.85rem; padding: 0.1rem 0.25rem;"><i class="fas fa-circle-info"></i> Try a UDISE code, a school name, an engineer or a district.</div>';
        return;
      }

      const store = window.adminStore || {};
      const state = store.state || {};
      const calls = (window.appStore && Array.isArray(window.appStore.calls)) ? window.appStore.calls : [];

      // any value (text, number, missing) can be searched
      const has = (v) => v !== null && v !== undefined && String(v).toLowerCase().includes(q);

      const matchedEngineers = (state.engineers || []).filter(e =>
        has(e.name) || has(e.empId) || (Array.isArray(e.assignedDistricts) && e.assignedDistricts.some(has))
      );

      const matchedSchools = (state.schoolsMaster || []).filter(s =>
        has(s.schoolName) || has(s.udise) || has(s.aiName) || has(s.aiPhone) || has(s.category)
      );

      const matchedCalls = calls.filter(c =>
        has(c.schoolName) || has(c.udise) || has(c.issue) || has(c.district)
      );

      const matchedDefects = (state.defectLogs || []).filter(d =>
        has(d.itemName) || has(d.schoolName) || has(d.defectType)
      );

      let html = '';

      if (matchedEngineers.length > 0) {
        html += '<div style="font-weight: 800; font-size: 0.78rem; color: #2563eb; text-transform: uppercase;">Field Engineers:</div>';
        matchedEngineers.forEach(eng => {
          html += `<div style="padding: 0.75rem; background: var(--bg-main); border: 1px solid var(--border-color); border-radius: 8px;">
            <div style="font-weight: 700; font-size: 0.85rem;">${eng.name} (#${eng.empId})</div>
            <div style="font-size: 0.72rem; color: var(--text-muted);">Districts: <strong>${(eng.assignedDistricts || []).join(', ')}</strong> • Status: ${eng.status}</div>
          </div>`;
        });
      }

      if (matchedSchools.length > 0) {
        html += '<div style="font-weight: 800; font-size: 0.78rem; color: #10b981; text-transform: uppercase; margin-top: 0.5rem;">Schools & AI:</div>';
        matchedSchools.forEach(s => {
          html += `<div style="padding: 0.75rem; background: var(--bg-main); border: 1px solid var(--border-color); border-radius: 8px;">
            <div style="font-weight: 700; font-size: 0.85rem;">${s.schoolName} (${s.category}) • UDISE: ${s.udise}</div>
            <div style="font-size: 0.72rem; color: var(--text-muted);">AI: <strong>${s.aiName}</strong> (📞 ${s.aiPhone}) • ${s.labCount} Lab(s)</div>
          </div>`;
        });
      }

      if (matchedDefects.length > 0) {
        html += `<div style="font-weight: 800; font-size: 0.78rem; color: #ef4444; text-transform: uppercase; margin-top: 0.5rem;">Hardware Defects (${matchedDefects.length}):</div>`;
        matchedDefects.slice(0, 10).forEach(d => {
          html += `<div style="padding: 0.75rem; background: var(--bg-main); border: 1px solid var(--border-color); border-radius: 8px;">
            <div style="font-weight: 700; font-size: 0.85rem;">${d.qty}x ${d.itemName} — ${d.defectType}</div>
            <div style="font-size: 0.72rem; color: var(--text-muted);">${d.schoolName} • ${d.labNo} • ${d.reportedDate}</div>
          </div>`;
        });
      }

      if (matchedCalls.length > 0) {
        html += `<div style="font-weight: 800; font-size: 0.78rem; color: #f59e0b; text-transform: uppercase; margin-top: 0.5rem;">Calls (${matchedCalls.length}):</div>`;
        matchedCalls.slice(0, 10).forEach(c => {
          html += `<div style="padding: 0.75rem; background: var(--bg-main); border: 1px solid var(--border-color); border-radius: 8px;">
            <div style="font-weight: 700; font-size: 0.85rem;">${c.schoolName || 'School'} [${c.status}]</div>
            <div style="font-size: 0.72rem; color: var(--text-muted);">Issue: ${c.issue || 'N/A'} • ${c.district || ''} • ${c.ageDays || 0}d</div>
          </div>`;
        });
      }

      if (!html) {
        html = '<div style="text-align:center; padding: 2rem; color: var(--text-muted); font-size: 0.8rem;">No records found matching "' + query + '".</div>';
      }

      resultsEl.innerHTML = html;
    }

    // ═══════════════════════════════════════════════════════
    // MODALS: ENGINEER CRUD
    // ═══════════════════════════════════════════════════════

    openAddEngineerModal() {
      const districts = (window.adminStore && window.adminStore.tnDistricts) || [];
      let distOpts = districts.map(d => `<option value="${d}">${d}</option>`).join('');
      const minPw = window.appSettings ? window.appSettings.minPassword() : 8;

      this._showModal('adminAddEngModal', 'Add New Field Engineer', `
        <div style="display: flex; flex-direction: column; gap: 0.85rem; padding: 0.5rem 0;">
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.85rem;">
            <div><label style="font-size: 0.72rem; font-weight: 800; color: var(--text-muted); text-transform: uppercase;">Full Name *</label>
            <input type="text" id="newEngName" class="form-input" style="width:100%; padding:0.45rem 0.6rem; border-radius:6px; border: 1px solid var(--border-color); font-size:0.85rem; box-sizing:border-box;" placeholder="e.g. Rajesh Kumar"></div>
            <div><label style="font-size: 0.72rem; font-weight: 800; color: var(--text-muted); text-transform: uppercase;">Employee ID *</label>
            <input type="text" id="newEngEmpId" class="form-input" style="width:100%; padding:0.45rem 0.6rem; border-radius:6px; border: 1px solid var(--border-color); font-size:0.85rem; box-sizing:border-box;" placeholder="e.g. 575"></div>
          </div>
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.85rem;">
            <div><label style="font-size: 0.72rem; font-weight: 800; color: var(--text-muted); text-transform: uppercase;">Phone</label>
            <input type="text" id="newEngPhone" class="form-input" style="width:100%; padding:0.45rem 0.6rem; border-radius:6px; border: 1px solid var(--border-color); font-size:0.85rem; box-sizing:border-box;" placeholder="9876543210"></div>
            <div><label style="font-size: 0.72rem; font-weight: 800; color: var(--text-muted); text-transform: uppercase;">Email</label>
            <input type="text" id="newEngEmail" class="form-input" style="width:100%; padding:0.45rem 0.6rem; border-radius:6px; border: 1px solid var(--border-color); font-size:0.85rem; box-sizing:border-box;" placeholder="name@kssmart.co"></div>
          </div>
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.85rem;">
            <div><label style="font-size: 0.72rem; font-weight: 800; color: var(--text-muted); text-transform: uppercase;">District *</label>
            <select id="newEngBase" class="form-input" style="width:100%; padding:0.45rem 0.6rem; border-radius:6px; border: 1px solid var(--border-color); font-size:0.85rem; box-sizing:border-box;"><option value="">Choose...</option>${(window.TAMILNADU_DISTRICTS || []).map(d => '<option value="' + d + '">' + d + '</option>').join('')}</select></div>
            <div><label style="font-size: 0.72rem; font-weight: 800; color: var(--text-muted); text-transform: uppercase;">Login Password *</label>
            <input type="text" id="newEngPassword" autocomplete="off" class="form-input" style="width:100%; padding:0.45rem 0.6rem; border-radius:6px; border: 1px solid var(--border-color); font-size:0.85rem; box-sizing:border-box;" placeholder="at least ${minPw} characters"></div>
          </div>
          <div style="font-size:0.78rem;color:var(--text-muted)">The engineer signs in with their email, phone or employee ID and this password. Set their base location on the map afterwards (App Settings > Engineer accounts > Set base).</div>
          <div id="newEngMsg" style="font-size:0.82rem;font-weight:700"></div>
        </div>
      `, async () => {
        const v = (id) => document.getElementById(id).value.trim();
        const msg = document.getElementById('newEngMsg');
        const say = (t, ok) => { msg.textContent = t; msg.style.color = ok ? '#047857' : '#b91c1c'; };
        const data = { name: v('newEngName'), empId: v('newEngEmpId'), phone: v('newEngPhone'), email: v('newEngEmail'), baseLocation: v('newEngBase'), password: document.getElementById('newEngPassword').value };
        if (!data.name || !data.empId) return say('Name and Employee ID are required.');
        if (!data.baseLocation) return say('Choose the district.');
        if (data.password.length < minPw) return say('Password must be at least ' + minPw + ' characters.');
        if ((window.authStore.users || []).some(u => String(u.empId) === data.empId)) return say('Employee ID ' + data.empId + ' already has an account.');
        say('Creating the account...', true);
        try {
          await window.authStore.adminUpsertUser(data.empId, {
            name: data.name, email: data.email || (data.empId + '@kssmart.co'), contactNo: data.phone,
            district: data.baseLocation, homeBaseLocation: data.baseLocation + ' Base', role: 'FIELD_ENGINEER', password: data.password
          });
        } catch (e) { return say(e.message); }
        this._closeModal('adminAddEngModal');
        this._toast('Account created for ' + data.name + '. Login: ' + (data.email || data.empId + '@kssmart.co') + ' or employee ID ' + data.empId + '.', true);
        this.render();
        if (typeof this.loadAccountsTable === 'function') this.loadAccountsTable();
      }, 'Create account');
    }

    openEditEngineerModal(empId) {
      const eng = (window.adminStore.state.engineers || []).find(e => e.empId === empId);
      if (!eng) return;

      this._showModal('adminEditEngModal', `Edit Engineer: ${eng.name} (#${empId})`, `
        <div style="display: flex; flex-direction: column; gap: 0.85rem; padding: 0.5rem 0;">
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.85rem;">
            <div><label style="font-size: 0.72rem; font-weight: 800; color: var(--text-muted); text-transform: uppercase;">Full Name</label>
            <input type="text" id="editEngName" value="${eng.name}" class="form-input" style="width:100%; padding:0.45rem 0.6rem; border-radius:6px; border: 1px solid var(--border-color); font-size:0.85rem; box-sizing:border-box;"></div>
            <div><label style="font-size: 0.72rem; font-weight: 800; color: var(--text-muted); text-transform: uppercase;">Emp ID</label>
            <input type="text" id="editEngEmpId" value="${eng.empId}" class="form-input" style="width:100%; padding:0.45rem 0.6rem; border-radius:6px; border: 1px solid var(--border-color); font-size:0.85rem; box-sizing:border-box;"></div>
          </div>
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.85rem;">
            <div><label style="font-size: 0.72rem; font-weight: 800; color: var(--text-muted); text-transform: uppercase;">Phone</label>
            <input type="text" id="editEngPhone" value="${eng.phone}" class="form-input" style="width:100%; padding:0.45rem 0.6rem; border-radius:6px; border: 1px solid var(--border-color); font-size:0.85rem; box-sizing:border-box;"></div>
            <div><label style="font-size: 0.72rem; font-weight: 800; color: var(--text-muted); text-transform: uppercase;">Email</label>
            <input type="text" id="editEngEmail" value="${eng.email}" class="form-input" style="width:100%; padding:0.45rem 0.6rem; border-radius:6px; border: 1px solid var(--border-color); font-size:0.85rem; box-sizing:border-box;"></div>
          </div>
        </div>
      `, async () => {
        const newId = (document.getElementById('editEngEmpId').value || '').trim();
        if (!newId) { this._toast('Employee ID cannot be empty.', false); return; }
        if (newId !== empId) {
          const clash = window.adminStore.changeEngineerEmpId(empId, newId);   // checks the list first, then the login account
          if (!clash.success) { this._toast(clash.message, false); return; }
          try { await window.authStore.adminChangeEmpId(empId, newId); }
          catch (e) { window.adminStore.changeEngineerEmpId(newId, empId); this._toast(e.message, false); return; }
          empId = newId;
        }
        const res = await window.adminStore.updateEngineer(empId, {
          name: document.getElementById('editEngName').value,
          phone: document.getElementById('editEngPhone').value,
          email: document.getElementById('editEngEmail').value
        });
        this._toast(res.message, res.success);
        if (res.success) { this._closeModal('adminEditEngModal'); this.render(); }
      });
    }

    async toggleEngineerLogin(empId, on) {
      const eng = (window.adminStore.state.engineers || []).find(e => String(e.empId) === String(empId));
      if (!eng) return;
      if (!on && !confirm(`Switch off the login of ${eng.name} (#${empId})? They are signed out within seconds. Their tickets and history stay.`)) return;
      const res = await window.adminStore.setEngineerLogin(empId, on);
      this._toast(res.message, res.success);
      this.render();
    }

    // ═══════════════════════════════════════════════════════
    // MODALS: SCHOOL CRUD
    // ═══════════════════════════════════════════════════════

    openAddSchoolModal() {
      const cats = (window.adminStore && window.adminStore.schoolCategories) || ['PUPS', 'PUMS', 'GHS', 'GHSS', 'HSS'];
      const districts = (window.adminStore && window.adminStore.tnDistricts) || [];
      let catOpts = cats.map(c => `<option value="${c}">${c}</option>`).join('');
      let distOpts = districts.map(d => `<option value="${d}">${d}</option>`).join('');

      this._showModal('adminAddSchoolModal', 'Add New School', `
        <div style="display: flex; flex-direction: column; gap: 0.85rem; padding: 0.5rem 0;">
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.85rem;">
            <div><label style="font-size: 0.72rem; font-weight: 800; color: var(--text-muted); text-transform: uppercase;">UDISE Code *</label>
            <input type="text" id="newSchUdise" class="form-input" style="width:100%; padding:0.45rem 0.6rem; border-radius:6px; border: 1px solid var(--border-color); font-size:0.85rem; box-sizing:border-box;" placeholder="e.g. 33190400501"></div>
            <div><label style="font-size: 0.72rem; font-weight: 800; color: var(--text-muted); text-transform: uppercase;">School Name *</label>
            <input type="text" id="newSchName" class="form-input" style="width:100%; padding:0.45rem 0.6rem; border-radius:6px; border: 1px solid var(--border-color); font-size:0.85rem; box-sizing:border-box;" placeholder="e.g. PUMS KEEZHAIYUR"></div>
          </div>
          <div style="display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 0.85rem;">
            <div><label style="font-size: 0.72rem; font-weight: 800; color: var(--text-muted); text-transform: uppercase;">Category</label>
            <select id="newSchCategory" class="form-input" style="width:100%; padding:0.45rem 0.6rem; border-radius:6px; border: 1px solid var(--border-color); font-size:0.85rem;">${catOpts}</select></div>
            <div><label style="font-size: 0.72rem; font-weight: 800; color: var(--text-muted); text-transform: uppercase;">District</label>
            <select id="newSchDistrict" class="form-input" style="width:100%; padding:0.45rem 0.6rem; border-radius:6px; border: 1px solid var(--border-color); font-size:0.85rem;">${distOpts}</select></div>
            <div><label style="font-size: 0.72rem; font-weight: 800; color: var(--text-muted); text-transform: uppercase;">Block</label>
            <input type="text" id="newSchBlock" class="form-input" style="width:100%; padding:0.45rem 0.6rem; border-radius:6px; border: 1px solid var(--border-color); font-size:0.85rem; box-sizing:border-box;" placeholder="Block name"></div>
          </div>
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.85rem;">
            <div><label style="font-size: 0.72rem; font-weight: 800; color: var(--text-muted); text-transform: uppercase;">AI Name</label>
            <input type="text" id="newSchAiName" class="form-input" style="width:100%; padding:0.45rem 0.6rem; border-radius:6px; border: 1px solid var(--border-color); font-size:0.85rem; box-sizing:border-box;" placeholder="AI (Administrator-cum-Instructor)"></div>
            <div><label style="font-size: 0.72rem; font-weight: 800; color: var(--text-muted); text-transform: uppercase;">AI Phone</label>
            <input type="text" id="newSchAiPhone" class="form-input" style="width:100%; padding:0.45rem 0.6rem; border-radius:6px; border: 1px solid var(--border-color); font-size:0.85rem; box-sizing:border-box;" placeholder="9876543210"></div>
          </div>
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.85rem;">
            <div><label style="font-size: 0.72rem; font-weight: 800; color: var(--text-muted); text-transform: uppercase;">No. of Hi-Tech Labs</label>
            <input type="number" id="newSchLabCount" value="1" min="1" max="15" class="form-input" style="width:100%; padding:0.45rem 0.6rem; border-radius:6px; border: 1px solid var(--border-color); font-size:0.85rem; box-sizing:border-box;"></div>
            <div><label style="font-size: 0.72rem; font-weight: 800; color: var(--text-muted); text-transform: uppercase;">Lab Type</label>
            <select id="newSchLabType" class="form-input" style="width:100%; padding:0.45rem 0.6rem; border-radius:6px; border: 1px solid var(--border-color); font-size:0.85rem;">
              <option value="Hi-Tech Lab">Hi-Tech Lab</option>
              <option value="Smart Classroom">Smart Classroom</option>
            </select></div>
          </div>
        </div>
      `, () => {
        const res = window.adminStore.addSchool({
          udise: document.getElementById('newSchUdise').value,
          schoolName: document.getElementById('newSchName').value,
          category: document.getElementById('newSchCategory').value,
          district: document.getElementById('newSchDistrict').value,
          block: document.getElementById('newSchBlock').value,
          aiName: document.getElementById('newSchAiName').value,
          aiPhone: document.getElementById('newSchAiPhone').value,
          labCount: document.getElementById('newSchLabCount').value,
          labType: document.getElementById('newSchLabType').value
        });
        alert(res.message);
        if (res.success) { this._closeModal('adminAddSchoolModal'); this.render(); }
      });
    }

    openEditSchoolModal(udise) {
      const school = (window.adminStore.state.schoolsMaster || []).find(s => s.udise === udise);
      if (!school) return;

      const cats = (window.adminStore && window.adminStore.schoolCategories) || ['PUPS', 'PUMS', 'GHS', 'GHSS', 'HSS'];
      let catOpts = cats.map(c => `<option value="${c}" ${c === school.category ? 'selected' : ''}>${c}</option>`).join('');

      this._showModal('adminEditSchoolModal', `Edit School: ${school.schoolName}`, `
        <div style="display: flex; flex-direction: column; gap: 0.85rem; padding: 0.5rem 0;">
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.85rem;">
            <div><label style="font-size: 0.72rem; font-weight: 800; color: var(--text-muted); text-transform: uppercase;">UDISE</label>
            <input type="text" value="${school.udise}" disabled class="form-input" style="width:100%; padding:0.45rem 0.6rem; border-radius:6px; border: 1px solid var(--border-color); font-size:0.85rem; background: var(--bg-main); box-sizing:border-box;"></div>
            <div><label style="font-size: 0.72rem; font-weight: 800; color: var(--text-muted); text-transform: uppercase;">School Name</label>
            <input type="text" id="editSchName" value="${school.schoolName}" class="form-input" style="width:100%; padding:0.45rem 0.6rem; border-radius:6px; border: 1px solid var(--border-color); font-size:0.85rem; box-sizing:border-box;"></div>
          </div>
          <div style="display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 0.85rem;">
            <div><label style="font-size: 0.72rem; font-weight: 800; color: var(--text-muted); text-transform: uppercase;">Category</label>
            <select id="editSchCategory" class="form-input" style="width:100%; padding:0.45rem 0.6rem; border-radius:6px; border: 1px solid var(--border-color); font-size:0.85rem;">${catOpts}</select></div>
            <div><label style="font-size: 0.72rem; font-weight: 800; color: var(--text-muted); text-transform: uppercase;">Block</label>
            <input type="text" id="editSchBlock" value="${school.block}" class="form-input" style="width:100%; padding:0.45rem 0.6rem; border-radius:6px; border: 1px solid var(--border-color); font-size:0.85rem; box-sizing:border-box;"></div>
            <div><label style="font-size: 0.72rem; font-weight: 800; color: var(--text-muted); text-transform: uppercase;">Labs</label>
            <input type="number" id="editSchLabCount" value="${school.labCount}" min="1" max="15" class="form-input" style="width:100%; padding:0.45rem 0.6rem; border-radius:6px; border: 1px solid var(--border-color); font-size:0.85rem; box-sizing:border-box;"></div>
          </div>
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.85rem;">
            <div><label style="font-size: 0.72rem; font-weight: 800; color: var(--text-muted); text-transform: uppercase;">AI Name</label>
            <input type="text" id="editSchAiName" value="${school.aiName}" class="form-input" style="width:100%; padding:0.45rem 0.6rem; border-radius:6px; border: 1px solid var(--border-color); font-size:0.85rem; box-sizing:border-box;"></div>
            <div><label style="font-size: 0.72rem; font-weight: 800; color: var(--text-muted); text-transform: uppercase;">AI Phone</label>
            <input type="text" id="editSchAiPhone" value="${school.aiPhone}" class="form-input" style="width:100%; padding:0.45rem 0.6rem; border-radius:6px; border: 1px solid var(--border-color); font-size:0.85rem; box-sizing:border-box;"></div>
          </div>
        </div>
      `, () => {
        const res = window.adminStore.updateSchool(udise, {
          schoolName: document.getElementById('editSchName').value,
          category: document.getElementById('editSchCategory').value,
          block: document.getElementById('editSchBlock').value,
          labCount: document.getElementById('editSchLabCount').value,
          aiName: document.getElementById('editSchAiName').value,
          aiPhone: document.getElementById('editSchAiPhone').value
        });
        alert(res.message);
        if (res.success) { this._closeModal('adminEditSchoolModal'); this.render(); }
      });
    }

    confirmDeleteSchool(udise) {
      const school = (window.adminStore.state.schoolsMaster || []).find(s => s.udise === udise);
      if (!school) return;
      if (confirm(`Delete school "${school.schoolName}" (UDISE: ${udise})? This cannot be undone.`)) {
        const res = window.adminStore.deleteSchool(udise);
        alert(res.message);
        this.render();
      }
    }

    // ═══════════════════════════════════════════════════════
    // BULK IMPORT MODALS & TEMPLATE GENERATION
    // ═══════════════════════════════════════════════════════

    downloadSchoolTemplate() {
      const csv = `UDISE,School Name,Category,District,Block,AI Name,AI Phone,Lab Count,Lab Type\n33190600201,PUMS EXAMPLE SCHOOL,PUMS,NAGAPATTINAM,Vedaranyam,K. Teacher,9876543210,1,Hi-Tech Lab\n33190102201,PUMS THERKKU POIGAINALLUR,PUMS,NAGAPATTINAM,Nagapattinam,M. Rajalakshmi,6382800142,1,Hi-Tech Lab\n33190400501,PUMS VILUNTHAMAVADI WEST,PUMS,NAGAPATTINAM,Keezhaiyur,K. Senthil Nathan,6384147212,1,Hi-Tech Lab`;
      const blob = new Blob(["\uFEFF" + csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'TN_School_AI_Directory_Template.csv';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    }

    downloadCallsTemplate() {
      const csv = `School Name,UDISE,District,Contact Person,Contact No,Issue,Date,Priority\nPUMS EXAMPLE,33190600201,NAGAPATTINAM,K. Teacher,9876543210,UPS not working,2026-08-15,High\nGHSS NAGAPATTINAM,33190100101,NAGAPATTINAM,R. Headmaster,9444123456,Projector Lamp replacement,2026-08-16,Normal`;
      const blob = new Blob(["\uFEFF" + csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'Statewide_Calls_Import_Template.csv';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    }

    openBulkImportSchoolsModal() {
      this._showModal('adminBulkSchoolModal', 'Bulk Import Schools & AI Directory', `
        <div style="display: flex; flex-direction: column; gap: 1rem; padding: 0.25rem 0;">
          
          <!-- Instructions & Template Banner -->
          <div style="background: linear-gradient(135deg, rgba(37,99,235,0.06), rgba(59,130,246,0.1)); border: 1px solid rgba(37,99,235,0.2); border-radius: 10px; padding: 0.85rem 1rem; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.6rem;">
            <div>
              <div style="font-weight: 800; font-size: 0.85rem; color: #1e40af;"><i class="fas fa-file-excel"></i> Upload or Paste School Directory (.xlsx, .xls, .csv)</div>
              <div style="font-size: 0.72rem; color: var(--text-secondary, #475569); margin-top: 2px;">Expected columns: <code>UDISE, School Name, Category, District, Block, AI Name, AI Phone, Lab Count, Lab Type</code></div>
            </div>
            <button type="button" onclick="window.adminViews.downloadSchoolTemplate()" class="btn btn-sm btn-outline" style="background:#ffffff; color:#2563eb; border-color:#2563eb; font-weight:700; font-size:0.75rem; border-radius:6px; cursor:pointer;">
              <i class="fas fa-download"></i> Sample CSV
            </button>
          </div>

          <!-- Drag & Drop / File Input Dropzone -->
          <div id="schoolDropzone" 
               onclick="document.getElementById('schoolFileInput').click()" 
               ondragover="event.preventDefault(); this.style.borderColor='#2563eb'; this.style.background='rgba(37,99,235,0.08)';"
               ondragleave="this.style.borderColor='#94a3b8'; this.style.background='var(--bg-main)';"
               ondrop="event.preventDefault(); this.style.borderColor='#94a3b8'; this.style.background='var(--bg-main)'; if(event.dataTransfer.files.length) window.adminViews.handleSchoolDrop(event.dataTransfer.files[0]);"
               style="border: 2px dashed #94a3b8; border-radius: 10px; padding: 1.25rem; text-align: center; background: var(--bg-main, #f8fafc); cursor: pointer; transition: all 0.2s ease;">
            <i class="fas fa-cloud-arrow-up" style="font-size: 1.75rem; color: #2563eb; margin-bottom: 0.35rem; display: block;"></i>
            <div style="font-weight: 700; font-size: 0.85rem; color: var(--text-primary, #0f172a);">Click to browse or Drag & Drop Excel (.xlsx, .xls) / CSV</div>
            <div style="font-size: 0.7rem; color: var(--text-muted, #64748b);">Direct Excel spreadsheet reading or paste cells below</div>
            <input type="file" id="schoolFileInput" accept=".xlsx,.xls,.csv,.txt" style="display: none;" onchange="window.adminViews.handleSchoolFileUpload(this)">
          </div>

          <!-- Paste Area -->
          <div>
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.35rem;">
              <label style="font-size: 0.75rem; font-weight: 800; color: var(--text-muted); text-transform: uppercase;">Or Paste CSV / Tab-Delimited Excel Cells:</label>
              <span id="schoolParsedCountBadge" style="font-size: 0.72rem; font-weight: 800; color: #2563eb;"></span>
            </div>
            <textarea id="bulkSchoolsCsvData" rows="6" oninput="window.adminViews.previewSchoolParsedData(this.value)" placeholder="UDISE,School Name,Category,District,Block,AI Name,AI Phone,Lab Count,Lab Type
33190600201,PUMS EXAMPLE SCHOOL,PUMS,NAGAPATTINAM,Vedaranyam,K. Teacher,9876543210,1,Hi-Tech Lab" style="width: 100%; padding: 0.65rem 0.85rem; border: 1.5px solid var(--border-color, #cbd5e1); border-radius: 8px; font-family: monospace; font-size: 0.76rem; resize: vertical; box-sizing: border-box; background: #ffffff;"></textarea>
          </div>

          <!-- Live Preview Container -->
          <div id="schoolParsedPreviewBox" style="display: none; max-height: 140px; overflow-y: auto; border: 1px solid var(--border-color); border-radius: 8px; background: var(--bg-main);"></div>

        </div>
      `, () => {
        const csvText = document.getElementById('bulkSchoolsCsvData').value;
        const parsed = this._parseCsv(csvText);
        if (parsed.length === 0) { alert('No valid data found. Please upload an Excel/CSV file or paste table data.'); return; }
        
        // Smart normalization of all government & vendor formats
        const normalized = parsed.map((r, idx) => this.normalizeSchoolRow(r, idx)).filter(s => s && (s.udise || s.schoolName || s.aiName));

        if (normalized.length === 0) { alert('No valid school or AI records found. Please check data.'); return; }

        const res = window.adminStore.bulkImportSchools(normalized);
        alert(res.message);
        if (res.success) { this._closeModal('adminBulkSchoolModal'); this.render(); }
      }, 'Import Schools');
    }

    normalizeSchoolRow(rawRow, index) {
      if (!rawRow || typeof rawRow !== 'object') return null;
      const keys = Object.keys(rawRow);
      const cleanKey = (k) => String(k || '').toLowerCase().replace(/[^a-z0-9]/g, '');

      const findVal = (candidates) => {
        const cleanedCandidates = candidates.map(cleanKey);
        // Exact match
        for (const k of keys) {
          const ck = cleanKey(k);
          if (cleanedCandidates.includes(ck)) {
            const val = rawRow[k];
            if (val !== undefined && val !== null && String(val).trim() !== '') {
              return String(val).trim();
            }
          }
        }
        // Substring match
        for (const k of keys) {
          const ck = cleanKey(k);
          for (const cand of cleanedCandidates) {
            if (ck.length > 2 && (ck.includes(cand) || cand.includes(ck))) {
              const val = rawRow[k];
              if (val !== undefined && val !== null && String(val).trim() !== '') {
                return String(val).trim();
              }
            }
          }
        }
        return '';
      };

      // 1. AI Name & Contact
      const aiName = findVal(['name as per aadhar', 'ai name', 'instructor name', 'staff name', 'teacher name', 'employee name', 'instructor', 'ai', 'teacher', 'name']);
      const aiPhone = findVal(['mobile number', 'mobile no', 'contact number', 'contact no', 'phone number', 'phone no', 'ai phone', 'mobile', 'phone', 'contact', 'cell']);
      const aiId = findVal(['ai id', 'ai_id', 'instructor id', 'staff id', 'emp id', 'employee id', 'ai code', 'id']);

      // 2. Location
      let district = findVal(['district name', 'district', 'dist', 'revenue district']) || 'NAGAPATTINAM';
      const block = findVal(['block name', 'block', 'taluk', 'zone', 'union', 'educational block']);

      // 3. UDISE & Identification
      let udise = findVal(['udise code', 'udisecode', 'udise', 'school code', 'schoolcode', 'emis code', 'emiscode', 'emis']);
      if (!udise) {
        if (aiId) udise = 'AI-' + aiId.replace(/^_+/, '');
        else if (aiPhone) udise = 'AI-' + aiPhone.slice(-6);
        else udise = 'SCH-' + ((index !== undefined ? index + 1 : Date.now())).toString();
      }

      // 4. School Name
      let schoolName = findVal(['school name', 'schoolname', 'name of school', 'school', 'institution name', 'institution']);
      if (!schoolName) {
        if (aiName) schoolName = `${aiName} (AI - ${district})`;
        else schoolName = `School (${district} #${(index !== undefined ? index + 1 : 1)})`;
      }

      // 5. Category
      let category = findVal(['school category', 'category', 'school type', 'type', 'cat']);
      if (!category) {
        const sUpper = schoolName.toUpperCase();
        if (sUpper.includes('PUMS')) category = 'PUMS';
        else if (sUpper.includes('PUPS')) category = 'PUPS';
        else if (sUpper.includes('GHSS')) category = 'GHSS';
        else if (sUpper.includes('GHS')) category = 'GHS';
        else if (sUpper.includes('HSS')) category = 'HSS';
        else category = 'PUMS';
      }

      // 6. Labs
      const labCount = parseInt(findVal(['lab count', 'no of labs', 'labs', 'lab qty', 'no. of labs'])) || 1;
      const labType = findVal(['lab type', 'type of lab', 'labtype']) || 'Hi-Tech Lab';

      return {
        udise,
        schoolName,
        category,
        district,
        block,
        aiName,
        aiPhone,
        aiId,
        labCount,
        labType
      };
    }

    async processSpreadsheetFile(file, textareaId, previewFn) {
      if (!file) return;
      const isExcel = file.name.endsWith('.xlsx') || file.name.endsWith('.xls') || (file.type && (file.type.includes('spreadsheet') || file.type.includes('excel')));

      if (isExcel && typeof XLSX === 'undefined' && window.loadLib) await window.loadLib('xlsx');
      if (isExcel && typeof XLSX !== 'undefined') {
        try {
          const buffer = await file.arrayBuffer();
          const workbook = XLSX.read(new Uint8Array(buffer), { type: 'array' });
          if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
            alert('The Excel file contains no worksheets.');
            return;
          }
          const sheet = workbook.Sheets[workbook.SheetNames[0]];
          const csv = XLSX.utils.sheet_to_csv(sheet);
          const ta = document.getElementById(textareaId);
          if (ta) {
            ta.value = csv;
            if (typeof previewFn === 'function') previewFn(csv);
          }
          return;
        } catch (err) {
          console.error('SheetJS parse error:', err);
          alert('Could not parse Excel workbook: ' + err.message);
          return;
        }
      }

      // Plain text or CSV reading
      const reader = new FileReader();
      reader.onload = (e) => {
        const text = e.target.result;
        // Check if raw binary was read into text (starts with PK)
        if (typeof text === 'string' && text.startsWith('PK\x03\x04') && typeof XLSX !== 'undefined') {
          const readerBuf = new FileReader();
          readerBuf.onload = (e2) => {
            try {
              const wb = XLSX.read(new Uint8Array(e2.target.result), { type: 'array' });
              const sheet = wb.Sheets[wb.SheetNames[0]];
              const csv = XLSX.utils.sheet_to_csv(sheet);
              const ta = document.getElementById(textareaId);
              if (ta) {
                ta.value = csv;
                if (typeof previewFn === 'function') previewFn(csv);
              }
            } catch(e) {
              alert('Error reading Excel format: ' + e.message);
            }
          };
          readerBuf.readAsArrayBuffer(file);
          return;
        }

        const ta = document.getElementById(textareaId);
        if (ta) {
          ta.value = text;
          if (typeof previewFn === 'function') previewFn(text);
        }
      };
      reader.readAsText(file);
    }

    handleSchoolFileUpload(input) {
      if (!input.files || !input.files[0]) return;
      this.processSpreadsheetFile(input.files[0], 'bulkSchoolsCsvData', (txt) => this.previewSchoolParsedData(txt));
    }

    handleSchoolDrop(file) {
      this.processSpreadsheetFile(file, 'bulkSchoolsCsvData', (txt) => this.previewSchoolParsedData(txt));
    }

    previewSchoolParsedData(text) {
      const badge = document.getElementById('schoolParsedCountBadge');
      const box = document.getElementById('schoolParsedPreviewBox');
      if (!badge || !box) return;

      if (!text || !text.trim()) {
        badge.textContent = '';
        box.style.display = 'none';
        return;
      }

      // Check for raw binary file content (e.g. .xlsx ZIP header PK...)
      if (text.startsWith('PK') || /[\x00-\x08\x0E-\x1F\uFFFD]/.test(text.slice(0, 150))) {
        badge.innerHTML = `<span style="color: #ef4444; font-weight:700;"><i class="fas fa-triangle-exclamation"></i> Raw binary Excel file text detected</span>`;
        box.style.display = 'block';
        box.innerHTML = `
          <div style="padding: 1rem; text-align: center; color: #b91c1c; font-size: 0.78rem; background: #fef2f2; border-radius: 8px;">
            <strong>⚠️ Cannot parse raw binary .xlsx text directly.</strong><br>
            Please use the <strong>"Click to browse or Drag & Drop"</strong> box above to upload the Excel file, or open the Excel file and copy-paste the actual spreadsheet cells.
          </div>
        `;
        return;
      }

      const parsed = this._parseCsv(text);

      if (parsed.length === 0) {
        badge.textContent = '';
        box.style.display = 'none';
        return;
      }

      const normalized = parsed.map((r, i) => this.normalizeSchoolRow(r, i)).filter(Boolean);

      badge.innerHTML = `✅ <strong>${normalized.length}</strong> valid record(s) detected`;
      box.style.display = 'block';
      
      let rowsHtml = normalized.slice(0, 5).map((s, i) => `
        <tr style="border-bottom: 1px solid var(--border-color); font-size: 0.72rem;">
          <td style="padding: 0.35rem 0.5rem; font-weight:700;">#${i+1}</td>
          <td style="padding: 0.35rem 0.5rem; color: #2563eb; font-weight: 700;">${s.udise}</td>
          <td style="padding: 0.35rem 0.5rem; font-weight: 600;">${s.schoolName}</td>
          <td style="padding: 0.35rem 0.5rem;">${s.district}</td>
          <td style="padding: 0.35rem 0.5rem; color: #059669; font-weight: 700;">${s.aiName || '—'} ${s.aiPhone ? `<span style="font-size:0.68rem; color:var(--text-muted); font-weight:normal;">(${s.aiPhone})</span>` : ''}</td>
        </tr>
      `).join('');

      box.innerHTML = `
        <table style="width:100%; border-collapse: collapse; text-align:left;">
          <thead>
            <tr style="background: rgba(0,0,0,0.03); font-size:0.68rem; font-weight:800; text-transform:uppercase;">
              <th style="padding:0.35rem 0.5rem;">#</th>
              <th style="padding:0.35rem 0.5rem;">UDISE / ID</th>
              <th style="padding:0.35rem 0.5rem;">School / Description</th>
              <th style="padding:0.35rem 0.5rem;">District</th>
              <th style="padding:0.35rem 0.5rem;">AI (Administrator cum Instructor) & Phone</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
        ${normalized.length > 5 ? `<div style="padding: 0.35rem 0.5rem; font-size: 0.68rem; color: var(--text-muted); text-align: center;">... and ${normalized.length - 5} more records</div>` : ''}
      `;
    }

    openBulkImportCallsModal() {
      this._showModal('adminBulkCallsModal', 'Bulk Import Calls (Multi-District)', `
        <div style="display: flex; flex-direction: column; gap: 1rem; padding: 0.25rem 0;">
          <div style="background: linear-gradient(135deg, rgba(37,99,235,0.06), rgba(59,130,246,0.1)); border: 1px solid rgba(37,99,235,0.2); border-radius: 10px; padding: 0.85rem 1rem; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.6rem;">
            <div>
              <div style="font-weight: 800; font-size: 0.85rem; color: #1e40af;"><i class="fas fa-file-excel"></i> Bulk Import Field Support Calls (.xlsx, .xls, .csv)</div>
              <div style="font-size: 0.72rem; color: var(--text-secondary, #475569); margin-top: 2px;">Expected columns: <code>School Name, UDISE, District, Contact Person, Contact No, Issue, Date, Priority</code></div>
            </div>
            <button type="button" onclick="window.adminViews.downloadCallsTemplate()" class="btn btn-sm btn-outline" style="background:#ffffff; color:#2563eb; border-color:#2563eb; font-weight:700; font-size:0.75rem; border-radius:6px; cursor:pointer;">
              <i class="fas fa-download"></i> Sample CSV
            </button>
          </div>

          <div id="callsDropzone" 
               onclick="document.getElementById('callsFileInput').click()" 
               ondragover="event.preventDefault(); this.style.borderColor='#2563eb'; this.style.background='rgba(37,99,235,0.08)';"
               ondragleave="this.style.borderColor='#94a3b8'; this.style.background='var(--bg-main)';"
               ondrop="event.preventDefault(); this.style.borderColor='#94a3b8'; this.style.background='var(--bg-main)'; if(event.dataTransfer.files.length) window.adminViews.handleCallsDrop(event.dataTransfer.files[0]);"
               style="border: 2px dashed #94a3b8; border-radius: 10px; padding: 1.25rem; text-align: center; background: var(--bg-main, #f8fafc); cursor: pointer; transition: all 0.2s ease;">
            <i class="fas fa-cloud-arrow-up" style="font-size: 1.75rem; color: #2563eb; margin-bottom: 0.35rem; display: block;"></i>
            <div style="font-weight: 700; font-size: 0.85rem; color: var(--text-primary, #0f172a);">Click to browse or Drag & Drop Excel (.xlsx, .xls) / CSV</div>
            <div style="font-size: 0.7rem; color: var(--text-muted, #64748b);">Direct Excel spreadsheet reading or paste data below</div>
            <input type="file" id="callsFileInput" accept=".xlsx,.xls,.csv,.txt" style="display: none;" onchange="window.adminViews.handleCallsFileUpload(this)">
          </div>

          <textarea id="bulkCallsCsvData" rows="6" placeholder="School Name,UDISE,District,Contact Person,Contact No,Issue,Date,Priority
PUMS EXAMPLE,33190600201,NAGAPATTINAM,K. Teacher,9876543210,UPS not working,2026-08-15,High" style="width: 100%; padding: 0.65rem 0.85rem; border: 1.5px solid var(--border-color, #cbd5e1); border-radius: 8px; font-family: monospace; font-size: 0.76rem; resize: vertical; box-sizing: border-box; background: #ffffff;"></textarea>
        </div>
      `, () => {
        const csvText = document.getElementById('bulkCallsCsvData').value;
        const parsed = this._parseCsv(csvText);
        if (parsed.length === 0) { alert('No valid data found. Please upload a file or paste data.'); return; }
        
        const mapped = parsed.map(row => {
          const keys = Object.keys(row);
          const findKey = (candidates) => {
            const k = keys.find(key => candidates.includes(key.trim().toLowerCase()));
            return k ? row[k] : '';
          };
          return {
            schoolName: findKey(['school name', 'school', 'name']) || '',
            udise: findKey(['udise', 'udise code', 'code']) || '',
            district: findKey(['district', 'dist']) || 'NAGAPATTINAM',
            contactPerson: findKey(['contact person', 'contact', 'ai', 'teacher', 'person']) || '',
            contactNo: findKey(['contact no', 'phone', 'mobile']) || '',
            issue: findKey(['issue', 'complaint', 'problem', 'description']) || 'Service call',
            dateRegistered: findKey(['date', 'date registered', 'reported date']) || new Date().toISOString().split('T')[0],
            priority: findKey(['priority', 'severity']) || 'Normal'
          };
        }).filter(c => c.schoolName || c.udise);

        if (mapped.length === 0) { alert('No valid calls parsed. Please check headers.'); return; }

        const res = window.adminStore.bulkImportCalls(mapped);
        alert(res.message);
        if (res.success) { this._closeModal('adminBulkCallsModal'); this.render(); }
      }, 'Import Calls');
    }

    handleCallsFileUpload(input) {
      if (!input.files || !input.files[0]) return;
      this.processSpreadsheetFile(input.files[0], 'bulkCallsCsvData', null);
    }

    handleCallsDrop(file) {
      this.processSpreadsheetFile(file, 'bulkCallsCsvData', null);
    }

    // ═══════════════════════════════════════════════════════
    // EXISTING MODALS: District Assign & PIN Reset
    // ═══════════════════════════════════════════════════════

    openAssignDistrictsModal(empId) {
      const store = window.adminStore;
      const eng = (store.state.engineers || []).find(e => e.empId === empId);
      if (!eng) return;

      const allDistricts = window.ACCOUNT_DISTRICTS || [];
      const key = (x) => (window.districtKey ? window.districtKey(x) : String(x).toLowerCase());
      const currentAssigned = (eng.assignedDistricts || []).map(key);

      let checkboxesHtml = '';
      allDistricts.forEach(d => {
        const isChecked = currentAssigned.includes(key(d));
        checkboxesHtml += `
          <label style="display: flex; align-items: center; gap: 0.4rem; padding: 0.35rem 0.5rem; background: var(--bg-main, #f8fafc); border-radius: 6px; font-size: 0.75rem; cursor: pointer;">
            <input type="checkbox" name="assignDistCheckbox" value="${d}" ${isChecked ? 'checked' : ''}>
            <span>${d}</span>
          </label>
        `;
      });

      const modalHtml = `
        <div id="adminAssignDistModal" style="position: fixed; inset: 0; background: rgba(0,0,0,0.6); z-index: 110000; display: flex; align-items: center; justify-content: center; padding: 1rem;">
          <div style="background: var(--bg-card, #ffffff); border-radius: 14px; width: 550px; max-width: 95vw; max-height: 85vh; display: flex; flex-direction: column; overflow: hidden; box-shadow: 0 20px 40px rgba(0,0,0,0.3);">
            <div style="padding: 1rem 1.25rem; border-bottom: 1px solid var(--border-color, #e2e8f0); display: flex; justify-content: space-between; align-items: center;">
              <div style="font-weight: 800; font-size: 0.95rem; color: var(--text-primary, #0f172a);">Assign Districts to ${eng.name} (#${eng.empId})</div>
              <button type="button" onclick="document.getElementById('adminAssignDistModal').remove()" class="btn btn-xs btn-outline" style="border:none; font-size: 1rem; cursor: pointer;">✕</button>
            </div>
            <div style="padding: 1.25rem; overflow-y: auto; flex: 1; display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 0.5rem;">
              ${checkboxesHtml}
            </div>
            <div style="padding: 0.85rem 1.25rem; border-top: 1px solid var(--border-color, #e2e8f0); display: flex; justify-content: flex-end; gap: 0.5rem; background: var(--bg-main, #f8fafc);">
              <button type="button" onclick="document.getElementById('adminAssignDistModal').remove()" class="btn btn-sm btn-outline">Cancel</button>
              <button type="button" onclick="window.adminViews.saveAssignedDistricts('${eng.empId}')" class="btn btn-sm btn-primary">Save Allocations</button>
            </div>
          </div>
        </div>
      `;

      const div = document.createElement('div');
      div.innerHTML = modalHtml;
      document.body.appendChild(div.firstElementChild);
    }

    async saveAssignedDistricts(empId) {
      const checkboxes = document.querySelectorAll('input[name="assignDistCheckbox"]:checked');
      const selectedDistricts = Array.from(checkboxes).map(cb => cb.value);

      const res = await window.adminStore.assignDistricts(empId, selectedDistricts);
      this._toast(res.message, res.success);
      if (res.success) {
        const modal = document.getElementById('adminAssignDistModal');
        if (modal) modal.remove();
        this.render();
      }
    }

    openResetPinModal(empId) {
      const store = window.adminStore;
      const eng = (store.state.engineers || []).find(e => String(e.empId) === String(empId));
      if (!eng) return;
      const minPw = (window.appSettings && window.appSettings.loaded) ? window.appSettings.values.accounts.minPasswordLength : 8;

      this._showModal('adminResetPinModal', `New password: ${eng.name}`, `
        <div style="display: flex; flex-direction: column; gap: 0.85rem; padding: 0.5rem 0;">
          <p style="font-size: 0.82rem; color: var(--text-secondary);">Type a new password for <strong>${eng.name}</strong> (#${eng.empId}) and tell them. Passwords are stored scrambled, so the current one cannot be shown.</p>
          <div>
            <label style="font-size: 0.72rem; font-weight: 800; color: var(--text-muted); text-transform: uppercase;">New password (at least ${minPw} characters) *</label>
            <input type="text" id="resetPinInput" autocomplete="off" class="form-input" style="width:100%; padding:0.5rem 0.6rem; border-radius:6px; border: 1.5px solid var(--border-color); box-sizing:border-box;">
          </div>
          <div id="resetPinMsg" style="font-size: 0.8rem; font-weight: 700; color: #b91c1c;"></div>
        </div>
      `, async () => {
        const pw = document.getElementById('resetPinInput').value.trim();
        const msg = document.getElementById('resetPinMsg');
        if (pw.length < minPw) { msg.textContent = 'The password needs at least ' + minPw + ' characters.'; return; }
        msg.textContent = '';
        const res = await window.adminStore.resetEngineerPassword(empId, pw);
        if (!res.success) { msg.textContent = res.message; return; }
        this._toast(res.message, true);
        this._closeModal('adminResetPinModal');
      }, 'Save password');
    }

    // ═══════════════════════════════════════════════════════
    // MODALS: DEFECT LOGGING & MANAGEMENT
    // ═══════════════════════════════════════════════════════

    openDefectModal() {
      const store = window.adminStore || {};
      const schools = (store.state && store.state.schoolsMaster) || [];
      const hardwareDefs = store.hardwareDefs || {};
      const hitech = hardwareDefs.HITECH_LAB || [];
      const smart = hardwareDefs.SMART_CLASSROOM || [];

      // Combine equipment items
      const itemOptions = [
        ...hitech.map(i => `<option value="${i.name}">${i.name} (${i.brand})</option>`),
        ...smart.map(i => `<option value="${i.name}">${i.name} (${i.brand})</option>`),
        `<option value="Other Hardware Component">Other Hardware Component</option>`
      ].join('');


      this._showModal('adminAddDefectModal', 'Log ICT Hardware Defect / Replacement', `
        <div style="display: flex; flex-direction: column; gap: 0.85rem; padding: 0.5rem 0;">
          <div>
            <label style="font-size: 0.72rem; font-weight: 800; color: var(--text-muted); text-transform: uppercase;">Select School *</label>
            <input type="text" id="defectSchoolSelect" list="defectSchoolList" autocomplete="off" oninput="window.adminViews.onDefectSchoolChange(this.value)" placeholder="Type the school name or UDISE code, then pick it from the list" class="form-input" style="width:100%; padding:0.45rem 0.6rem; border-radius:6px; border: 1px solid var(--border-color); font-size:0.85rem;">
            <datalist id="defectSchoolList"></datalist>
          </div>

          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.85rem;">
            <div>
              <label style="font-size: 0.72rem; font-weight: 800; color: var(--text-muted); text-transform: uppercase;">UDISE Code</label>
              <input type="text" id="defectUdise" class="form-input" style="width:100%; padding:0.45rem 0.6rem; border-radius:6px; border: 1px solid var(--border-color); font-size:0.85rem; box-sizing:border-box;" placeholder="e.g. 33190400501">
            </div>
            <div>
              <label style="font-size: 0.72rem; font-weight: 800; color: var(--text-muted); text-transform: uppercase;">District</label>
              <input type="text" id="defectDistrict" class="form-input" style="width:100%; padding:0.45rem 0.6rem; border-radius:6px; border: 1px solid var(--border-color); font-size:0.85rem; box-sizing:border-box;" placeholder="e.g. NAGAPATTINAM">
            </div>
          </div>

          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.85rem;">
            <div>
              <label style="font-size: 0.72rem; font-weight: 800; color: var(--text-muted); text-transform: uppercase;">Lab Selection</label>
              <select id="defectLabNo" class="form-input" style="width:100%; padding:0.45rem 0.6rem; border-radius:6px; border: 1px solid var(--border-color); font-size:0.85rem;">
                <option value="Lab 1">Hi-Tech Lab 1</option>
                <option value="Lab 2">Hi-Tech Lab 2</option>
                <option value="Lab 3">Hi-Tech Lab 3</option>
                <option value="Smart Classroom">Smart Classroom</option>
              </select>
            </div>
            <div>
              <label style="font-size: 0.72rem; font-weight: 800; color: var(--text-muted); text-transform: uppercase;">Hardware Component *</label>
              <select id="defectItemName" class="form-input" style="width:100%; padding:0.45rem 0.6rem; border-radius:6px; border: 1px solid var(--border-color); font-size:0.85rem;">
                ${itemOptions}
              </select>
            </div>
          </div>

          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.85rem;">
            <div>
              <label style="font-size: 0.72rem; font-weight: 800; color: var(--text-muted); text-transform: uppercase;">Defect Condition *</label>
              <select id="defectType" class="form-input" style="width:100%; padding:0.45rem 0.6rem; border-radius:6px; border: 1px solid var(--border-color); font-size:0.85rem;">
                <option value="Faulty">⚠️ Faulty (Operational with issues)</option>
                <option value="Broken">💥 Broken (Completely Down)</option>
                <option value="Missing">❌ Missing / Stolen</option>
                <option value="Needs Replacement">🔄 Needs Replacement</option>
              </select>
            </div>
            <div>
              <label style="font-size: 0.72rem; font-weight: 800; color: var(--text-muted); text-transform: uppercase;">Quantity Defective *</label>
              <input type="number" id="defectQty" value="1" min="1" max="100" class="form-input" style="width:100%; padding:0.45rem 0.6rem; border-radius:6px; border: 1px solid var(--border-color); font-size:0.85rem; box-sizing:border-box;">
            </div>
          </div>

          <div>
            <label style="font-size: 0.72rem; font-weight: 800; color: var(--text-muted); text-transform: uppercase;">Inspection Remarks / Root Cause</label>
            <textarea id="defectRemarks" rows="3" class="form-input" style="width:100%; padding:0.45rem 0.6rem; border-radius:6px; border: 1px solid var(--border-color); font-size:0.85rem; box-sizing:border-box;" placeholder="Describe physical condition, serial number, error codes, or troubleshooting done..."></textarea>
          </div>
        </div>
      `, () => {
        const udise = document.getElementById('defectUdise').value.trim();
        const schoolSelect = document.getElementById('defectSchoolSelect');
        const selectedSchoolName = (schoolSelect.value || '').split(' (')[0].trim() || 'School';
        const district = document.getElementById('defectDistrict').value.trim() || 'NAGAPATTINAM';
        const labNo = document.getElementById('defectLabNo').value;
        const itemName = document.getElementById('defectItemName').value;
        const defectType = document.getElementById('defectType').value;
        const qty = parseInt(document.getElementById('defectQty').value) || 1;
        const remarks = document.getElementById('defectRemarks').value.trim();

        if (!itemName) { alert('Please select a hardware component'); return; }

        const defectData = {
          schoolName: selectedSchoolName,
          udise: udise || 'N/A',
          district: district,
          labNo: labNo,
          itemName: itemName,
          defectType: defectType,
          qty: qty,
          remarks: remarks,
          reportedBy: 'State Admin'
        };

        window.adminStore.recordHardwareDefect(udise, defectData);
        alert(`Hardware defect logged for ${qty}x ${itemName} at ${selectedSchoolName}`);
        this._closeModal('adminAddDefectModal');
        this.render();
      }, 'Save Defect Log');
    }

    /** Type-ahead for the defect log: searches all schools, fills UDISE and district when one is picked. */
    onDefectSchoolChange(text) {
      const value = String(text || '').trim();
      const db = window.schoolDb;
      if (!value || !db || !db.ready) return;
      const list = document.getElementById('defectSchoolList');
      const code = (value.match(/\b\d{11}\b/) || [])[0];
      const picked = code ? db.get(code) : null;
      if (picked) {
        const uInput = document.getElementById('defectUdise');
        const dInput = document.getElementById('defectDistrict');
        if (uInput) uInput.value = picked.udise;
        if (dInput) dInput.value = picked.district;
        const typeSel = document.getElementById('defectLabNo');
        if (typeSel && picked.type === 'SB') typeSel.value = 'Smart Classroom';
        return;
      }
      if (list && value.length >= 3) {
        list.innerHTML = db.search(value, { limit: 20 }).map(x => '<option value="' + x.schoolName.replace(/"/g, '&quot;') + ' (' + x.district + ') - ' + x.udise + '"></option>').join('');
      }
    }

    deleteDefect(defectId) {
      if (confirm('Are you sure you want to delete this hardware defect record?')) {
        const res = window.adminStore.deleteDefect(defectId);
        alert(res.message);
        this.render();
      }
    }

    // ═══════════════════════════════════════════════════════
    // UTILITY: Generic Modal Builder & CSV Parser
    // ═══════════════════════════════════════════════════════

    _showModal(id, title, bodyHtml, onSave, saveLabel) {
      const existing = document.getElementById(id);
      if (existing) existing.remove();

      const saveId = id + '_saveBtn';
      const modalHtml = `
        <div id="${id}" style="position: fixed; inset: 0; background: rgba(0,0,0,0.6); z-index: 110000; display: flex; align-items: center; justify-content: center; padding: 1rem;">
          <div style="background: var(--bg-card, #ffffff); border-radius: 14px; width: 600px; max-width: 95vw; max-height: 85vh; display: flex; flex-direction: column; overflow: hidden; box-shadow: 0 20px 40px rgba(0,0,0,0.3);">
            <div style="padding: 1rem 1.25rem; border-bottom: 1px solid var(--border-color, #e2e8f0); display: flex; justify-content: space-between; align-items: center;">
              <div style="font-weight: 800; font-size: 0.95rem; color: var(--text-primary, #0f172a);">${title}</div>
              <button type="button" onclick="document.getElementById('${id}').remove()" class="btn btn-xs btn-outline" style="border:none; font-size: 1rem; cursor: pointer;">✕</button>
            </div>
            <div style="padding: 1.25rem; overflow-y: auto; flex: 1;">
              ${bodyHtml}
            </div>
            <div style="padding: 0.85rem 1.25rem; border-top: 1px solid var(--border-color, #e2e8f0); display: flex; justify-content: flex-end; gap: 0.5rem; background: var(--bg-main, #f8fafc);">
              <button type="button" onclick="document.getElementById('${id}').remove()" class="btn btn-sm btn-outline">Cancel</button>
              <button type="button" id="${saveId}" class="btn btn-sm btn-primary">${saveLabel || 'Save'}</button>
            </div>
          </div>
        </div>
      `;

      const div = document.createElement('div');
      div.innerHTML = modalHtml;
      document.body.appendChild(div.firstElementChild);

      // Attach save handler
      if (onSave) {
        document.getElementById(saveId).addEventListener('click', onSave);
      }
    }

    _closeModal(id) {
      const el = document.getElementById(id);
      if (el) el.remove();
    }

    _parseCsv(text) {
      if (!text || !text.trim()) return [];
      if (text.startsWith('PK') || /[\x00-\x08\x0E-\x1F\uFFFD]/.test(text.slice(0, 150))) return [];
      const lines = text.trim().split(/\r?\n/).map(l => l.trim()).filter(l => l);
      if (lines.length < 2) return [];

      const firstLine = lines[0];
      let delimiter = ',';
      if (firstLine.includes('\t')) delimiter = '\t';
      else if (firstLine.includes(';') && !firstLine.includes(',')) delimiter = ';';
      else if (firstLine.includes('|') && !firstLine.includes(',')) delimiter = '|';

      const parseLine = (line) => {
        if (delimiter === '\t' || delimiter === '|' || delimiter === ';') {
          return line.split(delimiter).map(v => v.replace(/^["']|["']$/g, '').trim());
        }
        const matches = [];
        let current = '';
        let inQuotes = false;
        for (let i = 0; i < line.length; i++) {
          const char = line[i];
          if (char === '"' || char === "'") {
            inQuotes = !inQuotes;
          } else if (char === ',' && !inQuotes) {
            matches.push(current.trim());
            current = '';
          } else {
            current += char;
          }
        }
        matches.push(current.trim());
        return matches.map(v => v.replace(/^["']|["']$/g, '').trim());
      };

      const headers = parseLine(lines[0]);
      const data = [];

      for (let i = 1; i < lines.length; i++) {
        const vals = parseLine(lines[i]);
        if (vals.length === 0 || vals.every(v => !v)) continue;
        const obj = {};
        headers.forEach((h, idx) => {
          obj[h] = vals[idx] !== undefined ? vals[idx] : '';
        });
        data.push(obj);
      }
      return data;
    }
  }

  window.adminViews = new AdminViews();

})(window);
