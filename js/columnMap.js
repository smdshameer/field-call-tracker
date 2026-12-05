/**
 * "Match columns" for Excel imports: each month's file can name its columns differently.
 * A column the app already knows keeps its heading, so it is read exactly as before. A choice the user makes renames the
 * column to the heading the importer knows (or removes it), and is remembered for next time in this browser.
 */
(function () {
  const STORE = 'KSSMART_COLUMN_MAP_V1';
  const clean = (h) => String(h || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  // [key, label, heading the importer reads, headings it already knows]
  const FIELDS = [
    ['school', 'School name', 'School Name', 'schoolname school nameofschool institution schoolnametamil'],
    ['udise', 'UDISE code', 'UDISE Code', 'udise udisecode udiseno code emis schoolid udisenumber'],
    ['district', 'District', 'District', 'district districtname'],
    ['block', 'Block', 'Block', 'block blockname taluk'],
    ['ticket', 'Ticket number', 'Ticket ID', 'ticketid ticketno complaintno id'],
    ['issue', 'Fault description', 'Description', 'issue issuedescription problem problemdescription complaint complaintdescription description remarks remark title details actiontaken summary reason calldescription ticketdescription'],
    ['issuetype', 'Type of issue', 'Type of Issue', 'typeofissue reportedissue'],
    ['equipment', 'Equipment', 'Equipment', 'equipment asset'],
    ['opened', 'Opening date', 'Opening Date', 'ticketraisedon opened openedon opendate openeddate openingdate date createddate ticketdate raisedon createdat dateraised raiseddate datetime calldate'],
    ['age', 'Age in days', 'Age in days', 'ageindays age agedays ticketage days duration'],
    ['closed', 'Closing date', 'Closed Date', 'closeddate closedon dateclosed resolveddate resolvedon'],
    ['status', 'Status', 'Status', 'status callstatus ticketstatus labstatus'],
    ['sla', 'SLA exceeded', 'SLA Exceeded', 'slaexceeded slastatus'],
    ['labtype', 'Lab type (Smart / Hi-Tech)', 'Lab Type', 'schooltype labtype'],
    ['labid', 'Lab ID or code', 'Lab ID', 'labid lab labcode'],
    ['oem', 'OEM', 'OEM', 'oem nameoftheoem oemname'],
    ['category', 'Category', 'Category', 'category callcategory ticketcategory categorytype'],
    ['criticality', 'Criticality', 'Criticality', 'criticality'],
    ['contact', 'Contact number', 'Contact No', 'contact contactno phone mobile mobileno phonenumber'],
    ['engineer', 'Field engineer', 'Engineer Name', 'visitedby engineername fieldengineer technician engineer assignedto'],
    ['zone', 'Zone', 'Zone', 'zone 611001zone cityzone'],
  ].map(([key, label, heading, known]) => ({ key, label, heading, known: known.split(' ') }));
  const byKey = new Map(FIELDS.map((f) => [f.key, f]));

  /** The field a heading is read as without any help, or ''. */
  const auto = (header) => {
    const f = FIELDS.find((x) => x.known.includes(clean(header)));
    return f ? f.key : '';
  };

  const saved = () => { try { return JSON.parse(localStorage.getItem(STORE) || '{}'); } catch (e) { return {}; } };

  /** choices: {cleanedHeading: fieldKey or ''} - only what the user changed. */
  const choice = (header, choices) => (Object.prototype.hasOwnProperty.call(choices, clean(header)) ? choices[clean(header)] : auto(header));

  const apply = (rows, headers, choices) => {
    const changed = headers.filter((h) => choice(h, choices) !== auto(h));
    if (!changed.length) return rows;
    const claimed = new Set(changed.map((h) => choice(h, choices)).filter(Boolean));
    return rows.map((row) => {
      const out = {};
      for (const [h, v] of Object.entries(row)) {
        if (!changed.includes(h) && !claimed.has(auto(h))) { out[h] = v; continue; }
        if (!changed.includes(h)) continue;   // another column was chosen for this field
        const f = byKey.get(choice(h, choices));
        if (!f) continue;   // "Don't import"
        // two columns chosen for one field: the first that has something in it wins
        if (out[f.heading] === undefined || String(out[f.heading]).trim() === '') out[f.heading] = v;
      }
      return out;
    });
  };

  const missing = (headers, choices) => {
    const have = new Set(headers.map((h) => choice(h, choices)));
    const gaps = [];
    if (!have.has('school') && !have.has('udise') && !have.has('labid')) gaps.push('School name or UDISE code');
    if (!have.has('issue') && !have.has('issuetype') && !have.has('equipment')) gaps.push('Fault description');
    if (!have.has('ticket')) gaps.push('Ticket number (without it, next month\'s file can make duplicates)');
    if (!have.has('opened') && !have.has('age')) gaps.push('Opening date');
    if (!have.has('labtype') && !have.has('labid')) gaps.push('Lab type');
    if (!have.has('oem')) gaps.push('OEM');
    return gaps;
  };

  const el = (tag, style, text) => {
    const n = document.createElement(tag);
    if (style) n.style.cssText = style;
    if (text !== undefined) n.textContent = text;
    return n;
  };

  /**
   * Draws the sheet ticks and the column list into `box`. sheets: [{name, headers, rows, use}].
   * `changed()` is called after every choice. Headings and samples come from the file, so only textContent is used.
   */
  const render = (box, sheets, choices, changed) => {
    const wasOpen = box.querySelector('details') ? box.querySelector('details').open : null;
    box.replaceChildren();
    if (!sheets.length) { box.style.display = 'none'; return; }
    box.style.display = 'block';

    const used = sheets.filter((s) => s.use);
    const headers = [...new Set(used.flatMap((s) => s.headers))];
    const gaps = used.length ? missing(headers, choices) : [];

    const details = el('details', 'border:1px solid var(--border-color);border-radius:8px;padding:0.5rem 0.75rem;margin-top:0.75rem;');
    details.open = wasOpen === null ? gaps.length > 0 : wasOpen;
    const read = headers.filter((h) => choice(h, choices)).length;
    details.append(el('summary', 'cursor:pointer;font-weight:700;', 'Match columns: ' + read + ' of ' + headers.length + ' will be read. Check or change'));

    if (sheets.length > 1) {
      details.append(el('div', 'font-weight:700;margin:0.5rem 0 0.25rem;', 'Sheets to import'));
      sheets.forEach((s) => {
        const label = el('label', 'display:flex;gap:0.5rem;align-items:center;min-height:32px;');
        const tick = el('input');
        tick.type = 'checkbox'; tick.checked = s.use;
        tick.onchange = () => { s.use = tick.checked; changed(); };
        label.append(tick, el('span', '', s.name + ' (' + s.rows.length + ' rows)'));
        details.append(label);
      });
    }
    if (gaps.length) details.append(el('div', 'color:#b45309;font-weight:700;margin:0.5rem 0;', '⚠️ Not found: ' + gaps.join('; ')));

    headers.forEach((h) => {
      const line = el('div', 'display:flex;flex-wrap:wrap;gap:0.4rem 0.75rem;align-items:center;padding:0.4rem 0;border-top:1px solid var(--border-color);');
      const left = el('div', 'flex:1 1 180px;min-width:0;overflow-wrap:anywhere;');
      const owner = used.find((s) => s.headers.includes(h));
      const sample = /pass|pwd/i.test(h) ? '' : owner.rows.map((r) => String(r[h] === undefined ? '' : r[h]).trim()).filter(Boolean).slice(0, 2).join(' · ');
      left.append(el('div', 'font-weight:700;', h), el('div', 'font-size:0.72rem;color:var(--text-muted);', sample.slice(0, 90)));
      const select = el('select', 'flex:0 1 220px;max-width:100%;');
      select.className = 'form-control';
      select.setAttribute('aria-label', 'What the column ' + h + ' holds');
      [['', 'Don\'t import'], ...FIELDS.map((f) => [f.key, f.label])].forEach(([value, text]) => {
        const o = el('option', '', text);
        o.value = value;
        select.append(o);
      });
      select.value = choice(h, choices);
      select.onchange = () => {
        if (select.value === auto(h)) delete choices[clean(h)];
        else choices[clean(h)] = select.value;
        try { localStorage.setItem(STORE, JSON.stringify(choices)); } catch (e) {}
        changed();
      };
      line.append(left, select);
      details.append(line);
    });
    box.append(details);
  };

  window.columnMap = { FIELDS, auto, choice, apply, missing, render, saved };
})();
