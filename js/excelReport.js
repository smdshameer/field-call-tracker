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
  const line = { style: 'thin', color: { argb: 'FFD5DBE3' } };
  const BORDER = { top: line, bottom: line, left: line, right: line };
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
    ['Distance from Base (km)', 13, (c) => opt(c.distanceKm), FMT.km],
    ['Conveyance Cost (₹)', 13, (c) => opt(c.conveyanceCost), FMT.rupees],
    ['Date Closed', 13, (c) => date(c.dateClosed), FMT.date],
    ['If Incomplete — Reason', 28, (c) => [c.reasonIncomplete, c.escalationFlag && c.escalationFlag !== 'NONE' ? 'Escalation: ' + (FLAGS[c.escalationFlag] || c.escalationFlag) : ''].filter(Boolean).join(' | ')],
    ['If Completed — Action Taken', 38, (c) => [c.actionTaken, real(c.addlIssues) && 'New On-Site Issue: ' + real(c.addlIssues), real(c.remark) && real(c.remark) !== 'All equipments working fine' ? 'Remark: ' + real(c.remark) : ''].filter(Boolean).join(' | ')],
    ['Materials / Spares Used', 30, (c) => [c.materialsUsed, real(c.missingMaterials) && 'Missing Materials: ' + real(c.missingMaterials)].filter(Boolean).join(' | ')],
    ['Visited By', 18, (c) => c.visitedBy || ''],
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

  function header(row, color) {
    row.height = 30;
    row.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: WHITE } };
      cell.fill = fill(color || BLUE);
      cell.border = BORDER;
      cell.alignment = { vertical: 'middle', wrapText: true };
    });
  }

  function pageSetup(ws, extra) {
    ws.pageSetup = Object.assign({ paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.3, right: 0.3, top: 0.5, bottom: 0.6, header: 0.2, footer: 0.3 } }, extra);
    ws.headerFooter = { oddFooter: '&L&8KS Smart Solutions - Field call report&R&8Page &P of &N' };
  }

  // a heading band across A:H
  function section(ws, r, text) {
    ws.mergeCells(r, 1, r, 8);
    paint(ws.getCell(r, 1), text, { font: { bold: true, size: 12, color: { argb: INK } }, border: { bottom: { style: 'medium', color: { argb: BLUE } } }, alignment: { vertical: 'bottom' } });
    ws.getRow(r).height = 24;
  }

  // four KPI cards per row: label, big number, short note
  const CARD_SPANS = [[1, 1], [2, 3], [4, 5], [6, 8]];
  function cards(ws, r, list) {
    [18, 36, 18].forEach((h, i) => { ws.getRow(r + i).height = h; });
    list.forEach(([label, value, fmt, note, color], i) => {
      const [from, to] = CARD_SPANS[i];
      const side = { style: 'medium', color: { argb: WHITE } };
      [
        [label, { size: 10, bold: true, color: { argb: GREY } }, { top: { style: 'thick', color: { argb: color } } }],
        [value, { size: 22, bold: true, color: { argb: color === GOLD ? 'FF7A5200' : color } }, {}],
        [note, { size: 9, color: { argb: GREY } }, {}]
      ].forEach(([v, font, border], k) => {
        ws.mergeCells(r + k, from, r + k, to);
        paint(ws.getCell(r + k, from), v, { font, fill: fill(PAPER), border: Object.assign({ left: side, right: side }, border), alignment: { horizontal: 'center', vertical: 'middle' } });
        if (k === 1) ws.getCell(r + k, from).numFmt = fmt;
      });
    });
  }

  // Name | Calls | Share | bar
  function shareTable(ws, r, title, rows, total) {
    [title, 'Calls', 'Share'].forEach((v, i) => { ws.getCell(r, i + 1).value = v; });
    ws.mergeCells(r, 4, r, 8);
    ws.getCell(r, 4).value = 'Chart';
    header(ws.getRow(r));
    rows.forEach(([name, n, color, bg]) => {
      r++;
      const share = total ? n / total : 0;
      ws.mergeCells(r, 4, r, 8);
      paint(ws.getCell(r, 1), name, { border: BORDER, fill: fill(bg || WHITE), font: { bold: true, color: { argb: color } } });
      paint(ws.getCell(r, 2), n, { border: BORDER, numFmt: FMT.int });
      paint(ws.getCell(r, 3), share, { border: BORDER, numFmt: FMT.pct });
      paint(ws.getCell(r, 4), '█'.repeat(n ? Math.max(1, Math.round(share * 40)) : 0), { border: BORDER, font: { color: { argb: color } } });
    });
    return r + 2;
  }

  // Name | Total | one column per status | Done %, with a totals row
  function groupTable(ws, r, title, calls, key) {
    [title, 'Total', ...STATUSES, 'Done %'].forEach((v, i) => { ws.getCell(r, i + 1).value = v; });
    header(ws.getRow(r));
    const put = (name, list, style) => {
      r++;
      const done = list.filter((c) => status(c) === 'Completed').length;
      [name, list.length, ...STATUSES.map((s) => list.filter((c) => status(c) === s).length), list.length ? done / list.length : 0]
        .forEach((v, i) => paint(ws.getCell(r, i + 1), v, Object.assign({ border: BORDER, numFmt: i === 7 ? FMT.pct : i ? FMT.int : '@' }, style)));
    };
    count(calls, key).forEach(([name, list], i) => put(name, list, i % 2 ? { fill: fill(PAPER) } : {}));
    put('Total', calls, { fill: fill('FFE4EEFB'), font: { bold: true } });
    return r + 2;
  }

  function dashboard(wb, calls, opts) {
    const ws = wb.addWorksheet('Dashboard', { views: [{ showGridLines: false }], properties: { tabColor: { argb: BLUE } } });
    [30, 15, 15, 15, 15, 12, 12, 12].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
    pageSetup(ws);

    const band = (r, text, size, height) => {
      ws.mergeCells(r, 1, r, 8);
      paint(ws.getCell(r, 1), text, { fill: fill(BLUE), font: { bold: size > 12, size, color: { argb: WHITE } }, alignment: { vertical: 'middle', indent: 1 } });
      ws.getRow(r).height = height;
    };
    band(1, 'KS Smart Solutions - Field call report', 18, 36);
    band(2, 'Generated ' + new Date().toLocaleString('en-IN') + (opts.who ? ' for ' + opts.who : ''), 10, 20);

    const total = calls.length;
    const done = calls.filter((c) => status(c) === 'Completed').length;
    const open = calls.filter(isOpen);
    const old = open.filter((c) => num(c.ageDays) > 7).length;
    const sum = (key) => money(calls.reduce((a, c) => a + num(c[key]), 0));
    const km = sum('distanceKm'), fuel = sum('conveyanceCost'), spent = sum('ownCashSpent');
    const avgAge = open.length ? open.reduce((a, c) => a + num(c.ageDays), 0) / open.length : 0;

    cards(ws, 4, [
      ['Total calls', total, FMT.int, new Set(calls.map((c) => c.udise || c.schoolName)).size + ' schools', BLUE],
      ['Completed', done, FMT.int, 'Closed tickets', GREEN],
      ['Open calls', open.length, FMT.int, 'Not yet completed or cancelled', GOLD],
      ['Completion rate', total ? done / total : 0, FMT.pct, done + ' of ' + total + ' calls', GREEN]
    ]);
    cards(ws, 8, [
      ['Open over 7 days', old, FMT.int, 'Average open age ' + Math.round(avgAge) + ' days', BRICK],
      ['Distance', km, FMT.km, 'Kilometres from base', BLUE],
      ['Conveyance', fuel, FMT.rupees, 'Fuel cost', BLUE],
      ['Fuel and expenses', money(fuel + spent), FMT.rupees, 'Includes ₹' + spent.toLocaleString('en-IN') + ' amount spent', INK]
    ]);

    let r = 12;
    section(ws, r, 'Calls by status');
    r = shareTable(ws, r + 1, 'Status', STATUSES.map((s) => [s, calls.filter((c) => status(c) === s).length, STATUS_STYLE[s][1], STATUS_STYLE[s][0]]), total);

    section(ws, r, 'Age of open calls');
    const ages = [['0 to 2 days', 0, 2, GREEN], ['3 to 7 days', 3, 7, BLUE], ['8 to 30 days', 8, 30, 'FF7A5200'], ['Over 30 days', 31, Infinity, BRICK]];
    r = shareTable(ws, r + 1, 'Age', ages.map(([name, lo, hi, color]) => [name, open.filter((c) => { const a = Math.floor(num(c.ageDays)); return a >= lo && a <= hi; }).length, color]), open.length);

    const groups = [['District', 'district'], ['Block', 'block'], ['Category', 'category']];
    groups.slice(opts.byDistrict ? 0 : 1).forEach(([title, key]) => {
      section(ws, r, 'Calls by ' + title.toLowerCase());
      r = groupTable(ws, r + 1, title, calls, key);
    });
  }

  function tracker(wb, calls, opts) {
    const ws = wb.addWorksheet('Call Tracker', { views: [{ state: 'frozen', xSplit: 4, ySplit: 1 }] });
    ws.columns = COLUMNS.map(([name, width]) => ({ header: name, width }));
    pageSetup(ws, { printTitlesRow: '1:1', paperSize: 8 }); // A3: too many columns for A4
    header(ws.getRow(1));
    calls.forEach((c, n) => {
      const row = ws.addRow(COLUMNS.map(([, , value]) => value(c)));
      row.eachCell({ includeEmpty: true }, (cell, i) => {
        cell.border = BORDER;
        cell.alignment = { vertical: 'top', wrapText: true };
        if (n % 2) cell.fill = fill(PAPER);
        if (COLUMNS[i - 1][3]) cell.numFmt = COLUMNS[i - 1][3];
      });
      const [bg, color] = STATUS_STYLE[status(c)] || STATUS_STYLE['Not Started'];
      Object.assign(row.getCell(colNo('Status')), { fill: fill(bg), font: { bold: true, color: { argb: color } } });
      if (isOpen(c) && num(c.ageDays) > 7) row.getCell(colNo('Age (Days)')).font = { bold: true, color: { argb: BRICK } };
      // how the km was worked out (exact road / estimate / typed)
      if (c.distanceSource && opts.describeDistance) row.getCell(colNo('Distance from Base (km)')).note = opts.describeDistance(c.distanceSource);
    });
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: Math.max(1, calls.length + 1), column: COLUMNS.length } };
  }

  // a plain list sheet made of some of the Call Tracker columns, with optional totals
  function listSheet(wb, name, color, names, calls, totals) {
    const cols = names.map((n) => COLUMNS[colNo(n) - 1]);
    const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }], properties: { tabColor: { argb: color } } });
    ws.columns = cols.map(([n, width]) => ({ header: n, width }));
    pageSetup(ws, { printTitlesRow: '1:1' });
    header(ws.getRow(1), color);
    const style = (row, extra) => row.eachCell({ includeEmpty: true }, (cell, i) => {
      Object.assign(cell, { border: BORDER, alignment: { vertical: 'top', wrapText: true } }, extra);
      if (cols[i - 1][3]) cell.numFmt = cols[i - 1][3];
    });
    calls.forEach((c, n) => style(ws.addRow(cols.map(([, , value]) => value(c))), n % 2 ? { fill: fill(PAPER) } : {}));
    if (!calls.length) { ws.addRow(['No calls']); return; }
    if (!totals) return;
    const row = ws.addRow(cols.map(([n, , value], i) => (totals.includes(n) ? money(calls.reduce((a, c) => a + num(value(c)), 0)) : i ? '' : 'Total')));
    style(row, { fill: fill('FFE4EEFB'), font: { bold: true } });
  }

  function build(ExcelJS, calls, opts) {
    const wb = new ExcelJS.Workbook();
    wb.creator = 'KS Smart Solutions';
    wb.created = new Date();

    dashboard(wb, calls, opts);
    tracker(wb, calls, opts);
    listSheet(wb, 'Pending summary', BRICK,
      ['#', 'Ticket Number', 'School Name', 'Block', 'District', 'Issue / Description', 'Status', 'Age (Days)', 'If Incomplete — Reason'],
      calls.filter(isOpen).sort((a, b) => num(b.ageDays) - num(a.ageDays)));
    listSheet(wb, 'Expense summary', GREEN,
      ['#', 'Ticket Number', 'School Name', 'Block', 'District', 'Date Closed', 'Distance from Base (km)', 'Conveyance Cost (₹)', 'Amount Spent (₹)', 'Purchased Items'],
      calls.filter((c) => num(c.distanceKm) || num(c.conveyanceCost) || num(c.ownCashSpent)),
      ['Distance from Base (km)', 'Conveyance Cost (₹)', 'Amount Spent (₹)']);
    return wb;
  }

  const target = typeof window !== 'undefined' ? window : globalThis;
  target.excelReport = { build };
})();
