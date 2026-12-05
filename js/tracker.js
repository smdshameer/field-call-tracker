/**
 * Field Call Tracker - Table Rendering, Filtering, Sorting & Drawer Controller
 */

class FieldCallTracker {
  constructor() {
    this.tableBody = null;
    this.searchQuery = '';
    this.filterDistrict = 'ALL';
    this.filterBlock = 'ALL';
    this.filterOwner = 'ALL';
    this.filterStatus = 'ALL';
    this.filterCategory = 'ALL';
    this.filterZone = 'ALL';
    this.sortColumn = 'id';
    this.sortDirection = 'asc'; // 'asc' or 'desc'

    this.activeEditId = null;
  }

  init() {
    this.tableBody = document.getElementById('tableBody');

    try { this.setupEventListeners(); } catch(e) { console.error('[tracker] setupEventListeners error:', e); }
    try { this.render(); } catch(e) { console.error('[tracker] render error:', e); }

    // Subscribe to state updates to automatically re-render the grid
    if (window.appStore) {
      window.appStore.subscribe(() => {
        try { this.render(); } catch(e) { console.error('[tracker] subscribe render error:', e); }
      });
    }
  }

  /** Schools whose name, code, block or district contain every typed word; the engineer's own districts first. */
  findSchools(text, limit = 8) {
    const words = String(text || '').toLowerCase().split(/\s+/).filter(Boolean);
    const list = (window.schoolDb && window.schoolDb.list) || [];
    if (!words.length || words.join('').length < 2) return [];
    const me = window.authStore && window.authStore.currentUser;
    const key = window.districtKey || ((d) => String(d || '').toLowerCase());
    const mine = new Set(me && me.role === 'FIELD_ENGINEER' ? [me.district].concat(me.districts || []).map(key) : []);
    const found = [];
    for (const s of list) {
      const hay = s._q || (s.schoolName + ' ' + s.udise + ' ' + s.block + ' ' + s.district).toLowerCase();
      if (!words.every((w) => hay.includes(w))) continue;
      const name = String(s.schoolName).toLowerCase();
      found.push({ s, rank: (mine.size && !mine.has(key(s.district)) ? 2 : 0) + (name.startsWith(words[0]) ? 0 : 1) });
    }
    return found.sort((a, b) => a.rank - b.rank || String(a.s.schoolName).localeCompare(b.s.schoolName)).slice(0, limit).map((x) => x.s);
  }

