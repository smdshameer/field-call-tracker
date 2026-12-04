// "Download Excel": a workbook built fresh from the calls on screen (no template, so no old rows, ranges or totals).
// Every figure is written as a value: a downloaded file opens in Protected View, where formulas are not recalculated.
// The importer reads the "Call Tracker" sheet (header in row 1). Any other sheet must have "Dashboard" or "summary"
// in its name, or its tickets would be imported twice.
(function () {
  const num = (v) => { const n = parseFloat(v); return isNaN(n) ? 0 : n; };
  const money = (v) => Math.round(v * 100) / 100;
  const opt = (v) => (v === null || v === undefined || v === '' ? '' : num(v));
  // "2026-12-04" becomes a real Excel date; anything else stays as written
  const date = (v) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v || ''));
    return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : (v || '');
  };
  const FLAGS = { INSTALLATION_PENDING: 'Installation Pending', MATERIAL_REQUIRED: 'Material Dispatch Required', VENDOR_REPLACEMENT: 'Vendor Replacement Required', NEW_TICKET_LOG: 'New Ticket Required' };
  const real = (v) => (v && String(v).trim() && String(v).trim() !== 'None' ? String(v).trim() : '');
  const status = (c) => c.status || 'Not Started';
  const isOpen = (c) => status(c) !== 'Completed' && status(c) !== 'Cancelled';

  const BLUE = 'FF1565D8', GREEN = 'FF166534', GOLD = 'FFE8A317', BRICK = 'FFB42318', INK = 'FF1C2430', GREY = 'FF5B6573', PAPER = 'FFF5F7F6', WHITE = 'FFFFFFFF';
  const fill = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
  // status -> [background, text]
  const STATUS_STYLE = {
    'Completed': ['FFE3F1E7', GREEN], 'In Progress': ['FFE4EEFB', 'FF0F4C9E'], 'Not Started': ['FFFCF0D5', 'FF7A5200'],
    'Incomplete': ['FFFBE4E2', BRICK], 'Cancelled': ['FFECEEF1', GREY]
  };
  const STATUSES = Object.keys(STATUS_STYLE);
  const FMT = { int: '#,##0', km: '#,##0.0', rupees: '₹#,##0.00', pct: '0%', date: 'dd-mm-yyyy' };

  // column order as in earlier reports (the importer reads these names); new ones are added at the end
  const COLUMNS = [
    ['#', 7, (c) => c.id],
    ['UDISE', 14, (c) => c.udise || ''],
    ['Block', 16, (c) => c.block || ''],
    ['School Name', 38, (c) => c.schoolName || ''],
    ['Issue / Description', 38, (c) => c.issue || ''],
    ['Category', 22, (c) => c.category || ''],
    ['Ai Name', 16, (c) => c.aiName || ''],
    ['Contact No.', 14, (c) => c.contactNo || ''],
    ['611001 Zone', 11, (c) => c.zone611001 || 'NO'],
    ['Ticket Raised On', 14, (c) => date(c.ticketRaisedOn), FMT.date],
    ['Age (Days)', 10, (c) => num(c.ageDays)],
    ['Status', 13, status],
    ['Completed Action Taken', 38, (c) => [c.actionTaken, real(c.addlIssues) && 'New On-Site Issue: ' + real(c.addlIssues), real(c.remark) && real(c.remark) !== 'All equipments working fine' ? 'Remark: ' + real(c.remark) : ''].filter(Boolean).join(' | ')],
    ['Date Closed', 13, (c) => date(c.dateClosed), FMT.date],
    ['If Incomplete — Reason', 28, (c) => [c.reasonIncomplete, c.escalationFlag && c.escalationFlag !== 'NONE' ? 'Escalation: ' + (FLAGS[c.escalationFlag] || c.escalationFlag) : ''].filter(Boolean).join(' | ')],
    ['Materials / Spares Used', 30, (c) => [c.materialsUsed, real(c.missingMaterials) && 'Missing Materials: ' + real(c.missingMaterials)].filter(Boolean).join(' | ')],
    ['Engineer Name', 18, (c) => c.visitedBy || ''],
    ['Distance from Base (km)', 13, (c) => opt(c.distanceKm), FMT.km],
    ['Amount Spent (₹)', 12, (c) => num(c.ownCashSpent) || '', FMT.rupees],
    ['Purchased Items', 24, (c) => c.ownCashReason || ''],
    ['District', 18, (c) => c.district || ''],
    ['Ticket Number', 13, (c) => c.ticketId || '']
  ];
  const colNo = (name) => COLUMNS.findIndex((c) => c[0] === name) + 1;

  function count(calls, key) {
    const map = new Map();
    calls.forEach((c) => {
      const name = String(c[key] || '').trim() || 'Not entered';
      if (!map.has(name)) map.set(name, []);
      map.get(name).push(c);
    });
    return [...map.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
  }

  function paint(cell, value, style) {
    cell.value = value;
    Object.assign(cell, style);
  }

  // soft table style: light heading with a coloured underline, hairlines between rows, no boxed grid
  const hair = { style: 'thin', color: { argb: 'FFE3E7ED' } };
  const ROW = { bottom: hair };
  const ZERO = '#,##0;-#,##0;"–"';

  function header(row, color) {
    row.height = 32;
    row.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: WHITE } };
      cell.fill = fill(INK);
      cell.border = { bottom: { style: 'thick', color: { argb: color || BLUE } }, right: { style: 'thin', color: { argb: 'FF3A4553' } } };
      cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    });
  }

  function pageSetup(ws, extra) {
    ws.pageSetup = Object.assign({ paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, horizontalCentered: true, margins: { left: 0.3, right: 0.3, top: 0.4, bottom: 0.6, header: 0.2, footer: 0.3 } }, extra);
    ws.headerFooter = { oddFooter: '&L&8KS Smart Solutions - Field call report&R&8Page &P of &N' };
  }

  // The dashboard is a grey page (columns A and J are margins) with white panels in B:I
  function merged(ws, r, from, to, value, style) {
    ws.mergeCells(r, from, r, to);
    paint(ws.getCell(r, from), value, style);
  }

  function section(ws, r, text) {
    merged(ws, r, 2, 9, text, { fill: fill(PAPER), font: { bold: true, size: 13, color: { argb: INK } }, alignment: { vertical: 'middle' } });
    ws.getRow(r).height = 30;
  }

  // four KPI cards per row: label, big number, short note
  const CARD_SPANS = [[2, 2], [3, 4], [5, 6], [7, 9]];
  function cards(ws, r, list) {
    [24, 40, 22].forEach((h, i) => { ws.getRow(r + i).height = h; });
    const gap = { style: 'thick', color: { argb: PAPER } };
    list.forEach(([label, value, fmt, note, color], i) => {
      const [from, to] = CARD_SPANS[i];
      const accent = { style: 'thick', color: { argb: color } };
      [
        [label, { size: 9, bold: true, color: { argb: GREY } }, 'bottom', { top: accent }],
        [value, { size: 24, bold: true, color: { argb: INK } }, 'middle', {}],
        [note, { size: 9, color: { argb: GREY } }, 'top', {}]
      ].forEach(([v, font, vertical, border], k) => {
        merged(ws, r + k, from, to, v, { font, fill: fill(WHITE), border: Object.assign({ left: gap, right: gap }, border), alignment: { horizontal: 'center', vertical } });
        if (k === 1) ws.getCell(r + k, from).numFmt = fmt;
      });
    });
  }

  // heading row of a dashboard table
  function panelHead(ws, r) {
    ws.getRow(r).height = 24;
    for (let i = 2; i <= 9; i++) {
      Object.assign(ws.getCell(r, i), {
        fill: fill('FFE9EEF6'), font: { bold: true, size: 10, color: { argb: INK } },
        border: { bottom: { style: 'medium', color: { argb: BLUE } } },
        alignment: { vertical: 'middle', horizontal: i === 2 ? 'left' : 'center', indent: i === 2 ? 1 : 0 }
      });
    }
  }

  const panelCell = (i, extra) => Object.assign({ fill: fill(WHITE), border: ROW, alignment: { vertical: 'middle', horizontal: i === 2 ? 'left' : 'center', indent: i === 2 ? 1 : 0 } }, extra);

  // Name | Calls | Share | bar
  function shareTable(ws, r, title, rows, total) {
    [title, 'Calls', 'Share'].forEach((v, i) => { ws.getCell(r, i + 2).value = v; });
    merged(ws, r, 5, 9, '', {});
    panelHead(ws, r);
    rows.forEach(([name, n, color]) => {
      r++;
      ws.getRow(r).height = 20;
      const share = total ? n / total : 0;
      paint(ws.getCell(r, 2), name, panelCell(2));
      paint(ws.getCell(r, 3), n, panelCell(3, { numFmt: ZERO, font: { bold: true } }));
      paint(ws.getCell(r, 4), share, panelCell(4, { numFmt: FMT.pct, font: { color: { argb: GREY } } }));
      merged(ws, r, 5, 9, '▇'.repeat(n ? Math.max(1, Math.round(share * 40)) : 0), { fill: fill(WHITE), border: ROW, font: { size: 10, color: { argb: color } }, alignment: { vertical: 'middle', indent: 1 } });
    });
    return r + 2;
  }

  // Name | Total | one column per status | Done %, with a totals row
  function groupTable(ws, r, title, calls, key) {
    [title, 'Total', ...STATUSES, 'Done %'].forEach((v, i) => { ws.getCell(r, i + 2).value = v; });
    panelHead(ws, r);
    const put = (name, list, total) => {
      r++;
      ws.getRow(r).height = 20;
      const done = list.filter((c) => status(c) === 'Completed').length;
      const rate = list.length ? done / list.length : 0;
      [name, list.length, ...STATUSES.map((s) => list.filter((c) => status(c) === s).length), rate].forEach((v, i) => {
        const style = panelCell(i + 2, { numFmt: i === 7 ? FMT.pct : i ? ZERO : '@', font: { bold: total || i === 1, color: { argb: INK } } });
        if (i === 7) style.font = { bold: true, color: { argb: rate >= 0.75 ? GREEN : rate >= 0.4 ? 'FF7A5200' : BRICK } };
        if (total) Object.assign(style, { fill: fill('FFF0F3F8'), border: { top: { style: 'thin', color: { argb: INK } }, bottom: { style: 'thin', color: { argb: INK } } } });
        paint(ws.getCell(r, i + 2), v, style);
      });
    };
    count(calls, key).forEach(([name, list]) => put(name, list));
    put('Total', calls, true);
    return r + 2;
  }

  function dashboard(wb, calls, opts) {
    const ws = wb.addWorksheet('Dashboard', { views: [{ showGridLines: false }], properties: { tabColor: { argb: BLUE } } });
    [3, 30, 14, 14, 14, 14, 13, 13, 13, 3].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
    pageSetup(ws);

    ws.getRow(1).height = 10;
    const band = (r, text, font, height, vertical, border) => {
      merged(ws, r, 2, 9, text, { fill: fill(INK), font, alignment: { vertical, indent: 2 }, border });
      ws.getRow(r).height = height;
    };
    band(2, 'Field call report', { bold: true, size: 22, color: { argb: WHITE } }, 40, 'bottom');
    band(3, 'KS Smart Solutions  |  Generated ' + new Date().toLocaleString('en-IN') + (opts.who ? (opts.byDistrict ? ' for ' : '  |  Engineer: ') + opts.who : ''), { size: 10, color: { argb: 'FFC9D1DD' } }, 24, 'middle', { bottom: { style: 'thick', color: { argb: GOLD } } });

    const total = calls.length;
    const done = calls.filter((c) => status(c) === 'Completed').length;
    const open = calls.filter(isOpen);
    const old = open.filter((c) => num(c.ageDays) > 7).length;
    const sum = (key) => money(calls.reduce((a, c) => a + num(c[key]), 0));
    const km = sum('distanceKm');
    const schools = new Set(calls.map((c) => c.udise || c.schoolName)).size;
    const avgAge = open.length ? open.reduce((a, c) => a + num(c.ageDays), 0) / open.length : 0;

    ws.getRow(4).height = 14;
    cards(ws, 5, [
      ['Total calls', total, FMT.int, 'All tickets', BLUE],
      ['Completed', done, FMT.int, 'Closed tickets', GREEN],
      ['Open calls', open.length, FMT.int, 'Not yet completed or cancelled', GOLD],
      ['Completion rate', total ? done / total : 0, FMT.pct, done + ' of ' + total + ' calls', GREEN]
    ]);
    ws.getRow(8).height = 12;
    cards(ws, 9, [
      ['Open over 7 days', old, FMT.int, 'Needs attention', BRICK],
      ['Average open age', Math.round(avgAge), FMT.int, 'Days', GOLD],
      ['Distance (km)', km, FMT.km, 'From base', BLUE],
      ['Schools', schools, FMT.int, 'With tickets', INK]
    ]);

    let r = 12;
    section(ws, r, 'Calls by status');
    r = shareTable(ws, r + 1, 'Status', STATUSES.map((s) => [s, calls.filter((c) => status(c) === s).length, STATUS_STYLE[s][1]]), total);

    ws.getRow(r - 1).addPageBreak(); // keeps the age table whole when printed
    section(ws, r, 'Age of open calls');
    const ages = [['0 to 2 days', 0, 2, GREEN], ['3 to 7 days', 3, 7, BLUE], ['8 to 30 days', 8, 30, GOLD], ['Over 30 days', 31, Infinity, BRICK]];
    r = shareTable(ws, r + 1, 'Age', ages.map(([name, lo, hi, color]) => [name, open.filter((c) => { const a = Math.floor(num(c.ageDays)); return a >= lo && a <= hi; }).length, color]), open.length);

    const groups = [['District', 'district'], ['Block', 'block'], ['Category', 'category']];
    groups.slice(opts.byDistrict ? 0 : 1).forEach(([title, key]) => {
      section(ws, r, 'Calls by ' + title.toLowerCase());
      r = groupTable(ws, r + 1, title, calls, key);
    });

    // grey page behind everything that is not already a panel
    for (let row = 1; row <= r; row++) {
      for (let col = 1; col <= 10; col++) {
        const cell = ws.getCell(row, col);
        if (!cell.fill || !cell.fill.fgColor) cell.style = Object.assign({}, cell.style, { fill: fill(PAPER) });
      }
    }
  }

  const CENTRED = new Set(['#', 'UDISE', '611001 Zone', 'Ticket Raised On', 'Age (Days)', 'Status', 'Date Closed', 'Ticket Number', 'Contact No.']);

  // data rows of a list sheet, with the status shown as a coloured tag and old open calls in red
  function listRow(ws, cols, c, n, color) {
    const row = ws.addRow(cols.map(([, , value]) => value(c)));
    row.height = 22;
    row.eachCell({ includeEmpty: true }, (cell, i) => {
      const [name, , , numFmt] = cols[i - 1];
      cell.border = { bottom: hair, right: hair };
      cell.alignment = { vertical: 'middle', horizontal: CENTRED.has(name) ? 'center' : undefined, wrapText: true };
      if (n % 2) cell.fill = fill(PAPER);
      if (numFmt) cell.numFmt = numFmt;
      if (name === 'Status') {
        const [bg, fg] = STATUS_STYLE[status(c)] || STATUS_STYLE['Not Started'];
        cell.fill = fill(bg);
        cell.font = { bold: true, color: { argb: fg } };
      }
      if (name === 'Age (Days)' && isOpen(c) && num(c.ageDays) > 7) cell.font = { bold: true, color: { argb: BRICK } };
    });
    // long text needs a taller row: Excel does not grow rows by itself in a generated file
    const lines = Math.max(...cols.map(([, width, value]) => Math.ceil(String(value(c) instanceof Date ? '' : value(c)).length / (width * 1.1)) || 1));
    row.height = Math.max(22, Math.min(lines, 8) * 15 + 4);
    return row;
  }

  function listSheet(wb, name, color, cols, calls, extra) {
    const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', xSplit: extra.xSplit || 0, ySplit: 1, showGridLines: false }], properties: { tabColor: { argb: color } } });
    ws.columns = cols.map(([n, width]) => ({ header: n, width }));
    pageSetup(ws, Object.assign({ printTitlesRow: '1:1' }, extra.page));
    header(ws.getRow(1), color);
    return ws;
  }

  function tracker(wb, calls, opts) {
    // A3: too many columns for A4
    const ws = listSheet(wb, 'Call Tracker', BLUE, COLUMNS, calls, { xSplit: 4, page: { paperSize: 8 } });
    calls.forEach((c, n) => {
      const row = listRow(ws, COLUMNS, c, n);
      // how the km was worked out (exact road / estimate / typed)
      if (c.distanceSource && opts.describeDistance) row.getCell(colNo('Distance from Base (km)')).note = opts.describeDistance(c.distanceSource);
    });
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: Math.max(1, calls.length + 1), column: COLUMNS.length } };
  }

  // open calls, oldest first
  function pending(wb, calls) {
    const cols = ['#', 'Ticket Number', 'School Name', 'Block', 'District', 'Engineer Name', 'Ai Name', 'Contact No.', 'Issue / Description', 'Status', 'Age (Days)', 'If Incomplete — Reason'].map((n) => COLUMNS[colNo(n) - 1]);
    const open = calls.filter(isOpen).sort((a, b) => num(b.ageDays) - num(a.ageDays));
    const ws = listSheet(wb, 'Pending summary', BRICK, cols, open, {});
    open.forEach((c, n) => listRow(ws, cols, c, n));
    if (!open.length) ws.addRow(['No calls']);
  }

  // AI name and number from the directory; what is written on the ticket wins, and a number is never paired with another AI's name
  function withAi(c, aiFor) {
    const ai = aiFor && aiFor(c);
    if (!ai) return c;
    const aiName = c.aiName || ai.name || '';
    return Object.assign({}, c, { aiName, contactNo: c.contactNo || (aiName === ai.name ? ai.phone || '' : '') });
  }

  function build(ExcelJS, list, opts) {
    // engineer: who visited, else who the ticket belongs to
    const calls = list.map((c) => {
      const name = c.visitedBy || c.ownerName || (opts.engineerFor && opts.engineerFor(c)) || '';
      return Object.assign({}, withAi(c, opts.aiFor), { visitedBy: name });
    });
    const wb = new ExcelJS.Workbook();
    wb.creator = 'KS Smart Solutions';
    wb.created = new Date();

    dashboard(wb, calls, opts);
    tracker(wb, calls, opts);
    pending(wb, calls);
    return wb;
  }

  const target = typeof window !== 'undefined' ? window : globalThis;
  target.excelReport = { build };
})();
