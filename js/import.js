/**
 * KS Smart Solutions - Weekly Call Assignment Import Module
 * Supports Excel (.xlsx, .xls, .csv) & OCR Image Recognition (Screenshots / Scans)
 */

// the phone's own date (the UTC date is still yesterday until 05:30 in India)
const localToday = () => { const d = new Date(); return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-'); };

class WeeklyCallImporter {
  constructor() {
    this.parsedCalls = [];
    this._initialized = false;
    this._isImporting = false;
    this.init();
  }

  init() {
    if (this._initialized) return;
    this._initialized = true;

    const importCallsBtn = document.getElementById('importCallsBtn');
    const importModalOverlay = document.getElementById('importModalOverlay');
    const closeImportModal = document.getElementById('closeImportModal');
    const closeImportBtn = document.getElementById('closeImportBtn');
    const confirmImportBtn = document.getElementById('confirmImportBtn');

    if (importCallsBtn && importModalOverlay) {
      importCallsBtn.addEventListener('click', () => {
        importModalOverlay.classList.add('active');
      });
    }

    const closeFn = () => {
      if (importModalOverlay) importModalOverlay.classList.remove('active');
      this.resetPreview();
    };

    if (closeImportModal) closeImportModal.addEventListener('click', closeFn);
    if (closeImportBtn) closeImportBtn.addEventListener('click', closeFn);

    // Tab switching: Excel vs OCR
    const tabExcelBtn = document.getElementById('tabExcelBtn');
    const tabOcrBtn = document.getElementById('tabOcrBtn');
    const excelSection = document.getElementById('excelImportSection');
    const ocrSection = document.getElementById('ocrImportSection');

    if (tabExcelBtn && tabOcrBtn && excelSection && ocrSection) {
      tabExcelBtn.addEventListener('click', () => {
        tabExcelBtn.className = 'btn btn-sm btn-primary';
        tabOcrBtn.className = 'btn btn-sm btn-outline';
        excelSection.style.display = 'block';
        ocrSection.style.display = 'none';
      });

      tabOcrBtn.addEventListener('click', () => {
        tabOcrBtn.className = 'btn btn-sm btn-primary';
        tabExcelBtn.className = 'btn btn-sm btn-outline';
        ocrSection.style.display = 'block';
        excelSection.style.display = 'none';
      });
    }

    // Excel File Input Listener
    const excelFileInput = document.getElementById('excelFileInput');
    if (excelFileInput) {
      excelFileInput.addEventListener('change', (e) => this.handleExcelFile(e));
    }

    // OCR Image File Input Listener
    const ocrFileInput = document.getElementById('ocrFileInput');
    if (ocrFileInput) {
      ocrFileInput.addEventListener('change', (e) => this.handleOcrImage(e));
    }

    // Confirm Import Button
    if (confirmImportBtn) {
      confirmImportBtn.addEventListener('click', () => this.confirmImport());
    }
  }

  resetPreview() {
    this.parsedCalls = [];
    this._sheets = [];
    const map = document.getElementById('importColumnMap');
    if (map) { map.replaceChildren(); map.style.display = 'none'; }
    const previewContainer = document.getElementById('importPreviewContainer');
    const confirmBtn = document.getElementById('confirmImportBtn');
    const statusText = document.getElementById('importStatusText');
    const excelInput = document.getElementById('excelFileInput');
    const ocrInput = document.getElementById('ocrFileInput');

    if (previewContainer) previewContainer.style.display = 'none';
    if (confirmBtn) confirmBtn.style.display = 'none';
    if (statusText) statusText.textContent = '';
    if (excelInput) excelInput.value = '';
    if (ocrInput) ocrInput.value = '';
  }

  /** Read the ticked sheets with the chosen columns and show the preview. Runs again after every change. */
  previewSheets() {
    const used = (this._sheets || []).filter(s => s.use);
    this._skipped = 0;
    const parts = used.map(s => ({ name: s.name, calls: this.extractCallsFromRows(window.columnMap ? window.columnMap.apply(s.rows, s.headers, { ...s.guess, ...this._choices }) : s.rows) }));
    this._sheetSummary = parts.length > 1 ? parts.map(p => p.name + ' ' + p.calls.length).join(', ') : '';
    this._leftOut = (this._sheets || []).filter(s => !s.use && s.unticked).map(s => s.name + ' (' + s.rows.length + ' rows)').join(', ');
    this.applyParsedCalls(parts.reduce((all, p) => all.concat(p.calls), []));
    const box = document.getElementById('importColumnMap');
    if (box && window.columnMap) window.columnMap.render(box, this._sheets || [], this._choices, () => this.previewSheets());
  }

  async handleExcelFile(e) {
    const file = e.target.files[0];
    if (!file) return;

    const statusText = document.getElementById('importStatusText');
    if (statusText) statusText.textContent = '⏳ Reading Excel spreadsheet...';

    try {
      const data = await file.arrayBuffer();
      let workbook;

      if (typeof XLSX === 'undefined' && window.loadLib) await window.loadLib('xlsx');
      if (typeof XLSX !== 'undefined') {
        workbook = XLSX.read(data, { type: 'array', raw: /\.csv$/i.test(file.name || '') });
        
        const sheetResults = [];
        this._skipped = 0;
        this._leftOut = '';

        // Multi-Sheet Smart Parser: Iterate through all sheets in the Excel workbook
        workbook.SheetNames.forEach(sheetName => {
          const lowerName = sheetName.toLowerCase();
          // Skip overview/dashboard summary sheets if multiple sheets exist
          if (workbook.SheetNames.length > 1 && (lowerName.includes('dashboard') || lowerName.includes('summary') || lowerName.includes('overview') || lowerName.includes('kpi'))) {
            return;
          }

          const worksheet = workbook.Sheets[sheetName];
          if (!worksheet || !worksheet['!ref']) return;

          // 1. Convert to Array-of-Arrays to auto-detect header row index (bypassing Title Banners in Row 1)
          const aoaRows = XLSX.utils.sheet_to_json(worksheet, { header: 1, defval: '' });
          if (!Array.isArray(aoaRows) || aoaRows.length === 0) return;

          // Find row index that contains column headers
          const filled = aoaRows.slice(0, 10).map(r => (r || []).filter(v => String(v).trim() !== '').length);
          let headerRowIdx = Math.max(0, filled.indexOf(Math.max(...filled)));
          for (let i = 0; i < Math.min(10, aoaRows.length); i++) {
            const rowArr = aoaRows[i];
            if (Array.isArray(rowArr)) {
              const lineStr = rowArr.join(' ').toLowerCase();
              if (lineStr.includes('school') || lineStr.includes('udise') || lineStr.includes('issue') || lineStr.includes('description') || lineStr.includes('block') || lineStr.includes('ticket')) {
                headerRowIdx = i;
                break;
              }
            }
          }

          // 2. Parse sheet starting from the detected header row index
          const jsonRows = XLSX.utils.sheet_to_json(worksheet, { range: headerRowIdx, defval: '' });
          if (!jsonRows.length) return;
          sheetResults.push({ name: sheetName, rows: jsonRows, headers: Object.keys(jsonRows[0]).filter(h => !/^__EMPTY/.test(h)) });
        });

        // which sheets are ticked to begin with
        const choices = window.columnMap ? window.columnMap.saved() : {};
        const looked = sheetResults.map(sheet => {
          sheet.guess = window.columnMap ? window.columnMap.guess(sheet.headers, sheet.rows) : {};
          const rows = window.columnMap ? window.columnMap.apply(sheet.rows, sheet.headers, { ...sheet.guess, ...choices }) : sheet.rows;
          const calls = this.extractCallsFromRows(rows);
          // Score sheet by count of valid 11-digit UDISE codes starting with 33
          const valid = calls.filter(c => c.udise && String(c.udise).match(/^33\d{9}$/)).length;
          // a ticket sheet says what is wrong or where the ticket stands; a list of schools or cameras does not
          const ticketSheet = sheet.headers.some(h => /ticket|complaint|issue|description|problem|fault|status|opened|openingdate|^title$/.test(String(h).toLowerCase().replace(/[^a-z]/g, '')));
          return { sheet, calls: calls.length, valid, ticketSheet };
        });
        // Every sheet that holds real tickets (valid UDISE codes) is ticked; if none has any, the biggest sheet.
        // Where some sheets are ticket sheets, the other lists (camera locations, engineer plans) are not.
        let chosen = looked.filter(r => r.valid > 0);
        const tickets = chosen.filter(r => r.ticketSheet);
        if (tickets.length) chosen = tickets;
        if (!chosen.length) {
          const best = looked.slice().sort((a, b) => b.calls - a.calls || b.sheet.rows.length - a.sheet.rows.length)[0];
          chosen = best ? [best] : [];
        }
        looked.forEach(r => { r.sheet.use = chosen.includes(r); r.sheet.unticked = !r.sheet.use && r.valid > 0; });
        this._sheets = sheetResults;
        this._choices = choices;
        this.previewSheets();
      } else {
        throw new Error('Excel parser library (XLSX) is not loaded.');
      }
    } catch (err) {
      console.error('Excel Import Error:', err);
      if (statusText) statusText.textContent = `❌ Failed to read Excel file: ${err.message}`;
    }
  }

  isDuplicateCall(newCall) {
    if (!newCall) return false;
    let existingCalls = [];
    if (window.appStore && Array.isArray(window.appStore.calls)) {
      existingCalls = window.appStore.calls;
    }
    if (!existingCalls || existingCalls.length === 0) {
      return false;
    }
    const ticketOf = (c) => String(c.ticketId || ((String(c.issue || '').match(/Ticket #(\d+)/) || [])[1]) || '');
    const newTicket = ticketOf(newCall);
    const cleanUdise = (newCall.udise || '').toString().trim();
    const cleanIssue = (newCall.issue || '').toString().trim().toLowerCase();
    const cleanSchool = (newCall.schoolName || '').toString().trim().toLowerCase();

    return existingCalls.some(existing => {
      if (!existing) return false;
      const existTicket = ticketOf(existing);
      if (newTicket && existTicket) return newTicket === existTicket;   // both have a ticket number: same number = same ticket, different number = a different ticket
      const existUdise = (existing.udise || '').toString().trim();
      const existIssue = (existing.issue || '').toString().trim().toLowerCase();
      const existSchool = (existing.schoolName || '').toString().trim().toLowerCase();

      // De-duplication rule: Same UDISE Code + matching issue OR same UDISE Code + same school name
      if (cleanUdise && cleanUdise !== '33190000000' && existUdise === cleanUdise) {
        if (cleanIssue && existIssue && (cleanIssue.includes(existIssue) || existIssue.includes(cleanIssue))) {
          return true;
        }
        if (cleanSchool && existSchool && cleanSchool === existSchool) {
          return true;
        }
      }
      return false;
    });
  }

  extractCallsFromRows(rows) {
    if (!Array.isArray(rows) || rows.length === 0) return [];
    
    const candidateCalls = [];
    const nonEmptyRows = rows.filter(r => r && typeof r === 'object' && Object.values(r).some(v => String(v).trim() !== '')).length;
    rows.forEach((row, idx) => {
      if (!row || typeof row !== 'object') return;

      // Smart Column Matching
      const getVal = (possibleKeys) => {
        for (const key of possibleKeys) {
          for (const rowKey in row) {
            const cleanKey = String(rowKey).toLowerCase().replace(/[^a-z0-9]/g, '');
            const targetKey = key.toLowerCase().replace(/[^a-z0-9]/g, '');
            if (cleanKey === targetKey) {
              const v = String(row[rowKey]).trim();
              if (v !== '') return v;   // an empty cell must not stop us from trying the next column name
            }
          }
        }
        return '';
      };

      const schoolName = getVal(['schoolname', 'school', 'nameofschool', 'institution', 'school_name', 'name_of_school', 'schoolname_tamil']);
      const labId = getVal(['labid', 'lab_id', 'lab']);
      let udise = getVal(['udise', 'udisecode', 'udiseno', 'code', 'emis', 'schoolid', 'school_id', 'udise_code', 'udise_number']);
      
      // Extract UDISE code from LAB ID (e.g. 33320100101_HL01 -> 33320100101)
      if ((!udise || udise === '33190000000') && labId) {
        const match = labId.match(/\d{11}/);
        if (match) udise = match[0];
        else udise = labId.split('_')[0];
      }

      // Regex fallback: Search for 11-digit UDISE code starting with 33 anywhere in row cells
      if (!udise) {
        for (const val of Object.values(row)) {
          const str = String(val);
          const match = str.match(/\b33\d{9}\b/);
          if (match) {
            udise = match[0];
            break;
          }
        }
      }

      const block = getVal(['block', 'blockname', 'block_name', 'taluk']);
      const district = getVal(['district', 'districtname', 'district_name']);
      const schoolType = getVal(['schooltype', 'school_type', 'labtype']);
      const ticketId = getVal(['ticketid', 'ticketno', 'ticket_id', 'complaintno', 'id']);
      let rawIssue = getVal([
        'issue', 'issuedescription', 'issue_description', 'problem', 'problemdescription', 
        'problem_description', 'complaint', 'complaintdescription', 'complaint_description',
        'description', 'remarks', 'remark', 'title', 'details', 'actiontaken', 'summary', 'reason',
        'call_description', 'calldescription', 'ticket_description', 'ticketdescription', 'typeofissue', 'reportedissue'
      ]);
      // CCC / O&M exports describe a call over several columns: build one clear text from them
      const equipment = getVal(['equipment', 'asset']);
      const issueKind = getVal(['typeofissue']);
      const reportedIssue = getVal(['reportedissue']);
      const criticality = getVal(['criticality']);
      const slaExceeded = getVal(['slaexceeded']);
      const slaStatus = getVal(['slastatus']) || (
        /no\s*sla/i.test(slaExceeded) ? '' :
        /within/i.test(slaExceeded) ? 'Within SLA' :
        // "Yes", or how long it is overdue: "⚠ 48d 18h 30m"
        /^y|\u26a0|\d+\s*[dhm]\b/i.test(slaExceeded) ? 'Exceeded' :
        /^n/i.test(slaExceeded) ? 'Within SLA' : '');
      {
        const parts = [];
        const add = (t) => { t = String(t || '').trim(); if (t && !/^(no answer|other|fault details unspecified)$/i.test(t) && !parts.some(p => p.toLowerCase() === t.toLowerCase())) parts.push(t); };
        add(equipment); add(issueKind); add(reportedIssue); add(rawIssue);
        if (parts.length) rawIssue = parts.join(' - ');
      }

      const downStatus = getVal(['status', 'callstatus', 'ticketstatus', 'labstatus']);
      const contactNo = getVal(['contact', 'contactno', 'phone', 'mobile', 'contact_no', 'mobile_no', 'phone_number']);
      const zone = getVal(['zone', '611001zone', 'cityzone']) || 'NO';
      const visitedBy = getVal(['visitedby', 'engineername', 'fieldengineer', 'technician', 'engineer', 'assigned_to']) || '';
      const rawCategory = getVal(['category', 'callcategory', 'ticketcategory', 'categorytype', 'category_type', 'call_category']);
      const rawAge = getVal(['ageindays', 'age', 'agedays', 'ticketage', 'days', 'age_days', 'duration']);
      const rawClosed = getVal(['closeddate', 'closingdate', 'closedon', 'dateclosed', 'resolveddate', 'resolvedon']);
      const rawDate = getVal(['ticketraisedon', 'opened', 'openedon', 'opendate', 'openeddate', 'openingdate', 'date', 'createddate', 'ticketdate', 'raisedon', 'ticket_raised_on', 'created_at', 'date_raised', 'raised_date', 'datetime', 'call_date']);

      let finalAgeDays = null;
      let finalTicketRaisedOn = '';

      if (rawAge !== '') {
        const pAge = parseInt(String(rawAge).replace(/[^0-9]/g, ''));
        if (!isNaN(pAge) && pAge >= 0 && pAge < 3650) {
          finalAgeDays = pAge;
          try {
            const d = new Date();
            d.setDate(d.getDate() - pAge);
            if (!isNaN(d.getTime())) {
              finalTicketRaisedOn = d.toISOString().split('T')[0];
            }
          } catch(e) {}
        }
      }

      if (!finalTicketRaisedOn && rawDate !== '') {
        try {
          let parsedDate = null;
          const strDate = String(rawDate).trim();
          if (typeof rawDate === 'number' || (!isNaN(Number(strDate)) && strDate !== '')) {
            const num = Number(rawDate);
            if (num > 30000 && num < 60000) {
              parsedDate = new Date((num - (25567 + 2)) * 86400 * 1000);
            }
          } else if (strDate.includes('/')) {
            const parts = strDate.split('/');
            if (parts.length === 3) {
              if (parts[0].length === 4) {
                parsedDate = new Date(`${parts[0]}-${parts[1].padStart(2, '0')}-${parts[2].padStart(2, '0')}`);
              } else {
                parsedDate = new Date(`${parts[2]}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`);
              }
            }
          }
          if (!parsedDate || isNaN(parsedDate.getTime())) {
            parsedDate = new Date(rawDate);
          }

          if (parsedDate && !isNaN(parsedDate.getTime())) {
            finalTicketRaisedOn = parsedDate.toISOString().split('T')[0];
            const diffMs = Math.abs(new Date() - parsedDate);
            finalAgeDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
          }
        } catch(e) {}
      }

      // a ticket the portal already closed: Completed, with its closing date; its age is how long it took
      const stText = String(downStatus || '').trim().toLowerCase();
      const isClosedTicket = /^(closed|resolved|completed|done)$/.test(stText);
      let closedIso = '';
      if (isClosedTicket && rawClosed && rawClosed !== '-') {
        const cp = String(rawClosed).trim();
        let cd = null;
        if (/^\d+(\.\d+)?$/.test(cp) && Number(cp) > 30000 && Number(cp) < 60000) cd = new Date((Number(cp) - 25569) * 86400 * 1000);
        else if (cp.includes('/')) { const q = cp.split('/'); if (q.length === 3) cd = q[0].length === 4 ? new Date(q[0] + '-' + q[1].padStart(2, '0') + '-' + q[2].padStart(2, '0')) : new Date(q[2] + '-' + q[1].padStart(2, '0') + '-' + q[0].padStart(2, '0')); }
        else cd = new Date(cp);
        if (cd && !isNaN(cd.getTime())) {
          closedIso = cd.toISOString().split('T')[0];
          if (finalTicketRaisedOn) finalAgeDays = Math.max(0, Math.round((cd - new Date(finalTicketRaisedOn)) / 86400000));
        }
      }

      if (!finalTicketRaisedOn) {
        finalTicketRaisedOn = localToday();
      }
      if (finalAgeDays === null || isNaN(finalAgeDays)) {
        finalAgeDays = 1;
      }

      // Format clean issue description: Use exact real description from Excel if present!
      let issueText = '';
      if (rawIssue && rawIssue.trim() !== '') {
        if (ticketId && !rawIssue.includes(ticketId)) {
          issueText = `Ticket #${ticketId}: ${rawIssue.trim()}`;
        } else {
          issueText = rawIssue.trim();
        }
      } else if (ticketId) {
        issueText = `CCC Ticket #${ticketId}: Complaint Registered`;
      } else if (labId) {
        issueText = `🔴 DOWN SCHOOL REPORT: ${schoolType || 'Lab'} is DOWN (Lab ID: ${labId}). Immediate Field Rectification Required.`;
      } else {
        issueText = 'General Inspection / Maintenance';
      }

      // Footer/Legend detection: Skip Excel instructions or notes rows at bottom of sheet
      // Footer/Legend/Summary Header detection: Skip non-ticket rows
      const combinedStr = `${schoolName} ${rawIssue} ${udise} ${block}`.toLowerCase();
      if (combinedStr.includes('legend:') || 
          combinedStr.includes('columns are grouped') || 
          combinedStr.includes('conveyance cost auto-calculates') || 
          combinedStr.includes('distances are measured') || 
          combinedStr.includes('yellow cell') || 
          combinedStr.includes('row height is fixed') ||
          combinedStr.includes('block breakdown') ||
          combinedStr.includes('category breakdown') ||
          combinedStr.includes('overall completion') ||
          combinedStr.includes('closure tracker')) {
        return;
      }

      // Filter out non-school text labels
      const isHeaderOrSummary = (str) => {
        if (!str) return false;
        const s = str.toLowerCase();
        return s.includes('total calls') || s.includes('settings') || s.includes('overview') || s.includes('% done') || s.includes('completed') && s.includes('incomplete');
      };

      if (isHeaderOrSummary(schoolName) || isHeaderOrSummary(udise)) {
        return;
      }

      // Must have an explicit UDISE code or explicit school name from Excel
      if (!udise && (!schoolName || schoolName.trim() === '')) {
        return;
      }

      const hasValidUdise = udise && String(udise).match(/\b33\d{9}\b|\d{11}/);
      const hasValidSchool = schoolName && schoolName.trim().length > 3 && !isHeaderOrSummary(schoolName) && !schoolName.toLowerCase().includes('legend');

      const isDownReport = !isClosedTicket && (downStatus ? downStatus.toUpperCase().includes('DOWN') : (labId && !ticketId));
      const labCode = labId || getVal(['labcode']);
      const labKind = /_HL\d*$/i.test(labCode) || /^(ht|hl|hi-?tech.*)$/i.test(schoolType) ? 'Hi-Tech Lab' : /_SC\d*$/i.test(labCode) || /^(sc|smart.*)$/i.test(schoolType) ? 'Smart Class' : '';
      const oem = getVal(['oem', 'nameoftheoem', 'oemname']).toUpperCase().replace(/\s+/g, ' ');
      const categoryText = rawCategory ? rawCategory : 'TICKETING TOOL TICKET';

      if (hasValidUdise || hasValidSchool) {
        const item = {
          udise: udise || '33190000000',
          schoolName: schoolName.trim(),
          block: block || '',
          district: district || '',
          issue: issueText,
          criticality: criticality || '',
          slaStatus: slaStatus || '',
          equipment: equipment && equipment.toLowerCase() !== 'other' ? equipment : '',
          category: categoryText,
          contactNo: contactNo || '',
          zone611001: zone.toUpperCase().startsWith('Y') ? 'YES' : 'NO',
          status: isClosedTicket ? 'Completed' : isDownReport ? '🔴 Down / Awaiting Visit' : 'Not Started',
          ticketId: ticketId || '',
          labType: labKind,
          oem: oem,
          dateClosed: closedIso,
          ticketRaisedOn: finalTicketRaisedOn || localToday(),
          ageDays: finalAgeDays !== null ? finalAgeDays : 1,
          distanceKm: null,
          visitedBy: visitedBy
        };

        candidateCalls.push(item);
      }
    });

    this._skipped = (this._skipped || 0) + Math.max(0, nonEmptyRows - candidateCalls.length);
    return candidateCalls;
  }

  /** Cleans up parsed calls with the school list: fills UDISE/block/district, flags doubtful rows. */
  refineCalls(calls, opts) {
    opts = opts || {};
    const db = window.schoolDb && window.schoolDb.ready ? window.schoolDb : null;
    const user = window.authStore && window.authStore.currentUser;
    const isHead = !!(window.authStore && window.authStore.isReportingHead());
    const myDistrict = (user && !isHead && user.district) || 'Nagapattinam';   // the Reporting Head's own "district" is not a real one
    const key = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const title = (t) => String(t || '').toLowerCase().replace(/(^|[\s(-])([a-z])/g, (m, a, b) => a + b.toUpperCase());
    const GENERIC = new Set(['pums', 'pups', 'ghss', 'ghs', 'school', 'govt', 'government', 'panchayat', 'union', 'middle', 'primary', 'high', 'higher', 'secondary', 'hr', 'sec', 'the', 'and', 'municipal', 'mun']);
    const words = (t) => String(t || '').toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 2 && !GENERIC.has(w));
    const overlap = (a, b) => { const A = new Set(words(a)), B = new Set(words(b)); if (!A.size || !B.size) return 1; let n = 0; A.forEach(w => { if (B.has(w)) n++; }); return n / Math.min(A.size, B.size); };

    const seen = new Set();
    calls.forEach(c => {
      c.warnings = [];
      const udise = String(c.udise || '');
      const placeholder = !udise || udise === '33190000000';
      let rec = db && !placeholder && /^\d{11}$/.test(udise) ? db.get(udise) : null;
      if (!rec && db && placeholder && c.schoolName) {
        let hits = db.list.filter(x => key(x.schoolName) === key(c.schoolName));
        if (hits.length > 1 && c.block) hits = hits.filter(x => key(x.block) === key(c.block));
        if (hits.length > 1 && c.district) hits = hits.filter(x => key(x.district) === key(c.district));
        if (hits.length === 1) { rec = hits[0]; c.udise = rec.udise; c.warnings.push('UDISE filled in from the school name'); }
        else c.warnings.push(hits.length > 1 ? 'Several schools have this name: add the UDISE' : 'No UDISE and the school was not found');
      }
      if (rec) {
        if (!c.block) c.block = rec.block;
        if (!c.district) c.district = title(rec.district);
        if (opts.ocr) c.schoolName = rec.schoolName;                                  // the list has the correct spelling
        else if (overlap(c.schoolName, rec.schoolName) < 0.3) c.warnings.push('School name differs from the UDISE (' + rec.schoolName + ')');
      } else if (!placeholder) {
        if (!/^\d{11}$/.test(udise)) c.warnings.push('UDISE is not 11 digits');
        else if (db) c.warnings.push('UDISE is not in the school list');
      }
      if (!c.block) c.block = '';
      if (!c.district) { c.district = myDistrict; c.warnings.push('District is not in the file: set to ' + myDistrict); }
      if (window.canonicalDistrict) c.district = window.canonicalDistrict(c.district);   // one spelling per district (Nilgiris, Kanyakumari, ...)
      // the same ticket twice inside the file
      const k = (c.udise || '') + '|' + String(c.issue || '').toLowerCase().slice(0, 60);
      if (seen.has(k)) c.isDuplicate = true;
      seen.add(k);
    });
    return calls;
  }

  applyParsedCalls(candidateCalls) {
    const statusText = document.getElementById('importStatusText');
    if (!candidateCalls || candidateCalls.length === 0) {
      this.parsedCalls = [];
      if (statusText) statusText.textContent = '⚠️ No valid call records found in any sheet of the Excel workbook.';
      this.renderPreviewTable();
      return;
    }

    this.parsedCalls = candidateCalls.map(c => {
      c.isDuplicate = this.isDuplicateCall(c);
      return c;
    });
    this.refineCalls(this.parsedCalls);

    const newCount = this.parsedCalls.filter(c => !c.isDuplicate).length;
    const dupCount = this.parsedCalls.length - newCount;

    if (statusText) {
      const warn = this.parsedCalls.filter(c => c.warnings && c.warnings.length).length;
      statusText.textContent = `✅ Found ${this.parsedCalls.length} call tickets in Excel (${newCount} New Tickets, ${dupCount} Existing Duplicates Skipped).` +
        (this._sheetSummary ? ' Sheets: ' + this._sheetSummary + '.' : '') +
        (this._leftOut ? ' Not imported, no ticket details: ' + this._leftOut + '.' : '') +
        (this._skipped ? ' ' + this._skipped + ' other row(s) were skipped (blank, notes, or no school/UDISE).' : '') +
        (warn ? ' ⚠️ ' + warn + ' row(s) need a check (see the warning in the Status column).' : '');
    }
    this.renderPreviewTable();
  }

  async handleOcrImage(e) {
    const file = e.target.files[0];
    if (!file) return;

    const statusText = document.getElementById('importStatusText');
    if (statusText) statusText.textContent = '🔍 Scanning image with OCR engine (Tesseract)... Please wait 5-10 seconds.';

    try {
      if (typeof Tesseract === 'undefined' && window.loadLib) await window.loadLib('ocr');
      if (typeof Tesseract === 'undefined') {
        throw new Error('Tesseract OCR library is not loaded. Please connect to the internet.');
      }

      const result = await Tesseract.recognize(file, 'eng', {
        logger: m => {
          if (m.status === 'recognizing text' && statusText) {
            statusText.textContent = `🔍 Scanning image OCR text... ${Math.round(m.progress * 100)}%`;
          }
        }
      });

      const text = result.data.text;
      this.parseOcrText(text);
    } catch (err) {
      console.error('OCR Error:', err);
      if (statusText) statusText.textContent = `❌ OCR Recognition failed: ${err.message}`;
    }
  }

  parseOcrText(rawText) {
    const statusText = document.getElementById('importStatusText');
    const lines = rawText.split('\n').map(l => l.trim()).filter(l => l.length > 5);

    this.parsedCalls = [];
    let currentCall = null;

    lines.forEach((line) => {
      // OCR often reads digits as letters inside a UDISE code (O for 0, I/l for 1, S for 5, B for 8): repair those first
      line = line.replace(/\b33[0-9OoIlSB]{9}\b/g, m => m.replace(/[Oo]/g, '0').replace(/[Il]/g, '1').replace(/S/g, '5').replace(/B/g, '8'));
      // Find 11-digit UDISE pattern (e.g. 33190100101)
      const udiseMatch = line.match(/\b(33\d{9})\b/);
      
      if (udiseMatch) {
        if (currentCall && (currentCall.schoolName || currentCall.udise)) {
          currentCall.isDuplicate = this.isDuplicateCall(currentCall);
          this.parsedCalls.push(currentCall);
        }

        const udiseCode = udiseMatch[1];
        const at = line.indexOf(udiseCode);
        const left = line.slice(0, at).replace(/^\s*\d{3,6}\s+/, '').trim();     // text before the code (a ticket number is dropped)
        const right = line.slice(at + udiseCode.length).trim();                 // text after the code
        // table rows: "ticket  school  UDISE  block  issue"  -> school on the left, the rest is the issue
        // list rows:  "UDISE  school" with the issue on the next line -> school on the right
        const cleanLine = left || right;

        currentCall = {
          udise: udiseCode,
          schoolName: cleanLine || 'PUPS SCHOOL',
          block: '',
          issue: left && right ? 'Assigned Call via OCR ' + right : 'Assigned Call via OCR',
          category: 'HELPLINE TICKET',
          contactNo: '',
          zone611001: 'NO',
          status: 'Not Started',
          distanceKm: null,
          visitedBy: ''
        };
      } else if (currentCall) {
        if (!currentCall.schoolName || currentCall.schoolName === 'PUPS SCHOOL') {
          currentCall.schoolName = line.substring(0, 40);
        } else {
          currentCall.issue += ' ' + line.substring(0, 50);
        }
      }
    });

    if (currentCall && (currentCall.schoolName || currentCall.udise)) {
      currentCall.isDuplicate = this.isDuplicateCall(currentCall);
      this.parsedCalls.push(currentCall);
    }

    this.parsedCalls.forEach(c => { c.isDuplicate = this.isDuplicateCall(c); });
    this.refineCalls(this.parsedCalls, { ocr: true });
    // the block name read from the image is not an issue: drop it from the start of the issue text
    this.parsedCalls.forEach(c => { if (c.block) c.issue = c.issue.replace(new RegExp('^(Assigned Call via OCR )' + c.block.replace(/[^A-Za-z0-9 ]/g, '') + '\\s*', 'i'), '$1').trim(); });
    const newCount = this.parsedCalls.filter(c => !c.isDuplicate).length;
    const dupCount = this.parsedCalls.length - newCount;

    if (this.parsedCalls.length > 0) {
      if (statusText) statusText.textContent = `✅ OCR scanned ${this.parsedCalls.length} call tickets (${newCount} New Tickets, ${dupCount} Existing Duplicates Skipped).`;
      this.renderPreviewTable();
    } else {
      if (statusText) statusText.textContent = '⚠️ OCR finished scanning but could not detect 11-digit UDISE codes. Please use Excel import or enter manually.';
    }
  }

  renderPreviewTable() {
    const previewContainer = document.getElementById('importPreviewContainer');
    const previewBody = document.getElementById('importPreviewBody');
    const confirmBtn = document.getElementById('confirmImportBtn');

    if (!previewBody) return;

    const totalCount = this.parsedCalls.length;
    const newCallsCount = this.parsedCalls.filter(c => !c.isDuplicate).length;
    const updateCallsCount = totalCount - newCallsCount;

    let html = '';
    this.parsedCalls.forEach((c, idx) => {
      const statusBadge = c.isDuplicate ?
        `<span class="badge" style="font-size: 0.65rem; background: var(--status-in-progress-bg); color: var(--status-in-progress-text);"><i class="fas fa-sync-alt"></i> Update Existing</span>` :
        `<span class="badge" style="font-size: 0.65rem; background: var(--status-completed-bg); color: var(--status-completed-text);"><i class="fas fa-check"></i> New Ticket</span>`;

      html += `
        <tr>
          <td>${idx + 1}</td>
          <td style="font-weight: 700;">${c.schoolName}</td>
          <td class="font-mono">${c.udise}</td>
          <td>${c.block}</td>
          <td style="max-width: 150px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${c.issue}</td>
          <td>${statusBadge}${c.warnings && c.warnings.length ? '<div style="font-size: 0.68rem; color: #b45309; font-weight: 700; margin-top: 0.2rem;">⚠️ ' + c.warnings.join('; ') + '</div>' : ''}</td>
        </tr>
      `;
    });

    previewBody.innerHTML = html;
    if (previewContainer) previewContainer.style.display = 'block';
    if (confirmBtn) {
      confirmBtn.style.display = 'inline-flex';
      confirmBtn.disabled = totalCount === 0;
      confirmBtn.innerHTML = `<i class="fas fa-file-import"></i> Confirm & Import ${totalCount} Call(s)`;
    }
  }

  confirmImport() {
    if (this._isImporting) return;
    this._isImporting = true;

    try {
      if (!this.parsedCalls || this.parsedCalls.length === 0) {
        alert('⚠️ No valid calls to import. Please choose an Excel file first.');
        return;
      }

      let callsToImport = [...this.parsedCalls];
      const user = window.authStore && window.authStore.currentUser;
      if (user && window.authStore && !window.authStore.isReportingHead() && user.district) {
        const k = (t) => String(t || '').toLowerCase().replace(/[^a-z]/g, '').replace(/^the/, '');
        const mine = k(user.district);
        const own = callsToImport.filter(c => { const d = k(c.district); return !d || d.includes(mine) || mine.includes(d); });
        const other = callsToImport.length - own.length;
        if (other > 0) {
          alert('⚠️ ' + other + ' ticket(s) belong to other districts. Engineers can only save tickets of their own district (' + user.district + '), so those ' + other + ' will NOT be imported. Ask the Reporting Head to import them.');
          callsToImport = own;
          if (!callsToImport.length) { return; }
        }
      }
      let addedCount = 0;
      let updatedCount = 0;

      if (!window.appStore) window.appStore = { calls: [] };
      if (!Array.isArray(window.appStore.calls)) window.appStore.calls = [];

      // If tracker is empty, directly load all parsed calls
      if (window.appStore.calls.length === 0) {
        callsToImport.forEach((callData) => {
          const cleanData = { ...callData };
          delete cleanData.isDuplicate;
          cleanData.id = window.appStore.nextId();
          window.appStore.calls.push(cleanData);
          addedCount++;
        });
      } else {
        // Merge & Import: Match by UDISE + School Name / Issue
        callsToImport.forEach(callData => {
          const cleanData = { ...callData };
          delete cleanData.isDuplicate;

          const ticketOf = (c) => String(c.ticketId || ((String(c.issue || '').match(/Ticket #(\d+)/) || [])[1]) || '');
          const newTicket = ticketOf(cleanData);
          const cleanUdise = String(cleanData.udise || '').trim();
          const cleanSchool = String(cleanData.schoolName || '').trim().toLowerCase();
          const cleanIssue = String(cleanData.issue || '').trim().toLowerCase();

          const existingIdx = window.appStore.calls.findIndex(c => {
            if (!c) return false;
            const existTicket = ticketOf(c);
            if (newTicket && existTicket) return newTicket === existTicket;   // a school with several tickets keeps each of them
            const existUdise = String(c.udise || '').trim();
            const existSchool = String(c.schoolName || '').trim().toLowerCase();
            const existIssue = String(c.issue || '').trim().toLowerCase();
            return existUdise === cleanUdise && (existSchool === cleanSchool || existIssue === cleanIssue);
          });

          if (existingIdx !== -1) {
            const existing = window.appStore.calls[existingIdx];
            // blank cells in the file must not wipe what is already on the ticket
            const filled = Object.fromEntries(Object.entries(cleanData).filter(([k, v]) => !((v === '' || v === null || v === undefined || v === 0 || v === false || (Array.isArray(v) && !v.length)) && existing[k])));
            window.appStore.calls[existingIdx] = {
              ...existing,
              ...filled,
              id: existing.id,
              distanceKm: (existing.distanceKm !== null && existing.distanceKm !== undefined) ? existing.distanceKm : cleanData.distanceKm,
              conveyanceCost: (existing.conveyanceCost !== null && existing.conveyanceCost !== undefined) ? existing.conveyanceCost : cleanData.conveyanceCost,
              status: (existing.status && existing.status !== 'Not Started') ? existing.status : cleanData.status,
              dateClosed: existing.dateClosed || cleanData.dateClosed,
              actionTaken: existing.actionTaken || cleanData.actionTaken,
              visitedBy: existing.visitedBy || cleanData.visitedBy,
              // 'TICKETING TOOL TICKET' is what a file with no category gets: it must not replace a real one
              category: (existing.category && cleanData.category === 'TICKETING TOOL TICKET') ? existing.category : cleanData.category
            };
            updatedCount++;
          } else {
            cleanData.id = window.appStore.nextId();
            window.appStore.calls.unshift(cleanData);
            addedCount++;
          }
        });
      }

      if (typeof window.appStore.enrichCalls === 'function') window.appStore.enrichCalls();
      if (typeof window.appStore.cleanDuplicateCalls === 'function') window.appStore.cleanDuplicateCalls();
      if (typeof window.appStore.saveCalls === 'function') window.appStore.saveCalls();

      let msg = `🎉 Successfully processed ${callsToImport.length} call tickets from file!`;
      if (addedCount > 0 && updatedCount > 0) {
        msg += `\n\n• ${addedCount} New call tickets added\n• ${updatedCount} Existing call records refreshed and updated`;
      } else if (addedCount > 0) {
        msg += `\n\n• ${addedCount} New call tickets added into your tracker!`;
      } else if (updatedCount > 0) {
        msg += `\n\n• ${updatedCount} Existing call records refreshed and updated!`;
      }
      alert(msg);

      const importModalOverlay = document.getElementById('importModalOverlay');
      if (importModalOverlay) importModalOverlay.classList.remove('active');
      this.resetPreview();

      // Re-render tracker and dashboard
      if (window.tracker && typeof window.tracker.render === 'function') {
        window.tracker.render();
      }
      if (window.dashboard && typeof window.dashboard.updateDashboard === 'function' && window.appStore) {
        window.dashboard.updateDashboard(window.appStore.calls, window.appStore.settings);
      }
      if (typeof window.updateGlobalKpiCards === 'function') {
        window.updateGlobalKpiCards(window.appStore.calls, window.appStore.settings);
      }
    } finally {
      this._isImporting = false;
    }
  }
}

// Global Importer Instance
window.importer = new WeeklyCallImporter();
