// "Download Excel": a workbook built fresh from the calls on screen (no template, so no old rows, ranges or totals).
// Every figure is written as a value: a downloaded file opens in Protected View, where formulas are not recalculated.
(function () {
  const num = (v) => { const n = parseFloat(v); return isNaN(n) ? 0 : n; };
  const money = (v) => Math.round(v * 100) / 100;
  // "2026-12-04" becomes a real Excel date; anything else stays as written
  const date = (v) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v || ''));
    return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : (v || '');
  };
  const NAVY = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A5F' } };
  const line = { style: 'thin', color: { argb: 'FFD0D7E2' } };
  const BORDER = { top: line, bottom: line, left: line, right: line };
  const FLAGS = { INSTALLATION_PENDING: 'Installation Pending', MATERIAL_REQUIRED: 'Material Dispatch Required', VENDOR_REPLACEMENT: 'Vendor Replacement Required', NEW_TICKET_LOG: 'New Ticket Required' };
  const real = (v) => (v && String(v).trim() && String(v).trim() !== 'None' ? String(v).trim() : '');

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
    ['Ticket Raised On', 14, (c) => date(c.ticketRaisedOn)],
    ['Age (Days)', 10, (c) => num(c.ageDays)],
    ['Status', 13, (c) => c.status || 'Not Started'],
    ['Distance from Base (km)', 13, (c) => (c.distanceKm === null || c.distanceKm === undefined || c.distanceKm === '' ? '' : num(c.distanceKm))],
    ['Conveyance Cost (₹)', 13, (c) => (c.conveyanceCost === null || c.conveyanceCost === undefined || c.conveyanceCost === '' ? '' : num(c.conveyanceCost))],
    ['Date Closed', 13, (c) => date(c.dateClosed)],
    ['If Incomplete — Reason', 28, (c) => [c.reasonIncomplete, c.escalationFlag && c.escalationFlag !== 'NONE' ? 'Escalation: ' + (FLAGS[c.escalationFlag] || c.escalationFlag) : ''].filter(Boolean).join(' | ')],
    ['If Completed — Action Taken', 38, (c) => [c.actionTaken, real(c.addlIssues) && 'New On-Site Issue: ' + real(c.addlIssues), real(c.remark) && real(c.remark) !== 'All equipments working fine' ? 'Remark: ' + real(c.remark) : ''].filter(Boolean).join(' | ')],
    ['Materials / Spares Used', 30, (c) => [c.materialsUsed, real(c.missingMaterials) && 'Missing Materials: ' + real(c.missingMaterials)].filter(Boolean).join(' | ')],
    ['Visited By', 18, (c) => c.visitedBy || ''],
    ['Amount Spent (₹)', 12, (c) => num(c.ownCashSpent) || ''],
    ['Purchased Items', 24, (c) => c.ownCashReason || ''],
    ['District', 18, (c) => c.district || ''],
    ['Ticket Number', 13, (c) => c.ticketId || '']
  ];

  const STATUSES = ['Completed', 'In Progress', 'Not Started', 'Incomplete', 'Cancelled'];

  function count(calls, key) {
    const map = new Map();
    calls.forEach((c) => {
      const name = String(c[key] || '').trim() || 'Not entered';
      const row = map.get(name) || [name, 0, 0, 0, 0, 0, 0];
      row[1]++;
      const i = STATUSES.indexOf(c.status || 'Not Started');
      if (i !== -1) row[i + 2]++;
      map.set(name, row);
    });
    return [...map.values()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }

  function header(row) {
    row.eachCell((cell) => { cell.font = { bold: true, color: { argb: 'FFFFFFFF' } }; cell.fill = NAVY; cell.border = BORDER; cell.alignment = { vertical: 'middle', wrapText: true }; });
  }

  function build(ExcelJS, calls, opts) {
    const wb = new ExcelJS.Workbook();
    wb.creator = 'KS Smart Solutions';
    wb.created = new Date();

    const dash = wb.addWorksheet('Dashboard');
    [34, 12, 12, 12, 12, 12, 12].forEach((w, i) => { dash.getColumn(i + 1).width = w; });
    dash.addRow(['KS Smart Solutions - Field Call Report']).font = { bold: true, size: 14 };
    dash.addRow(['Generated ' + new Date().toLocaleString('en-IN') + (opts.who ? ' for ' + opts.who : '')]);
    dash.addRow([]);
    const by = (s) => calls.filter((c) => (c.status || 'Not Started') === s).length;
    const km = money(calls.reduce((a, c) => a + num(c.distanceKm), 0));
    const fuel = money(calls.reduce((a, c) => a + num(c.conveyanceCost), 0));
    const spent = money(calls.reduce((a, c) => a + num(c.ownCashSpent), 0));
    header(dash.addRow(['Summary', 'Value']));
    [['Total calls', calls.length], ...STATUSES.map((s) => [s, by(s)]),
      ['Completion rate (%)', calls.length ? Math.round((by('Completed') / calls.length) * 100) : 0],
      ['Distance (km)', km], ['Conveyance (₹)', fuel], ['Amount spent (₹)', spent], ['Fuel + spent (₹)', money(fuel + spent)]]
      .forEach((r) => dash.addRow(r).eachCell((cell) => { cell.border = BORDER; }));

    const table = (title, key) => {
      dash.addRow([]);
      header(dash.addRow([title, 'Total', ...STATUSES]));
      count(calls, key).forEach((r) => dash.addRow(r).eachCell((cell) => { cell.border = BORDER; }));
    };
    if (opts.byDistrict) table('District', 'district');
    table('Block', 'block');
    table('Category', 'category');

    const ws = wb.addWorksheet('Call Tracker', { views: [{ state: 'frozen', xSplit: 4, ySplit: 1 }] });
    ws.columns = COLUMNS.map(([name, width]) => ({ header: name, width }));
    header(ws.getRow(1));
    calls.forEach((c) => {
      const row = ws.addRow(COLUMNS.map(([, , value]) => value(c)));
      row.eachCell({ includeEmpty: true }, (cell) => { cell.border = BORDER; cell.alignment = { vertical: 'top', wrapText: true }; });
      [10, 15].forEach((i) => { row.getCell(i).numFmt = 'dd-mm-yyyy'; });
      // how the km was worked out (exact road / estimate / typed)
      if (c.distanceSource && opts.describeDistance) row.getCell(13).note = opts.describeDistance(c.distanceSource);
    });
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: Math.max(1, calls.length + 1), column: COLUMNS.length } };
    return wb;
  }

  const target = typeof window !== 'undefined' ? window : globalThis;
  target.excelReport = { build };
})();