  setupSchoolSuggest(input) {
    const box = document.createElement('div');
    box.id = 'addSchoolSuggest';
    box.className = 'lg-suggest';
    box.setAttribute('role', 'listbox');
    box.hidden = true;
    input.insertAdjacentElement('afterend', box);
    input.setAttribute('autocomplete', 'off');
    let matches = [], active = -1;
    const close = () => { box.hidden = true; active = -1; };
    const mark = () => [...box.children].forEach((el, i) => el.setAttribute('aria-selected', String(i === active)));
    const pick = (s) => {
      const set = (id, value) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.value = value || '';
        el.dispatchEvent(new Event('input', { bubbles: true }));
      };
      set('addBlock', s.block);
      set('addUdise', s.udise);   // also fills the distance from the base
      input.value = s.schoolName;
      close();
    };
    const note = (text) => {
      const el = document.createElement('div');
      el.className = 'lg-suggest-note';
      el.textContent = text;
      box.replaceChildren(el);
      box.hidden = false;
    };
    const show = () => {
      const text = input.value.trim();
      if (text.length < 2) return close();
      if (!window.schoolDb || !window.schoolDb.list || !window.schoolDb.list.length) return note('The school list is still loading...');
      matches = this.findSchools(text);
      active = -1;
      if (!matches.length) return note('No school found. You can type the details yourself.');
      box.replaceChildren(...matches.map((s) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.setAttribute('role', 'option');
        const name = document.createElement('strong');
        name.textContent = s.schoolName;
        const where = document.createElement('span');
        where.textContent = [s.block, s.district, s.udise].filter(Boolean).join(' · ');
        b.append(name, where);
        b.addEventListener('pointerdown', (e) => e.preventDefault());   // keep the focus so the list stays for the tap
        b.addEventListener('click', () => pick(s));
        return b;
      }));
      box.hidden = false;
    };
    input.addEventListener('input', show);
    input.addEventListener('blur', () => setTimeout(close, 150));
    input.addEventListener('keydown', (e) => {
      if (box.hidden) return;
      if (e.key === 'Escape') { close(); e.stopPropagation(); }
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        active = (active + (e.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length;
        mark();
      } else if (e.key === 'Enter' && matches[active]) { e.preventDefault(); pick(matches[active]); }
    });
    const form = input.closest('form');
    if (form) form.addEventListener('reset', close);
  }

  setupEventListeners() {
    // Search Input
    const searchInput = document.getElementById('searchInput');
    if (searchInput) {
      searchInput.addEventListener('input', (e) => {
        this.searchQuery = e.target.value.toLowerCase().trim();
        this.render();
      });
    }

    const districtFilter = document.getElementById('districtFilter');
    if (districtFilter) {
      districtFilter.addEventListener('change', (e) => {
        this.filterDistrict = e.target.value;
        this.render();
      });
      this.setupCustomDownwardDropdown('districtFilter');
    }

    // Filter Selects
    const blockFilter = document.getElementById('blockFilter');
    if (blockFilter) {
      blockFilter.addEventListener('change', (e) => {
        this.filterBlock = e.target.value;
        this.render();
      });
      this.setupCustomDownwardDropdown('blockFilter');
    }

    const statusFilter = document.getElementById('statusFilter');
    if (statusFilter) {
      statusFilter.addEventListener('change', (e) => {
        this.filterStatus = e.target.value;
        this.render();
      });
      this.setupCustomDownwardDropdown('statusFilter');
    }

    const categoryFilter = document.getElementById('categoryFilter');
    if (categoryFilter) {
      categoryFilter.addEventListener('change', (e) => {
        this.filterCategory = e.target.value;
        this.render();
      });
      this.setupCustomDownwardDropdown('categoryFilter');
    }

    const zoneFilter = document.getElementById('zoneFilter');
    if (zoneFilter) {
      zoneFilter.addEventListener('change', (e) => {
        this.filterZone = e.target.value;
        this.render();
      });
      this.setupCustomDownwardDropdown('zoneFilter');
    }

    // Reset Filters Button
    const resetFiltersBtn = document.getElementById('resetFiltersBtn');
    if (resetFiltersBtn) {
      resetFiltersBtn.addEventListener('click', () => {
        this.searchQuery = '';
        this.filterBlock = 'ALL';
        this.filterDistrict = 'ALL';
        this.filterOwner = 'ALL';
        this.filterStatus = 'ALL';
        this.filterCategory = 'ALL';
        this.filterZone = 'ALL';
        if (window.setLabFilter) window.setLabFilter('ALL');

        if (searchInput) searchInput.value = '';
        if (blockFilter) blockFilter.value = 'ALL';
        if (statusFilter) statusFilter.value = 'ALL';
        if (categoryFilter) categoryFilter.value = 'ALL';
        if (zoneFilter) zoneFilter.value = 'ALL';

        this.render();
      });
    }

    // KPI Cards Click Filters
    const cardTotal = document.getElementById('kpiCardTotal');
    const cardCompleted = document.getElementById('kpiCardCompleted');
    const cardInProgress = document.getElementById('kpiCardInProgress');
    const cardNotStarted = document.getElementById('kpiCardNotStarted');
    const cardConveyance = document.getElementById('kpiCardConveyance');
    const cardAvgAge = document.getElementById('kpiCardAvgAge');

    if (cardTotal && statusFilter) {
      cardTotal.addEventListener('click', () => {
        statusFilter.value = 'ALL';
        this.filterStatus = 'ALL';
        this.render();
        this.scrollToTable();
      });
    }

    if (cardCompleted && statusFilter) {
      cardCompleted.addEventListener('click', () => {
        statusFilter.value = 'Completed';
        this.filterStatus = 'Completed';
        this.render();
        this.scrollToTable();
      });
    }

    if (cardInProgress && statusFilter) {
      cardInProgress.addEventListener('click', () => {
        statusFilter.value = 'In Progress';
        this.filterStatus = 'In Progress';
        this.render();
        this.scrollToTable();
      });
    }

    if (cardNotStarted && statusFilter) {
      cardNotStarted.addEventListener('click', () => {
        statusFilter.value = 'Not Started';
        this.filterStatus = 'Not Started';
        this.render();
        this.scrollToTable();
      });
    }

    if (cardConveyance && statusFilter) {   // the travel claim is for visits that were done
      cardConveyance.addEventListener('click', () => {
        statusFilter.value = 'Completed';
        this.filterStatus = 'Completed';
        this.render();
        this.scrollToTable();
      });
    }

    if (cardAvgAge) {   // oldest tickets first
      cardAvgAge.addEventListener('click', () => {
        this.sortColumn = 'ageDays';
        this.sortDirection = 'desc';
        this.render();
        this.scrollToTable();
      });
    }

    // Table Headers Sorting
    const thElements = document.querySelectorAll('.data-table th[data-sort]');
    thElements.forEach(th => {
      th.addEventListener('click', () => {
        const col = th.getAttribute('data-sort');
        if (this.sortColumn === col) {
          this.sortDirection = this.sortDirection === 'asc' ? 'desc' : 'asc';
        } else {
          this.sortColumn = col;
          this.sortDirection = 'asc';
        }
        this.render();
      });
    });

    // Drawer Forms & Events
    this.setupDrawerEvents();
  }

  setupDrawerEvents() {
    const editDrawerOverlay = document.getElementById('editDrawerOverlay');
    const closeEditDrawer = document.getElementById('closeEditDrawer');
    const cancelEditBtn = document.getElementById('cancelEditBtn');
    const editCallForm = document.getElementById('editCallForm');

    const closeDrawerFn = () => {
      if (editDrawerOverlay) editDrawerOverlay.classList.remove('active');
    };

    if (closeEditDrawer) closeEditDrawer.addEventListener('click', closeDrawerFn);
    if (cancelEditBtn) cancelEditBtn.addEventListener('click', closeDrawerFn);

    // Live Auto-calculate conveyance in edit & add forms
    const updateConveyanceValue = (distEl, costEl) => {
      if (!distEl || !costEl) return;
      const dist = parseFloat(distEl.value);
      if (!isNaN(dist) && dist >= 0) {
        const userRate = (window.authStore && window.authStore.currentUser && window.authStore.currentUser.conveyanceRate) ? parseFloat(window.authStore.currentUser.conveyanceRate) : null;
        let rate = (userRate && !isNaN(userRate) && userRate > 0) ? userRate : ((window.appStore && window.appStore.settings && window.appStore.settings.ratePerKm) ? parseFloat(window.appStore.settings.ratePerKm) : 5);
        if (distInput.id === 'editDistanceKm' && window.headReview && window.headReview.active) rate = window.headReview.rateFor(window.headReview.call);
        costEl.value = `₹${Math.round(dist * rate)}`;
      } else {
        costEl.value = '';
      }
    };

    const editDistanceInput = document.getElementById('editDistanceKm');
    const editConveyanceInput = document.getElementById('editConveyanceCost');
    const addDistanceInput = document.getElementById('addDistanceKm');
    const addConveyanceInput = document.getElementById('addConveyanceCost');
    const editStatusSelect = document.getElementById('editStatus');
    const editDateClosedInput = document.getElementById('editDateClosed');

    if (editDistanceInput && editConveyanceInput) {
      ['input', 'change', 'keyup', 'paste'].forEach(evtType => {
        editDistanceInput.addEventListener(evtType, () => updateConveyanceValue(editDistanceInput, editConveyanceInput));
      });
    }

    // Add Call form: the 11-digit UDISE code fills in the school name and block from the school list
    const udiseBox = document.getElementById('addUdise');
    if (udiseBox) {
      const fillSchool = () => {
        const code = String(udiseBox.value || '').trim();
        const hint = document.getElementById('addSchoolHint');
        const say = (t) => { if (hint) hint.textContent = t; };
        if (!/^\d{11}$/.test(code)) return say('Type the 11-digit code and the school and block fill in.');
        const sc = window.schoolDb && window.schoolDb.get ? window.schoolDb.get(code) : null;
        if (!sc) return say('This code is not in the school list. Type the school name and block.');
        const name = document.getElementById('addSchoolName'), block = document.getElementById('addBlock');
        if (name && !name.value.trim()) name.value = sc.schoolName;
        if (block && !block.value.trim()) block.value = sc.block || '';
        say([sc.schoolName, sc.block, sc.district].filter(Boolean).join(', '));
      };
      ['input', 'change'].forEach((evt) => udiseBox.addEventListener(evt, fillSchool));
    }

    // Add Call form: type part of a school's name and pick it; name, UDISE code and block fill in
    const schoolBox = document.getElementById('addSchoolName');
    if (schoolBox) this.setupSchoolSuggest(schoolBox);

    // Add Call form: once the UDISE code is complete, prefill the distance from the engineer's base
    const addUdiseInput = document.getElementById('addUdise');
    if (addUdiseInput && window.ticketDistance) {
      ['input', 'change'].forEach(evtType => addUdiseInput.addEventListener(evtType, () => window.ticketDistance.fillAdd(addUdiseInput.value)));
    }

    if (addDistanceInput && addConveyanceInput) {
      ['input', 'change', 'keyup', 'paste'].forEach(evtType => {
        addDistanceInput.addEventListener(evtType, () => updateConveyanceValue(addDistanceInput, addConveyanceInput));
      });
    }

    if (editStatusSelect && editDateClosedInput) {
      editStatusSelect.addEventListener('change', () => { this.showFormError(''); });
      editStatusSelect.addEventListener('change', (e) => {
        if (e.target.value === 'Completed') {
          if (!editDateClosedInput.value) {
            editDateClosedInput.value = window.appStore._today();
          }
        }
      });
    }

    // HM Signed Sheet File Input Handler
    const hmSignedInput = document.getElementById('editHmSignedSheetInput');
    const hmPreviewContainer = document.getElementById('hmSignedSheetPreviewContainer');
    const hmThumbnail = document.getElementById('hmSignedSheetThumbnail');
    const removeHmBtn = document.getElementById('removeHmSignedSheetBtn');
    const viewHmBtn = document.getElementById('viewHmSignedSheetBtn');

    if (hmSignedInput) {
      hmSignedInput.addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (file) {
          // kept larger than site photos so the signature and stamp stay readable
          window.photos.shrink(file, 2000, 0.8).catch(() => { alert('Could not read that file. Please try again.'); return null; }).then((data) => {
            if (data === null) return;
            this.activeHmSignedSheet = data;
            if (hmThumbnail) hmThumbnail.src = this.activeHmSignedSheet;
            if (hmPreviewContainer) hmPreviewContainer.style.display = 'flex';
            const fileNameEl = document.getElementById('hmSignedFileName');
            if (fileNameEl) fileNameEl.textContent = file.name;
          });
        }
      });
    }

    if (removeHmBtn) {
      removeHmBtn.addEventListener('click', () => {
        this.activeHmSignedSheet = '';
        if (hmSignedInput) hmSignedInput.value = '';
        if (hmPreviewContainer) hmPreviewContainer.style.display = 'none';
      });
    }

    if (viewHmBtn) {
      viewHmBtn.addEventListener('click', () => {
        if (this.activeHmSignedSheet) {
          const viewOverlay = document.getElementById('viewHmSheetOverlay');
          const fullImg = document.getElementById('viewHmSheetFullImage');
          if (fullImg) fullImg.src = this.activeHmSignedSheet;
          const viewTitle = document.getElementById('viewHmSheetTitle');
          if (viewTitle) viewTitle.textContent = 'Headmaster signed report';
          if (viewOverlay) viewOverlay.classList.add('active');
        }
      });
    }

    // Multi-Photo Site Completion / Status Photo File Listener
    this.activeSitePhotos = [];
    const sitePhotoInput = document.getElementById('editSitePhotoInput');

    if (sitePhotoInput) {
      sitePhotoInput.addEventListener('change', (e) => {
        const picked = Array.from(e.target.files);
        if (picked.length > 0) {
          const list = this.activeSitePhotos;   // the drawer may be reopened for another ticket while a large photo is read
          // five photos per school: the HM report and up to four site photos
          const MAX = 4;
          const files = picked.slice(0, Math.max(0, MAX - list.length));
          if (files.length < picked.length) alert('Only ' + MAX + ' site photos per school (plus the HM report). ' + (files.length ? 'Adding the first ' + files.length + '.' : 'Remove one first to add another.'));
          files.reduce((chain, file) => chain.then(() => window.photos.shrink(file, 1600, 0.7)).then(async (data) => {
            const ref = await window.photos.refOf(data);
            if ((await Promise.all(list.map(window.photos.refOf))).includes(ref)) {
              alert('This photo is already added: ' + file.name + '. Please choose a different one.');
              return;
            }
            if (list.length < MAX) list.push(data);   // photos picked again while the first ones were still being read
            this.renderSitePhotosGrid();
          }).catch(() => alert('Could not read ' + file.name + '. Please add it again.')), Promise.resolve())
            .then(() => { sitePhotoInput.value = ''; }); // Reset input to allow adding more
        }
      });
    }

    // Delete Call Button Listener
    const deleteCallBtn = document.getElementById('deleteCallBtn');
    if (deleteCallBtn) {
      deleteCallBtn.addEventListener('click', () => {
        if (!this.activeEditId) return;
        const call = window.appStore.getCallById(this.activeEditId);
        const name = call ? call.schoolName : 'this call';
        if (confirm(`⚠️ ARE YOU SURE YOU WANT TO DELETE THIS CALL?\n\n"${name}" will be permanently removed.`)) {
          window.appStore.deleteCall(this.activeEditId);
          closeDrawerFn();
          this.render();
        }
      });
    }

    // View HM Sheet Overlay Close
    const closeViewHmOverlay = () => {
      const viewOverlay = document.getElementById('viewHmSheetOverlay');
      if (viewOverlay) viewOverlay.classList.remove('active');
    };
    const closeViewHmBtn1 = document.getElementById('closeViewHmSheet');
    const closeViewHmBtn2 = document.getElementById('closeViewHmSheetBtn');
    if (closeViewHmBtn1) closeViewHmBtn1.addEventListener('click', closeViewHmOverlay);
    if (closeViewHmBtn2) closeViewHmBtn2.addEventListener('click', closeViewHmOverlay);

    // Helper for safe DOM value extraction
    const getV = (id, def = '') => {
      const el = document.getElementById(id);
      return el ? el.value : def;
    };

    // Handle Edit Form Submit
    if (editCallForm) {
      this.saveBound = true;   // the fallback save in index.html then stays out of the way
      editCallForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const form = editCallForm;
        const activeId = this.activeEditId || (form ? form.getAttribute('data-active-id') : null) || window.activeEditId || window.currentEditCallId;
        if (!activeId) {
          console.error('No active call ID for editCallForm submission');
          return;
        }

        // An engineer closing a ticket (Not Started / In Progress / Incomplete / Cancelled -> Completed) must say what was done, when, and show a site photo.
        // Tickets already Completed (for example closed in the portal) can still be edited, and the Reporting Head may correct any record.
        const requireMsg = this.completedRequirements(activeId);
        if (requireMsg) { this.showFormError(requireMsg.text, requireMsg.fieldId); e.stopPropagation(); return; }   // stopPropagation: the document-level save in index.html must not save it anyway
        this.showFormError('');

        let updatedData = this.readVisitForm(activeId);
        let rate;   // the Head's own ₹/km must not price an engineer's travel
        if (window.headReview && window.headReview.active) {
          updatedData = window.headReview.changes(activeId, updatedData);
          rate = window.headReview.rateFor(window.appStore.getCallById(activeId) || {});
        }

        if (window.appStore && typeof window.appStore.updateCall === 'function' && Object.keys(updatedData).length) {
          window.appStore.updateCall(activeId, updatedData, rate);
        }
        closeDrawerFn();
        try { this.render(); } catch(e) {}
        try {
          if (window.dashboard && typeof window.dashboard.updateDashboard === 'function' && window.appStore) {
            window.dashboard.updateDashboard(window.appStore.calls, window.appStore.settings);
          }
        } catch(e) {}
        try { if (typeof window.generateAndPopulateDailyReport === 'function') window.generateAndPopulateDailyReport(); } catch(e) {}
        try { if (typeof window.renderSingleCallCards === 'function') window.renderSingleCallCards(); } catch(e) {}
      });
    }
    this.readVisitForm = (activeId) => {
        const distRaw = getV('editDistanceKm');
        let distVal = null;
        if (distRaw !== '' && distRaw !== null && distRaw !== undefined) {
          const parsed = parseFloat(distRaw);
          if (!isNaN(parsed) && parsed >= 0) {
            distVal = parsed;
          }
        }

        const userRate = (window.authStore && window.authStore.currentUser && window.authStore.currentUser.conveyanceRate) ? parseFloat(window.authStore.currentUser.conveyanceRate) : null;
        const rate = (userRate && !isNaN(userRate) && userRate > 0) ? userRate : ((window.appStore && window.appStore.settings && window.appStore.settings.ratePerKm) ? parseFloat(window.appStore.settings.ratePerKm) : 5);

        return {
          status: getV('editStatus', 'Not Started'),
          distanceKm: distVal !== null ? distVal : null,
          conveyanceCost: distVal !== null ? Math.round(distVal * rate) : null,
          isManualInput: distVal !== null,
          distanceSource: window.ticketDistance ? window.ticketDistance.sourceFor('editDistanceKm', distVal, (window.appStore && window.appStore.calls || []).find(c => String(c.id) === String(activeId))) : null,
          dateClosed: getV('editDateClosed', ''),
          visitedBy: getV('editVisitedBy'),
          ...(getV('editIssue').trim() ? { issue: getV('editIssue').trim() } : {}),   // a cleared box never wipes the ticket's issue
          actionTaken: getV('editActionTaken', ''),
          materialsUsed: getV('editMaterialsUsed', ''),
          remark: getV('editRemark', ''),
          ownCashSpent: parseFloat(getV('editOwnCashSpent', 0)) || 0,
          ownCashReason: getV('editOwnCashReason', ''),
          addlIssues: getV('editAddlIssues', ''),
          missingMaterials: getV('editMissingMaterials', ''),
          escalationFlag: getV('editEscalationFlag', 'NONE'),
          reasonIncomplete: getV('editReasonIncomplete', ''),
          hmName: getV('editHmName', ''),
          hmSignedSheet: this.activeHmSignedSheet || '',
          sitePhoto: (this.activeSitePhotos && this.activeSitePhotos.length > 0) ? this.activeSitePhotos[0] : '',
          sitePhotos: this.activeSitePhotos || []
        };
    };

    // Add Call Modal
    const addCallBtn = document.getElementById('addCallBtn');
    const addCallModalOverlay = document.getElementById('addCallModalOverlay');
    const closeAddModal = document.getElementById('closeAddModal');
    const cancelAddBtn = document.getElementById('cancelAddBtn');
    const addCallForm = document.getElementById('addCallForm');

    if (addCallBtn && addCallModalOverlay) {
      addCallBtn.addEventListener('click', () => {
        addCallModalOverlay.classList.add('active');
      });
    }

    const closeAddFn = () => {
      if (addCallModalOverlay) addCallModalOverlay.classList.remove('active');
      if (addCallForm) addCallForm.reset();
    };

    if (closeAddModal) closeAddModal.addEventListener('click', closeAddFn);
    if (cancelAddBtn) cancelAddBtn.addEventListener('click', closeAddFn);

    if (addCallForm) {
      addCallForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const newCallData = {
          udise: getV('addUdise'),
          schoolName: getV('addSchoolName'),
          block: getV('addBlock'),
          issue: getV('addIssue'),
          category: getV('addCategory'),
          labType: getV('addLabType'),
          contactNo: getV('addContactNo'),
          zone611001: getV('addZone'),
          status: getV('addStatus', 'PENDING'),
          distanceKm: getV('addDistanceKm', ''),
          isManualInput: getV('addDistanceKm', '') !== '',   // without this the store drops the distance
          distanceSource: window.ticketDistance ? window.ticketDistance.sourceFor('addDistanceKm', getV('addDistanceKm', '')) : null,
          visitedBy: getV('addVisitedBy'),
          actionTaken: getV('addActionTaken'),
          materialsUsed: getV('addMaterialsUsed'),
          ownCashSpent: parseFloat(getV('addOwnCashSpent', 0)) || 0,
          ownCashReason: getV('addOwnCashReason'),
        };

        if (window.appStore && typeof window.appStore.addCall === 'function') {
          window.appStore.addCall(newCallData);
        }
        closeAddFn();
        try { this.render(); } catch(e) {}
        try {
          if (window.dashboard && typeof window.dashboard.updateDashboard === 'function' && window.appStore) {
            window.dashboard.updateDashboard(window.appStore.calls, window.appStore.settings);
          }
        } catch(e) {}
        try { if (typeof window.generateAndPopulateDailyReport === 'function') window.generateAndPopulateDailyReport(); } catch(e) {}
        try { if (typeof window.renderSingleCallCards === 'function') window.renderSingleCallCards(); } catch(e) {}
      });
    }

    // Auth Modal Triggers & Form Listeners
    const switchUserBtn = document.getElementById('switchUserBtn');
    const authModalOverlay = document.getElementById('authModalOverlay');
    const closeAuthModal = document.getElementById('closeAuthModal');
    const closeAuthBtn = document.getElementById('closeAuthBtn');
    const tabLoginBtn = document.getElementById('tabLoginBtn');
    const tabSignupBtn = document.getElementById('tabSignupBtn');
    const tabHeadBtn = document.getElementById('tabHeadBtn');
    const loginForm = document.getElementById('loginForm');
    const signupForm = document.getElementById('signupForm');
    const demoEngineerBtn = document.getElementById('demoEngineerBtn');

    if (switchUserBtn && authModalOverlay) {
      switchUserBtn.addEventListener('click', () => {
        authModalOverlay.classList.add('active');
      });
    }

    const closeAuthFn = () => {
      if (authModalOverlay) authModalOverlay.classList.remove('active');
    };
    if (closeAuthModal) closeAuthModal.addEventListener('click', closeAuthFn);
    if (closeAuthBtn) closeAuthBtn.addEventListener('click', closeAuthFn);

    if (tabLoginBtn && tabSignupBtn && loginForm && signupForm) {
      tabLoginBtn.addEventListener('click', () => {
        tabLoginBtn.className = 'btn btn-sm btn-primary';
        tabSignupBtn.className = 'btn btn-sm btn-outline';
        if (tabHeadBtn) tabHeadBtn.className = 'btn btn-sm btn-outline';
        loginForm.style.display = 'block';
        signupForm.style.display = 'none';
      });

      tabSignupBtn.addEventListener('click', () => {
        tabSignupBtn.className = 'btn btn-sm btn-primary';
        tabLoginBtn.className = 'btn btn-sm btn-outline';
        if (tabHeadBtn) tabHeadBtn.className = 'btn btn-sm btn-outline';
        signupForm.style.display = 'block';
        loginForm.style.display = 'none';
      });

      if (tabHeadBtn) {
        tabHeadBtn.addEventListener('click', () => {
          alert('Please sign in with your Reporting Head email and password.');
        });
      }
    }

    if (demoEngineerBtn) {
      demoEngineerBtn.addEventListener('click', () => {
        alert('Demo login is disabled. Please sign in with your own email and password.');
      });
    }

    if (loginForm) {
      loginForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const email = document.getElementById('loginEmail').value;
        const pass = document.getElementById('loginPassword').value;
        try {
          const user = await window.authStore.login(email, pass);
          this.updateUserProfileUI();
          if (typeof window.updateUserHeaderUI === 'function') window.updateUserHeaderUI();
          if (user.homeBaseLocation) {
            localStorage.setItem('fieldTracker_homeBase', user.homeBaseLocation);
            const homeInput = document.getElementById('routeHomeBaseInput');
            if (homeInput) homeInput.value = user.homeBaseLocation;
          }
          closeAuthFn();
          alert(`✅ Welcome, ${user.name}!\nAssigned District: ${user.district || 'Nagapattinam'}`);
        } catch (err) {
          alert(err.message);
        }
      });
    }

    if (signupForm) {
      signupForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const name = document.getElementById('signupName').value;
        const email = document.getElementById('signupEmail').value;
        const contact = document.getElementById('signupContact').value;
        const empId = document.getElementById('signupEmpId').value;
        const district = document.getElementById('signupDistrict').value;
        const homeBase = document.getElementById('signupHomeBase') ? document.getElementById('signupHomeBase').value : '';
        const pass = document.getElementById('signupPassword').value;

        try {
          const user = await window.authStore.signup(name, email, contact, empId, district, pass, 'FIELD_ENGINEER', homeBase);
          this.updateUserProfileUI();
          if (typeof window.updateUserHeaderUI === 'function') window.updateUserHeaderUI();
          if (homeBase) {
            localStorage.setItem('fieldTracker_homeBase', homeBase);
            const homeInput = document.getElementById('routeHomeBaseInput');
            if (homeInput) homeInput.value = homeBase;
          }
          closeAuthFn();
          alert(`🎉 Account Registered Successfully!\n\nWelcome ${user.name} (Emp ID: ${user.empId})\nAssigned District: ${user.district}`);
        } catch (err) {
          alert(err.message);
        }
      });
    }

    const resetPasswordForm = document.getElementById('resetPasswordForm');
    if (resetPasswordForm) {
      resetPasswordForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const email = document.getElementById('resetEmail').value;
        const pass1 = document.getElementById('resetNewPassword').value;
        const pass2 = document.getElementById('resetConfirmPassword').value;

        if (pass1 !== pass2) {
          alert('⚠️ Passwords do not match! Please check and re-enter.');
          return;
        }

        try {
          const user = window.authStore.resetPassword(email, pass1);
          this.updateUserProfileUI();
          if (typeof window.updateUserHeaderUI === 'function') window.updateUserHeaderUI();
          closeAuthFn();
          alert(`🔑 Password Updated Successfully!\n\nWelcome back, ${user.name} (${user.district || 'Nagapattinam'}).`);
        } catch (err) {
          alert(err.message);
        }
      });
    }

    this.updateUserProfileUI();
  }

  updateUserProfileUI() {
    const user = window.authStore ? window.authStore.currentUser : null;
    const nameEl = document.getElementById('userNameDisplay');
    const roleEl = document.getElementById('userRoleDisplay');
    const badgeEl = document.getElementById('userDistrictBadge');

    if (user) {
      if (nameEl) nameEl.textContent = user.name;
      if (roleEl) {
        if (user.role === 'REPORTING_HEAD') {
          roleEl.textContent = `👔 Reporting Head (${user.empId})`;
          roleEl.style.color = '#8b5cf6';
        } else {
          roleEl.textContent = `Field Engineer (${user.empId})`;
          roleEl.style.color = 'var(--text-muted)';
        }
      }
      if (badgeEl) badgeEl.textContent = user.district || 'Nagapattinam';
    }
  }

  /** "Whose tickets" filter: only for districts shared by several engineers (see teamPlan.js). */
  syncOwnerFilter() {
    const tp = window.teamPlan;
    const show = false && !!(tp && tp.loaded && window._hasSharedDistrict);   // hidden for now; set the false to true to bring the filter back
    let sel = document.getElementById('ownerFilter');
    const anchor = document.getElementById('statusFilter_customContainer') || document.getElementById('statusFilter');
    if (!show) {
      if (sel) { sel.style.display = 'none'; const c = document.getElementById('ownerFilter_customContainer'); if (c) c.style.display = 'none'; }
      if (this.filterOwner !== 'ALL') this.filterOwner = 'ALL';
      return;
    }
    if (!sel) {
      if (!anchor) return;
      sel = document.createElement('select');
      sel.id = 'ownerFilter';
      sel.className = 'filter-select';
      anchor.parentNode.insertBefore(sel, anchor.nextSibling);
      sel.addEventListener('change', (e) => { this.filterOwner = e.target.value; this.render(); });
      this._ownerSig = '';
    }
    const me = window.authStore && window.authStore.currentUser;
    const isHead = window.authStore && window.authStore.isReportingHead && window.authStore.isReportingHead();
    const calls = (window.appStore && window.appStore.calls) || [];
    const shared = new Set(tp.sharedDistricts().map(x => x.key));
    const n = {};
    let none = 0;
    calls.forEach(c => { if (c.ownerId) n[c.ownerId] = (n[c.ownerId] || 0) + 1; else if (shared.has(this._dKey(c.district))) none++; });
    const entries = [['ALL', 'All owners']];
    if (!isHead) entries.push(['MINE', 'My tickets']);
    entries.push(['NONE', 'Unassigned (' + none + ')']);
    tp.team.filter(e => isHead || !me || e.id !== me.id).forEach(e => { if (n[e.id]) entries.push([e.id, e.name + ' (' + n[e.id] + ')']); });
    const sig = entries.map(e => e.join(':')).join('|');
    if (this._ownerSig !== sig) {
      sel.innerHTML = '';
      entries.forEach(([v, t]) => { const o = document.createElement('option'); o.value = v; o.textContent = t; sel.appendChild(o); });
      this._ownerSig = sig;
      this.setupCustomDownwardDropdown('ownerFilter');
    }
    sel.value = this.filterOwner;
    if (sel.value !== this.filterOwner) { this.filterOwner = 'ALL'; sel.value = 'ALL'; }
    const c = document.getElementById('ownerFilter_customContainer'); if (c) c.style.display = '';
    const lab = document.querySelector('#ownerFilter_customContainer .trigger-label');
    if (lab && sel.options[sel.selectedIndex]) lab.textContent = sel.options[sel.selectedIndex].textContent;
  }

  /** What is still missing before an engineer may mark this ticket Completed; null when nothing is. */
  completedRequirements(activeId) {
    const val = (id) => { const el = document.getElementById(id); return el ? String(el.value || '').trim() : ''; };
    const isHead = window.authStore && window.authStore.isReportingHead && window.authStore.isReportingHead();
    const prev = window.appStore && window.appStore.getCallById ? window.appStore.getCallById(activeId) : null;
    const status = val('editStatus');
    if (isHead || (status !== 'Completed' && status !== 'Incomplete') || (prev && prev.status === status)) return null;
    if (status === 'Incomplete') {   // a call left open must say why
      if (val('editReasonIncomplete')) return null;
      return { fieldId: 'editReasonIncomplete', text: 'To mark this call Incomplete, say why it could not be closed (Reason).' };
    }
    const missing = [];
    if (!val('editActionTaken')) missing.push({ id: 'editActionTaken', label: 'what was done (Action taken)' });
    if (!val('editDateClosed')) missing.push({ id: 'editDateClosed', label: 'the date closed' });
    if (!(this.activeSitePhotos && this.activeSitePhotos.length)) missing.push({ id: 'editSitePhotoInput', label: 'at least one site photo' });
    if (!missing.length) return null;
    return { fieldId: missing[0].id, text: 'To mark this call Completed, add ' + (missing.length > 1 ? missing.slice(0, -1).map(m => m.label).join(', ') + ' and ' + missing[missing.length - 1].label : missing[0].label) + '.' };
  }

  /** Message at the top of the Log Call form (pop-ups are blocked inside some app windows, so no alert()). */
  showFormError(text, focusId) {
    let box = document.getElementById('editCallError');
    if (!box) {
      const form = document.getElementById('editCallForm');
      if (!form) return;
      box = document.createElement('div');
      box.id = 'editCallError';
      box.setAttribute('role', 'alert');
      form.insertBefore(box, form.firstChild);
    }
    box.textContent = text || '';
    box.style.display = text ? 'block' : 'none';
    document.querySelectorAll('#editCallForm .lg-invalid').forEach(el => el.classList.remove('lg-invalid'));
    if (text && focusId) {
      const el = document.getElementById(focusId);
      if (el) { el.classList.add('lg-invalid'); try { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); el.focus({ preventScroll: true }); } catch (e) {} }
      const status = (document.getElementById('editStatus') || {}).value;
      if (status === 'Completed') {
        ['editActionTaken', 'editDateClosed'].forEach(id => { const e = document.getElementById(id); if (e && !String(e.value || '').trim()) e.classList.add('lg-invalid'); });
        if (!(this.activeSitePhotos && this.activeSitePhotos.length)) { const g = document.getElementById('editSitePhotoInput'); if (g) g.classList.add('lg-invalid'); }
      }
    }
  }

  _dKey(name) { return window.districtKey ? window.districtKey(name) : String(name || '').toLowerCase(); }

  /** District and block drop-downs list only what the signed-in person's tickets contain, with counts. Blocks follow the chosen district. */
  syncFilterOptions() {
    const calls = (window.appStore && window.appStore.calls) || [];
    const canon = (d) => (window.canonicalDistrict ? window.canonicalDistrict(d) : d) || 'Unknown';
    const dSel = document.getElementById('districtFilter');
    const bSel = document.getElementById('blockFilter');
    const setLabel = (id, sel) => {
      const lab = document.querySelector('#' + id + '_customContainer .trigger-label');
      if (lab && sel.options[sel.selectedIndex]) lab.textContent = sel.options[sel.selectedIndex].textContent;
    };
    const fill = (sel, allLabel, entries, current) => {
      const sig = allLabel + '|' + entries.map(e => e[0] + ':' + e[1]).join(',');
      if (sel._sig !== sig) {
        sel.innerHTML = '';
        const add = (v, t) => { const o = document.createElement('option'); o.value = v; o.textContent = t; sel.appendChild(o); };
        add('ALL', allLabel);
        entries.forEach(([name, n]) => add(name, name + ' (' + n + ')'));
        sel._sig = sig;
      }
      sel.value = current;
      if (sel.value !== current) sel.value = 'ALL';
      setLabel(sel.id, sel);
      return sel.value;
    };
    if (dSel) {
      const m = new Map();
      calls.forEach(c => { const n = canon(c.district); m.set(n, (m.get(n) || 0) + 1); });
      const entries = [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
      this.filterDistrict = fill(dSel, 'All districts (' + entries.length + ')', entries, this.filterDistrict || 'ALL');
    }
    if (bSel) {
      const dk = this.filterDistrict && this.filterDistrict !== 'ALL' ? this._dKey(this.filterDistrict) : null;
      const m = new Map();
      calls.forEach(c => {
        if (dk && this._dKey(c.district) !== dk) return;
        const b = String(c.block || '').trim();
        if (!b) return;
        const key = b.toLowerCase();
        const cur = m.get(key) || [b, 0];
        cur[1]++; m.set(key, cur);
      });
      const entries = [...m.values()].sort((a, b) => a[0].localeCompare(b[0]));
      const chosen = this.filterBlock !== 'ALL' ? (entries.find(e => e[0].toLowerCase() === String(this.filterBlock).toLowerCase()) || [])[0] : 'ALL';
      this.filterBlock = fill(bSel, 'All blocks (' + entries.length + ')', entries, chosen || 'ALL');
    }
  }

  getFilteredAndSortedCalls() {
    let list = [...(window.labCalls ? window.labCalls(window.appStore.calls) : window.appStore.calls)];

    // Search Filter
    if (this.searchQuery) {
      list = list.filter(c => 
        (c.schoolName && String(c.schoolName).toLowerCase().includes(this.searchQuery)) ||
        (c.udise && String(c.udise).toLowerCase().includes(this.searchQuery)) ||
        (c.issue && String(c.issue).toLowerCase().includes(this.searchQuery)) ||
        (c.contactNo && String(c.contactNo).toLowerCase().includes(this.searchQuery)) ||
        (c.visitedBy && String(c.visitedBy).toLowerCase().includes(this.searchQuery))
      );
    }

    // Select Filters
    // District Filter (Statewide vs Specific District)
    if (this.filterDistrict && this.filterDistrict !== 'ALL') {
      const dk = this._dKey(this.filterDistrict);
      list = list.filter(c => this._dKey(c.district) === dk);
    }

    if (this.filterOwner && this.filterOwner !== 'ALL') {
      const meId = window.authStore && window.authStore.currentUser && window.authStore.currentUser.id;
      const shared = new Set(((window.teamPlan && window.teamPlan.sharedDistricts()) || []).map(x => x.key));
      const inShared = (c) => shared.has(this._dKey(c.district));
      if (this.filterOwner === 'MINE') list = list.filter(c => c.ownerId === meId || (!c.ownerId && !inShared(c)));
      else if (this.filterOwner === 'NONE') list = list.filter(c => !c.ownerId && inShared(c));
      else list = list.filter(c => c.ownerId === this.filterOwner);
    }

    if (this.filterBlock !== 'ALL') {
      const bk = String(this.filterBlock).trim().toLowerCase();
      list = list.filter(c => String(c.block || '').trim().toLowerCase() === bk);
    }
    if (this.filterStatus !== 'ALL') {
      if (this.filterStatus === 'TODAY') {
        const todayStr = window.appStore._today();
        list = list.filter(c => c.ticketRaisedOn === todayStr || c.category === 'CCC PORTAL COMPLAINT');
      } else {
        list = list.filter(c => c.status === this.filterStatus);
      }
    }
    if (this.filterCategory !== 'ALL') {
      list = list.filter(c => c.category === this.filterCategory);
    }
    if (this.filterZone !== 'ALL') {
      list = list.filter(c => c.zone611001 === this.filterZone);
    }

    // Sorting
    list.sort((a, b) => {
      let valA = a[this.sortColumn];
      let valB = b[this.sortColumn];

      if (valA === null || valA === undefined) valA = '';
      if (valB === null || valB === undefined) valB = '';

      if (typeof valA === 'number' && typeof valB === 'number') {
        return this.sortDirection === 'asc' ? valA - valB : valB - valA;
      }

      const strA = String(valA).toLowerCase();
      const strB = String(valB).toLowerCase();
      if (strA < strB) return this.sortDirection === 'asc' ? -1 : 1;
      if (strA > strB) return this.sortDirection === 'asc' ? 1 : -1;
      return 0;
    });

    return list;
  }

  openEditDrawer(callId) {
    try {
      let call = window.appStore ? window.appStore.getCallById(callId) : null;
      if (!call && window.INITIAL_FIELD_CALLS) {
        call = window.INITIAL_FIELD_CALLS.find(c => String(c.id) === String(callId));
      }
      if (!call) {
        console.error('Call not found for ID:', callId);
        return;
      }

      this.activeEditId = call.id;
      window.activeEditId = call.id;
      window.currentEditCallId = call.id;
      if (window.oemRules) window.oemRules.panel(call);
      const form = document.getElementById('editCallForm');
      if (form) form.setAttribute('data-active-id', String(call.id));

      const setV = (id, val) => {
        const el = document.getElementById(id);
        if (el) el.value = val !== undefined && val !== null ? val : '';
      };
      const setT = (id, txt) => {
        const el = document.getElementById(id);
        if (el) el.textContent = txt !== undefined && txt !== null ? txt : '';
      };

      setT('editDrawerTitle', `Call #${call.id} - ${call.schoolName}`);
      const aiBox = document.getElementById('editAiBlock');
      if (aiBox) {
        const fill = () => { aiBox.innerHTML = this.contactPairHtml(call); };
        fill();
        // draw again when the numbers arrive, unless another ticket has been opened meanwhile
        Promise.all([window.aiDirectory ? window.aiDirectory.loadForCalls([call]) : false, window.hmDirectory ? window.hmDirectory.loadForCalls([call]) : false])
          .then((r) => { if (r.some(Boolean) && (!form || form.getAttribute('data-active-id') === String(call.id))) fill(); })
          .catch(() => {});
      }
      setV('editStatus', call.status || 'Not Started');
      const distNum = (call.distanceKm !== null && call.distanceKm !== undefined && call.distanceKm !== '' && !isNaN(parseFloat(call.distanceKm))) ? parseFloat(call.distanceKm) : null;
      setV('editDistanceKm', distNum !== null ? distNum : '');
      
      const userRate = (window.authStore && window.authStore.currentUser && window.authStore.currentUser.conveyanceRate) ? parseFloat(window.authStore.currentUser.conveyanceRate) : null;
      const rate = (userRate && !isNaN(userRate) && userRate > 0) ? userRate : ((window.appStore && window.appStore.settings && window.appStore.settings.ratePerKm) ? parseFloat(window.appStore.settings.ratePerKm) : 5);
      const conveyance = (distNum !== null && distNum >= 0) ? `₹${Math.round(distNum * rate)}` : '';
      setV('editConveyanceCost', conveyance);
      const headMode = !!(window.headReview && window.authStore && window.authStore.isReportingHead());
      // the head reviews what was recorded: nothing is filled in on their behalf
      if (window.ticketDistance && !headMode) window.ticketDistance.fill(call, distNum);   // prefill from the engineer's base and the school's GPS
      if (headMode) { const dh = document.getElementById('editDistanceHint'); if (dh) dh.innerHTML = ''; }

      const defaultDateClosed = (call.status === 'Completed' && !call.dateClosed) ? window.appStore._today() : (call.dateClosed || '');
      setV('editDateClosed', defaultDateClosed);
      setV('editVisitedBy', call.visitedBy || '');
      setV('editIssue', call.issue || '');
      setV('editActionTaken', call.actionTaken || '');
      setV('editMaterialsUsed', call.materialsUsed || '');
      setV('editRemark', call.remark || (headMode ? '' : 'All equipments working fine'));
      setV('editOwnCashSpent', (call.ownCashSpent !== undefined && call.ownCashSpent !== null) ? call.ownCashSpent : '');
      setV('editOwnCashReason', call.ownCashReason || '');
      setV('editAddlIssues', call.addlIssues || '');
      setV('editMissingMaterials', call.missingMaterials || '');
      setV('editEscalationFlag', call.escalationFlag || 'NONE');
      setV('editHmName', call.hmName || '');
      setV('editReasonIncomplete', call.reasonIncomplete || '');

      // Field engineer drop-down: the engineers of this ticket's district (the Reporting Head: every engineer), plus whoever is already on the ticket
      {
        const sel = document.getElementById('editVisitedBy');
        const me = window.authStore && window.authStore.currentUser;
        const isHead = window.authStore ? window.authStore.isReportingHead() : false;
        if (sel) {
          const key = (d) => (window.districtKey ? window.districtKey(d) : String(d || '').toLowerCase());
          const dk = key(call.district);
          const team = (window.teamPlan && window.teamPlan.team) || [];
          const seen = new Set(), names = [];
          const add = (n) => { n = String(n || '').trim(); if (n && !seen.has(n.toLowerCase())) { seen.add(n.toLowerCase()); names.push(n); } };
          team.filter(e => isHead || (e.districts || []).some(d => key(d) === dk)).forEach(e => add(e.name));
          if (isHead && window.authStore.getAllEngineers) window.authStore.getAllEngineers().forEach(e => add(e.name));
          if (me && !isHead) add(me.name);
          add(call.visitedBy);
          const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
          sel.innerHTML = '<option value="">Not set</option>' + names.map(n => '<option value="' + esc(n) + '">' + esc(n) + '</option>').join('');
          sel.value = call.visitedBy || ((me && !isHead) ? me.name : '');   // an engineer logging the visit is the visitor
        }
      }

      // Conveyance label with the real rate, equipment list from the catalogue, lab default from the ticket, optional extras open only when used
      {
        const lbl = document.querySelector('label[for="editConveyanceCost"]');
        if (lbl) lbl.textContent = 'Conveyance cost (₹' + rate + '/km, calculated)';
        const defs = (window.adminStore && window.adminStore.hardwareDefs) || {};
        const seenItem = new Set(), items = [];
        [].concat(defs.HITECH_LAB || [], defs.SMART_CLASSROOM || []).forEach(i => { if (!seenItem.has(i.name)) { seenItem.add(i.name); items.push(i.name); } });
        const itemSel = document.getElementById('drawerDefectItemSelect');
        if (itemSel) itemSel.innerHTML = items.map(n => '<option value="' + n.replace(/"/g, '&quot;') + '">' + n + '</option>').join('') + '<option value="Other hardware component">Other hardware component</option>';
        const labSel = document.getElementById('drawerDefectLabSelect');
        if (labSel) labSel.value = /smart/i.test(call.labType || '') ? 'Smart Classroom' : 'Hi-Tech Lab';
        const ex = document.getElementById('editExtras');
        if (ex) ex.open = !!((Number(call.ownCashSpent) > 0) || call.ownCashReason || call.materialsUsed || call.missingMaterials);
      }

      // HM Signed Sheet Preview loading
      this.activeHmSignedSheet = call.hmSignedSheet || '';
      const hmPreviewContainer = document.getElementById('hmSignedSheetPreviewContainer');
      const hmThumbnail = document.getElementById('hmSignedSheetThumbnail');
      if (this.activeHmSignedSheet && hmPreviewContainer && hmThumbnail) {
        hmThumbnail.src = this.activeHmSignedSheet;
        hmPreviewContainer.style.display = 'flex';
      } else if (hmPreviewContainer) {
        hmPreviewContainer.style.display = 'none';
      }

      // Multi-Photo Site Completion / Status Photo Preview loading
      if (Array.isArray(call.sitePhotos) && call.sitePhotos.length > 0) {
        this.activeSitePhotos = [...call.sitePhotos];
      } else if (call.sitePhoto) {
        this.activeSitePhotos = [call.sitePhoto];
      } else {
        this.activeSitePhotos = [];
      }
      this.renderSitePhotosGrid();
      this.showFormError('');
      if (window.headReview) window.headReview.open(call, headMode);

      const overlay = document.getElementById('editDrawerOverlay');
      if (overlay) {
        overlay.classList.add('active');
      } else {
        console.error('editDrawerOverlay element not found in HTML.');
      }
    } catch(err) {
      console.error('Error in openEditDrawer:', err);
    }
  }

  renderSitePhotosGrid() {
    const gridContainer = document.getElementById('sitePhotosGridContainer');
    const photosList = document.getElementById('sitePhotosList');
    const headerAddBtn = document.getElementById('addMoreSitePhotosHeaderBtn');

    if (!gridContainer || !photosList) return;

    if (!this.activeSitePhotos || this.activeSitePhotos.length === 0) {
      gridContainer.style.display = 'none';
      if (headerAddBtn) headerAddBtn.style.display = 'none';
      return;
    }

    gridContainer.style.display = 'flex';
    if (headerAddBtn) headerAddBtn.style.display = 'inline-flex';

    photosList.innerHTML = this.activeSitePhotos.map((photoData, idx) => `
      <div style="display: flex; align-items: center; gap: 0.75rem; background: var(--bg-main); padding: 0.45rem 0.6rem; border-radius: var(--radius-sm); border: 1px solid var(--border-color);">
        <img src="${photoData}" alt="Photo ${idx + 1}" style="width: 48px; height: 48px; object-fit: cover; border-radius: 6px; border: 1px solid var(--border-color); flex-shrink: 0;">
        <div style="flex: 1; overflow: hidden;">
          <div style="font-size: 0.78rem; font-weight: 700; color: #0284c7;"><i class="fas fa-camera"></i> Photo #${idx + 1}</div>
          <div style="font-size: 0.68rem; color: var(--text-muted); text-overflow: ellipsis; overflow: hidden; white-space: nowrap;">Site completion image</div>
        </div>
        <div style="display: flex; gap: 0.3rem;">
          <button type="button" onclick="window.tracker.viewActiveSitePhoto(${idx})" class="btn btn-sm btn-outline" style="font-size: 0.7rem; padding: 0.2rem 0.45rem;" title="View Photo">
            <i class="fas fa-eye"></i> View
          </button>
          <button type="button" onclick="window.tracker.removeActiveSitePhoto(${idx})" class="btn btn-sm btn-outline" style="font-size: 0.7rem; padding: 0.2rem 0.45rem; color: var(--danger); border-color: var(--danger);" title="Remove Photo">
            <i class="fas fa-trash"></i>
          </button>
        </div>
      </div>
    `).join('');
  }

  removeActiveSitePhoto(index) {
    if (this.activeSitePhotos && this.activeSitePhotos[index] !== undefined) {
      this.activeSitePhotos.splice(index, 1);
      this.renderSitePhotosGrid();
    }
  }

  viewActiveSitePhoto(index) {
    this.currentViewerPhotos = [...this.activeSitePhotos];
    this.currentViewerPhotoIndex = index;
    this.showSitePhotoModal();
  }

  setupCustomDownwardDropdown(selectId) {
    const originalSelect = document.getElementById(selectId);
    if (!originalSelect) return;

    // Hide original select visually but keep it active in DOM
    originalSelect.style.display = 'none';

    // Remove old custom container if re-initializing
    const oldContainer = document.getElementById(`${selectId}_customContainer`);
    if (oldContainer) oldContainer.remove();

    const container = document.createElement('div');
    container.id = `${selectId}_customContainer`;
    container.className = 'custom-dropdown-container';

    const trigger = document.createElement('div');
    trigger.className = 'custom-dropdown-trigger';
    
    const getTriggerText = () => {
      if (!originalSelect || !originalSelect.options || originalSelect.options.length === 0) return '';
      const idx = originalSelect.selectedIndex >= 0 ? originalSelect.selectedIndex : 0;
      const selectedOpt = originalSelect.options[idx];
      return selectedOpt ? selectedOpt.textContent : (originalSelect.value || '');
    };

    trigger.innerHTML = `<span class="trigger-label">${getTriggerText()}</span> <i class="fas fa-chevron-down chevron"></i>`;

    const menu = document.createElement('div');
    menu.className = 'custom-dropdown-menu';

    // Show quick search for district select (38 items)
    const isDistrict = selectId === 'districtFilter';
    let searchInput = null;

    if (isDistrict) {
      const searchWrapper = document.createElement('div');
      searchWrapper.className = 'custom-dropdown-search-wrapper';
      searchWrapper.style.cssText = 'position: relative; padding: 0.35rem 0.5rem; background: var(--bg-main); border-radius: 10px; margin-bottom: 0.5rem; border: 1.5px solid var(--border-color); display: flex; align-items: center; box-shadow: inset 0 1px 3px rgba(0,0,0,0.03);';
      searchWrapper.innerHTML = `
        <i class="fas fa-search" style="position: absolute; left: 0.85rem; top: 50%; transform: translateY(-50%); font-size: 0.85rem; color: var(--primary);"></i>
        <input type="text" class="custom-dropdown-search" placeholder="Type district to auto-filter (e.g. Nagapattinam, N)..." onclick="event.stopPropagation()" style="width: 100%; padding: 0.45rem 0.6rem 0.45rem 2.0rem; font-size: 0.84rem; font-weight: 600; border: none; background: transparent; color: var(--text-primary); outline: none; box-sizing: border-box;">
      `;
      menu.appendChild(searchWrapper);
      searchInput = searchWrapper.querySelector('.custom-dropdown-search');
      if (searchInput) {
        searchInput.addEventListener('input', (e) => {
          renderItems(e.target.value);
        });
      }
    }

    const listContainer = document.createElement('div');
    listContainer.className = 'custom-dropdown-items-list';
    menu.appendChild(listContainer);

    const renderItems = (filterText = '') => {
      listContainer.innerHTML = '';
      const options = Array.from(originalSelect.options);
      const query = filterText.toLowerCase().trim();

      options.forEach(opt => {
        if (query && !opt.textContent.toLowerCase().includes(query)) return;

        const item = document.createElement('div');
        item.className = `custom-dropdown-item ${opt.selected ? 'selected' : ''}`;
        item.innerHTML = `
          <span>${opt.textContent}</span>
          ${opt.selected ? '<i class="fas fa-check" style="font-size:0.75rem; color:var(--primary);"></i>' : ''}
        `;

        item.addEventListener('click', (e) => {
          e.stopPropagation();
          originalSelect.value = opt.value;
          trigger.querySelector('.trigger-label').textContent = opt.textContent;
          container.classList.remove('open');
          
          // Trigger standard change event on original select
          const event = new Event('change', { bubbles: true });
          originalSelect.dispatchEvent(event);
          renderItems();
        });

        listContainer.appendChild(item);
      });
    };

    renderItems();

    if (searchInput) {
      searchInput.addEventListener('input', (e) => {
        renderItems(e.target.value);
      });
    }

    trigger.addEventListener('click', (e) => {
      e.stopPropagation();
      document.querySelectorAll('.custom-dropdown-container.open').forEach(c => {
        if (c !== container) c.classList.remove('open');
      });
      container.classList.toggle('open');
      if (container.classList.contains('open')) renderItems(searchInput ? searchInput.value : '');
      if (container.classList.contains('open')) requestAnimationFrame(() => {   // keep the menu inside the screen (a menu on the right half used to run off the edge)
        menu.style.marginLeft = '';
        const r = menu.getBoundingClientRect(), over = r.right - (window.innerWidth - 8);
        if (over > 0) menu.style.marginLeft = (-over) + 'px';
      });   // the options may have been rebuilt since the list was drawn
      if (container.classList.contains('open') && searchInput) {
        setTimeout(() => searchInput.focus(), 100);
      }
    });

    document.addEventListener('click', (e) => {
      if (!container.contains(e.target)) {
        container.classList.remove('open');
      }
    });

    container.appendChild(trigger);
    container.appendChild(menu);
    originalSelect.parentNode.insertBefore(container, originalSelect.nextSibling);

    // Sync label if select is updated programmatically
    originalSelect.addEventListener('change', () => {
      trigger.querySelector('.trigger-label').textContent = getTriggerText();
      renderItems();
    });
  }

  viewHmSheet(callId) {
    const call = window.appStore.getCallById(callId);
    if (call && call.hmSignedSheet) {
      const viewOverlay = document.getElementById('viewHmSheetOverlay');
      const fullImg = document.getElementById('viewHmSheetFullImage');
      const titleEl = document.getElementById('viewHmSheetTitle');
      if (titleEl) titleEl.innerHTML = `<i class="fas fa-file-signature" style="color: var(--success);"></i> ${call.schoolName} - HM Signed Sheet`;
      if (fullImg) fullImg.src = call.hmSignedSheet;
      if (viewOverlay) viewOverlay.classList.add('active');
    }
  }

  viewSitePhoto(callId, photoIndex = 0) {
    const call = window.appStore.getCallById(callId);
    if (!call) return;

    let photos = [];
    if (Array.isArray(call.sitePhotos) && call.sitePhotos.length > 0) {
      photos = [...call.sitePhotos];
    } else if (call.sitePhoto) {
      photos = [call.sitePhoto];
    }

    if (photos.length === 0) return;

    this.currentViewerPhotos = photos;
    this.currentViewerPhotoIndex = photoIndex >= 0 && photoIndex < photos.length ? photoIndex : 0;
    this.showSitePhotoModal();
  }

  showSitePhotoModal() {
    const viewOverlay = document.getElementById('viewSitePhotoOverlay');
    const fullImg = document.getElementById('viewSitePhotoFullImage');
    const badgeEl = document.getElementById('sitePhotoIndexBadge');
    const prevBtn = document.getElementById('prevSitePhotoBtn');
    const nextBtn = document.getElementById('nextSitePhotoBtn');
    const thumbnailsStrip = document.getElementById('sitePhotoThumbnailsStrip');

    if (!viewOverlay || !fullImg) return;

    const total = this.currentViewerPhotos.length;
    const current = this.currentViewerPhotoIndex;

    fullImg.src = this.currentViewerPhotos[current] || '';
    if (badgeEl) badgeEl.textContent = `${current + 1} / ${total}`;

    if (prevBtn) prevBtn.style.display = total > 1 ? 'flex' : 'none';
    if (nextBtn) nextBtn.style.display = total > 1 ? 'flex' : 'none';

    if (thumbnailsStrip) {
      if (total > 1) {
        thumbnailsStrip.innerHTML = this.currentViewerPhotos.map((p, i) => `
          <img src="${p}" onclick="window.tracker.currentViewerPhotoIndex=${i}; window.tracker.showSitePhotoModal();" style="width: 36px; height: 36px; object-fit: cover; border-radius: 4px; cursor: pointer; border: ${i === current ? '2px solid #0284c7' : '1px solid var(--border-color)'}; opacity: ${i === current ? '1' : '0.6'};">
        `).join('');
      } else {
        thumbnailsStrip.innerHTML = '';
      }
    }

    viewOverlay.classList.add('active');
  }

  navigateSitePhoto(direction) {
    if (!this.currentViewerPhotos || this.currentViewerPhotos.length <= 1) return;
    const total = this.currentViewerPhotos.length;
    this.currentViewerPhotoIndex = (this.currentViewerPhotoIndex + direction + total) % total;
    this.showSitePhotoModal();
  }

  getStatusBadgeHTML(status) {
    switch (status) {
      case 'Completed':
        return `<span class="badge badge-status-completed"><i class="fas fa-check-circle"></i> Completed</span>`;
      case 'In Progress':
        return `<span class="badge badge-status-progress"><i class="fas fa-spinner fa-spin"></i> In Progress</span>`;
      case 'Incomplete':
        return `<span class="badge badge-status-incomplete"><i class="fas fa-exclamation-triangle"></i> Incomplete</span>`;
      case 'Cancelled':
        return `<span class="badge" style="background: rgba(239,68,68,0.15); color: #ef4444; border: 1px solid #ef4444;"><i class="fas fa-ban"></i> Cancelled</span>`;
      default:
        return `<span class="badge badge-status-pending"><i class="fas fa-clock"></i> Not Started</span>`;
    }
  }

  scrollToTable() {
    const tableCard = document.querySelector('.table-card');
    if (tableCard) {
      tableCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  /** watch the "Show more" row: when it comes into view, the next 60 tickets are added (only the new rows are built) */
  /** Headmaster and AI of a ticket's school in two equal columns (Log Call / Review pop-up). */
  contactPairHtml(call) {
    const hmDir = window.hmDirectory, aiDir = window.aiDirectory;
    const hm = hmDir && call.udise ? hmDir.hmFor(call.udise) : null;
    const hit = aiDir && call.udise ? aiDir.mainAiFor(call.udise) : null;
    if (!hm && !hit) return '';
    const safe = (t) => String(t == null ? '' : t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const column = (kind, title, name, phone, note, tel, wa) => '<div class="lg-pair-col is-' + kind + '"><span>' + title + '</span>' +
      '<strong>' + safe(name) + '</strong>' + (note ? '<small>' + safe(note) + '</small>' : '') +
      '<div class="lg-pair-foot">' + (phone ? '<div class="lg-pair-phone">' + safe(phone) + '</div><div class="lg-pair-btns"><a class="btn btn-primary btn-sm" href="' + safe(tel) + '"><i class="fas fa-phone"></i> Call</a>' +
        '<a class="btn btn-outline btn-sm" target="_blank" rel="noopener" href="' + safe(wa) + '" title="WhatsApp that you are coming"><i class="fab fa-whatsapp"></i></a></div>'
        : '<em>No number on file</em>') + '</div></div>';
    const ai = hit && hit.ai;
    return '<div class="lg-pair">' +
      column('hm', 'Headmaster (HM)', hm ? hm.name || 'Headmaster' : 'Not on file', hm && hm.phone, '', hm ? hmDir.telUrl(hm.phone) : '', hm ? hmDir.whatsappUrl(hm.phone, hmDir.visitMessage(call)) : '') +
      column('ai', 'Instructor (AI)', ai ? ai.name : 'No AI listed', ai && ai.phone, hit && hit.role === 'spoke' ? 'Visits from ' + (ai.hubName || 'hub school') : '',
        ai && ai.phone ? aiDir.telUrl(ai.phone) : '', ai && ai.phone ? aiDir.whatsappUrl(ai.phone, aiDir.visitMessage(ai.name, call)) : '') +
      '</div>';
  }

  watchMore() {
    if (this._moreObs) { this._moreObs.disconnect(); this._moreObs = null; }
    const moreRow = this.tableBody.querySelector('.lg-more-row');
    if (moreRow && 'IntersectionObserver' in window) {
      let root = this.tableBody.closest('.table-responsive');
      if (root && getComputedStyle(root).overflowY === 'visible') root = null;   // phones: the list is part of the page, so watch the screen itself
      this._moreObs = new IntersectionObserver((entries) => { if (entries.some(en => en.isIntersecting)) this.showMore(); }, { root: root || null, rootMargin: '0px 0px 500px 0px' });
      this._moreObs.observe(moreRow);
    }
  }

  /** Show or fold the other calls of one school, without drawing the list again. */
  toggleSchool(key, button) {
    const open = button.getAttribute('aria-expanded') !== 'true';
    if (open) this._openSchools.add(key); else this._openSchools.delete(key);
    const toggleRow = button.closest('tr');
    for (let row = toggleRow.nextElementSibling; row && row.classList.contains('lg-follow'); row = row.nextElementSibling) row.classList.toggle('lg-collapsed', !open);
    toggleRow.classList.toggle('lg-has-next', open);
    button.setAttribute('aria-expanded', String(open));
    button.querySelector('i').className = 'fas ' + (open ? 'fa-chevron-up' : 'fa-chevron-down');
    button.querySelector('strong').textContent = open ? 'Hide' : 'Show';
  }

  showMore() {
    const all = this._filtered, build = this._buildRow;
    if (!all || !build || !this.tableBody || this._shown >= all.length) return;
    const next = all.slice(this._shown, this._shown + 30);
    const old = this.tableBody.querySelector('.lg-more-row');
    if (old) old.remove();
    this.tableBody.insertAdjacentHTML('beforeend', next.map(build).join(''));
    this._shown += next.length;
    this._limit = this._shown;
    const left = all.length - this._shown;
    if (left > 0) this.tableBody.insertAdjacentHTML('beforeend', '<tr class="lg-more-row"><td colspan="12" style="text-align:center; padding: 1rem;"><button type="button" class="btn btn-outline btn-sm" onclick="window.tracker.showMore()">Show more (' + left + ' left)</button></td></tr>');
    this.watchMore();
  }

  render() {
    if (!this.tableBody) return;
    this.syncFilterOptions();
    this.syncOwnerFilter();

    // Sync User Role Header UI
    const isHead = window.authStore ? window.authStore.isReportingHead() : false;
    const user = window.authStore ? window.authStore.currentUser : null;
    const banner = document.getElementById('reportingHeadAdminBanner');
    if (banner) banner.style.display = isHead ? 'block' : 'none';

    const userRoleEl = document.getElementById('userRoleDisplay');
    const userNameEl = document.getElementById('userNameDisplay');
    if (userNameEl && user) userNameEl.textContent = user.name;
    if (userRoleEl && user) {
      userRoleEl.textContent = isHead ? '👑 Reporting Head (Statewide Admin)' : `Field Engineer (${user.district || 'Nagapattinam'})`;
    }

    // one school's tickets stand together, in the place of the first of them
    const schools = new Map();
    for (const c of this.getFilteredAndSortedCalls()) {
      const key = /^33\d{9}$/.test(String(c.udise)) && c.udise !== '33190000000' ? String(c.udise) : 'id' + c.id;
      (schools.get(key) || schools.set(key, []).get(key)).push(c);
    }
    const filteredCalls = [], inSchool = new Map();
    for (const [key, list] of schools) {
      list.forEach((c, i) => { inSchool.set(c, { list, i, key }); filteredCalls.push(c); });
    }
    const safe = (t) => String(t).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    const parse = (c) => (window.parseTicketText ? window.parseTicketText(c.issue, c.schoolName) : { fault: c.issue || '', phones: [] });

    // Update Counter Element
    const totalCountEl = document.getElementById('totalCountBadge');
    if (totalCountEl) {
      totalCountEl.textContent = `${filteredCalls.length} / ${window.appStore.calls.length} calls showing`;
    }

    // Update Engineer Daily Operations Target Banner
    const completedCount = window.appStore.calls.filter(c => c.status === 'Completed').length;
    const targetCountEl = document.getElementById('targetCountDisplay');
    const targetProgressEl = document.getElementById('targetProgressBar');
    const targetStatusEl = document.getElementById('targetStatusText');
    const homeBaseEl = document.getElementById('engineerHomeBaseDisplay');

    if (homeBaseEl && user) {
      homeBaseEl.textContent = user.homeBaseLocation || `${user.district || 'Nagapattinam'} Base (609703)`;
    }

    if (targetCountEl) {
      targetCountEl.textContent = `${completedCount} / 3 Calls`;
    }
    if (targetProgressEl) {
      const pct = Math.min(100, Math.round((completedCount / 3) * 100));
      targetProgressEl.style.width = `${pct}%`;
    }
    if (targetStatusEl) {
      if (completedCount >= 3) {
        targetStatusEl.innerHTML = `<strong style="color: var(--success);">🎉 Daily target achieved (${completedCount}/3 completed)!</strong>`;
      } else {
        const rem = 3 - completedCount;
        targetStatusEl.textContent = `⚠️ ${rem} call(s) remaining to reach daily target of 3`;
      }
    }

    if (filteredCalls.length === 0) {
      this.tableBody.innerHTML = `
        <tr>
          <td colspan="12" style="text-align: center; padding: 3rem; color: var(--text-muted);">
            <i class="fas fa-search" style="font-size: 2rem; margin-bottom: 0.5rem; display: block;"></i>
            No matching field calls found. Try clearing your filters.
          </td>
        </tr>
      `;
      return;
    }

    const todayStr = window.appStore._today();

    // only the first 60 tickets are drawn; more are added as you scroll to the end (keeps scrolling smooth with hundreds of tickets)
    const limitKey = [this.searchQuery, this.filterDistrict, this.filterBlock, this.filterStatus, this.filterCategory, this.filterZone, this.filterOwner, this.sortColumn, this.sortDirection, window.labFilter].join('|');
    if (limitKey !== this._limitKey) {
      this._limitKey = limitKey; this._limit = 40;
      const scroller = this.tableBody.closest('.table-responsive');   // a new filter or sort starts from the top
      if (scroller) scroller.scrollTop = 0;
    }
    const shownCalls = filteredCalls.slice(0, this._limit || 40);
    const hiddenCount = filteredCalls.length - shownCalls.length;

    // a school's later calls stay folded until asked for; a search opens them so a match is never hidden
    this._openSchools = this._openSchools || new Set();
    const isOpen = (key) => !!this.searchQuery || this._openSchools.has(key);

    const buildRow = (c) => {
      const distStr = (c.distanceKm !== null && c.distanceKm !== undefined && c.distanceKm !== '' && String(c.distanceKm) !== 'undefined') ? `${c.distanceKm} km` + (window.ticketDistance ? window.ticketDistance.badge(c) : '') : '-';
      const costStr = c.conveyanceCost !== null && c.conveyanceCost !== '' && String(c.conveyanceCost) !== 'undefined' ? `₹${c.conveyanceCost}` : '-';

      const isTodayCall = c.ticketRaisedOn === todayStr && (parseInt(c.ageDays) === 0);
      const todayBadgeHTML = isTodayCall 
        ? `<span class="badge" style="background: linear-gradient(135deg, #ef4444, #dc2626); color: #ffffff; font-weight: 800; font-size: 0.65rem; padding: 0.15rem 0.45rem; border-radius: 4px; box-shadow: 0 2px 4px rgba(239, 68, 68, 0.3);" title="Complaint registered today!"><i class="fas fa-fire"></i> NEW TODAY</span>`
        : '';

      const hmBadgeHTML = c.hmSignedSheet 
        ? `<div style="margin-top:0.25rem;"><span class="badge" style="background:#10b981; color:#fff; cursor:pointer;" onclick="window.tracker.viewHmSheet(${c.id})" title="Click to view HM Signed Report Sheet"><i class="fas fa-file-signature"></i> HM Signed</span></div>` 
        : (c.status === 'Completed' ? `<div style="margin-top:0.25rem;"><span class="badge" style="background:var(--bg-main); border:1px solid var(--border-color); color:var(--danger);" title="Missing HM Signed Report Sheet"><i class="fas fa-exclamation-triangle"></i> Missing HM Sign</span></div>` : '');

      const pCount = (Array.isArray(c.sitePhotos) && c.sitePhotos.length > 0) ? c.sitePhotos.length : (c.sitePhoto ? 1 : 0);
      const sitePhotoBadgeHTML = pCount > 0 
        ? `<div style="margin-top:0.25rem;"><span class="badge" style="background:#0284c7; color:#fff; cursor:pointer;" onclick="window.tracker.viewSitePhoto(${c.id})" title="Click to view ${pCount} On-Site Photo(s)"><i class="fas fa-camera"></i> ${pCount > 1 ? `${pCount} Photos` : 'Site Photo'}</span></div>` 
        : '';

      let escalationBadgeHTML = '';
      if (c.escalationFlag === 'INSTALLATION_PENDING') {
        escalationBadgeHTML = `<div style="margin-top:0.25rem;"><span class="badge" style="background:#f59e0b; color:#ffffff;" title="Installation Team action required (UPS/Wiring)"><i class="fas fa-boxes"></i> Installation Pending</span></div>`;
      } else if (c.escalationFlag === 'MATERIAL_REQUIRED' || (c.missingMaterials && c.missingMaterials.trim())) {
        escalationBadgeHTML = `<div style="margin-top:0.25rem;"><span class="badge" style="background:#d97706; color:#ffffff;" title="Materials / Spares needed from vendor"><i class="fas fa-shopping-cart"></i> Material Needed</span></div>`;
      } else if (c.escalationFlag === 'VENDOR_REPLACEMENT') {
        escalationBadgeHTML = `<div style="margin-top:0.25rem;"><span class="badge" style="background:#ef4444; color:#ffffff;" title="Vendor replacement required"><i class="fas fa-exclamation-triangle"></i> Vendor Replace</span></div>`;
      } else if (c.addlIssues && c.addlIssues.trim()) {
        escalationBadgeHTML = `<div style="margin-top:0.25rem;"><span class="badge" style="background:#8b5cf6; color:#ffffff;" title="Additional on-site issues reported"><i class="fas fa-search-plus"></i> Addl Issue Found</span></div>`;
      }

      const rowStyle = isTodayCall ? 'style="background: rgba(239, 68, 68, 0.04); border-left: 3px solid #ef4444;"' : '';
      const ageN = parseInt(c.ageDays, 10) || 0;
      const ageBand = /complet/i.test(c.status || '') ? 'done' : ageN >= 30 ? 'month' : ageN >= 7 ? 'week' : 'fresh';

      const group = inSchool.get(c);
      const follow = group.i > 0;
      const text = parse(c);
      let phoneHTML = '';
      if (!follow) {
        // every number typed into any of this school's tickets, once
        const numbers = new Map();
        group.list.forEach((x) => {
          parse(x).phones.forEach((p) => { if (!numbers.has(p.number)) numbers.set(p.number, p.who); });
          const own = String(x.contactNo || '').replace(/\D/g, '').slice(-10);
          if (own.length === 10 && !numbers.has(own)) numbers.set(own, 'School');
        });
        if (numbers.size) {
          phoneHTML = '<div class="lg-phones">' + [...numbers].slice(0, 4).map(([number, who]) =>
            '<a href="tel:' + number + '" onclick="event.stopPropagation()" title="Call ' + number + '"><i class="fas fa-phone" aria-hidden="true"></i> ' + who + ' \u2026' + number.slice(-4) + '</a>').join('') + '</div>';
        }
      }
      const classes = [
        c.ownerId && !isHead && c.ownerId !== (user && user.id) && ageBand !== 'done' ? 'lg-teammate' : '',
        follow ? 'lg-follow' : '',
        group.i < group.list.length - 1 ? 'lg-has-next' : '',
        group.list.length > 1 ? 'lg-multi' : '',
        follow && !isOpen(group.key) ? 'lg-collapsed' : '',
      ].filter(Boolean).join(' ');

      // under the first call of a school: how many more there are, and a button to show them
      let moreRow = '';
      if (!follow && group.list.length > 1) {
        const rest = group.list.slice(1);
        const open = isOpen(group.key);
        const unresolved = rest.filter((x) => !/^complet/i.test(x.status || '')).length;
        const noun = rest.length === 1 ? 'call' : 'calls';
        const label = unresolved === rest.length ? rest.length + ' more unresolved ' + noun + ' at this school'
          : unresolved === 0 ? rest.length + ' more completed ' + noun + ' at this school'
          : rest.length + ' more ' + noun + ' at this school (' + unresolved + ' unresolved)';
        moreRow = `
        <tr class="lg-school-toggle lg-multi${open ? ' lg-has-next' : ''}" data-age="${ageBand}">
          <td colspan="12" class="lg-toggle-cell">
            <button type="button" aria-expanded="${open}" onclick="window.tracker.toggleSchool('${group.key}', this)">
              <i class="fas ${open ? 'fa-chevron-up' : 'fa-chevron-down'}" aria-hidden="true"></i>
              <span>${label}</span>
              <strong>${open ? 'Hide' : 'Show'}</strong>
            </button>
          </td>
        </tr>`;
      }

      return `
        <tr data-id="${c.id}" data-age="${ageBand}"${classes ? ' class="' + classes + '"' : ''} ${rowStyle}>
          <td class="font-mono td-id" style="font-weight: 700;">#${c.id}</td>
          <td class="td-school">
            <div class="lg-school-name">
              <span style="cursor: pointer;" onclick="window.openLogCallDrawer(${c.id})">${c.schoolName}</span>
              ${!follow && group.list.length > 1 ? '<span class="badge lg-count-tag">' + group.list.length + ' calls</span>' : ''}
            </div>
            ${follow ? '<div class="lg-same">Call ' + (group.i + 1) + ' of ' + group.list.length + '</div>' : ''}
            <div class="lg-school-meta">
              <span class="lg-udise">UDISE: <a href="${window.getSchoolMapUrl(c.udise, c.schoolName)}" target="_blank" rel="noopener noreferrer" style="color: var(--primary); font-weight: 700; text-decoration: underline;" title="Open exact school GPS pin on Google Maps">${c.udise} <i class="fas fa-external-link-alt" style="font-size: 0.65rem; margin-left: 2px;"></i></a></span>
              ${todayBadgeHTML}
              ${c.labType === 'Smart Class' ? '<span class="badge lg-lab-tag is-smart' + (follow && group.list[0].labType === c.labType ? ' is-repeat' : '') + '">Smart Class</span>' : c.labType === 'Hi-Tech Lab' ? '<span class="badge lg-lab-tag is-hitech' + (follow && group.list[0].labType === c.labType ? ' is-repeat' : '') + '">Hi-Tech Lab</span>' : ''}
              ${window.oemRules ? window.oemRules.tag(c) : ''}
              ${c.headNote ? '<span class="badge lg-note-tag"><i class="fas fa-comment-dots"></i> Note from Head</span>' : ''}
              ${c.ownerName ? '<span class="badge lg-owner-tag' + (c.ownerId === ((window.authStore && window.authStore.currentUser) || {}).id ? ' is-mine' : '') + '" title="Owner of this ticket (set in Team plan)"><i class="fas fa-user-check"></i> ' + String(c.ownerName).replace(/[<>&"]/g, '') + '</span>' : ''}
            </div>
            ${!follow && window.aiDirectory ? window.aiDirectory.chip(c) : ''}
            ${phoneHTML}
            <div style="display: flex; gap: 0.35rem; flex-wrap: wrap; margin-top: 0.2rem;">
              ${hmBadgeHTML}
              ${sitePhotoBadgeHTML}
              ${escalationBadgeHTML}
            </div>
          </td>
          <td class="td-place">
            <span class="badge" style="background: rgba(79, 70, 229, 0.1); color: #4f46e5; border: 1px solid rgba(79, 70, 229, 0.2); font-weight: 800;">${c.district || 'Nagapattinam'}</span>
            <div style="margin-top: 0.2rem;"><span class="badge" style="background: var(--bg-main); border: 1px solid var(--border-color);">${c.block}</span></div>
          </td>
          <td class="td-issue" style="font-size: 0.82rem;" title="${safe(c.issue || '')}">${c.ticketId ? '<span class="lg-ticket-no">#' + safe(c.ticketId) + '</span> ' : ''}${safe(text.fault || c.issue || '-')}</td>
          <td class="td-cat"><span style="font-size: 0.75rem; color: var(--text-muted);">${c.category}</span></td>
          <td class="font-mono td-contact">${c.contactNo || '-'}</td>
          <td class="font-mono td-age" style="font-weight: 600;">${c.ageDays} d</td>
          <td class="td-status">${this.getStatusBadgeHTML(c.status)}</td>
          <td class="font-mono td-dist${distStr === '-' ? ' is-empty' : ''}" style="font-weight: 600;">${distStr}</td>
          <td class="font-mono td-cost${costStr === '-' ? ' is-empty' : ''}" style="font-weight: 700; color: var(--primary);">${costStr}</td>
          <td class="td-action">
            <button type="button" class="btn btn-outline btn-sm edit-btn" data-id="${c.id}" onclick="window.openLogCallDrawer(${c.id})" style="touch-action: manipulation; cursor: pointer; white-space: nowrap;" title="${isHead ? 'Review this call' : 'Edit Call Log'}">
              <i class="fas ${isHead ? 'fa-clipboard-check' : 'fa-edit'}"></i> ${isHead ? 'Review' : 'Log Call'}
            </button>
          </td>
        </tr>${moreRow}
      `;
    };
    const rowsHTML = shownCalls.map(buildRow).join('');
    this._buildRow = buildRow; this._filtered = filteredCalls; this._shown = shownCalls.length;

    this.tableBody.innerHTML = rowsHTML + (hiddenCount > 0
      ? '<tr class="lg-more-row"><td colspan="12" style="text-align:center; padding: 1rem;"><button type="button" class="btn btn-outline btn-sm" onclick="window.tracker.showMore()">Show more (' + hiddenCount + ' left)</button></td></tr>'
      : '');
    this.watchMore();

    // AI contacts load after login; draw the rows again once when they arrive
    if (window.aiDirectory && !this._aiLoading) {
      this._aiLoading = true;
      Promise.all([window.aiDirectory.loadForCalls(filteredCalls), window.hmDirectory ? window.hmDirectory.loadForCalls(filteredCalls) : false])
        .then((r) => { this._aiLoading = false; if (r.some(Boolean)) this.render(); }).catch(() => { this._aiLoading = false; });
    }

    // Attach Event Listeners to Edit Buttons
    const editBtns = this.tableBody.querySelectorAll('.edit-btn');
    editBtns.forEach(btn => {
      btn.addEventListener('click', (e) => {
        const id = btn.getAttribute('data-id');
        this.openEditDrawer(id);
      });
    });
  }
}

// Global Tracker Instance
window.tracker = new FieldCallTracker();
