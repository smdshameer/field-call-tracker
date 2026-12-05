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
    ['closed', 'Closing date', 'Closed Date', 'closeddate closingdate closedon dateclosed resolveddate resolvedon'],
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

  const DISTRICTS = new Set(('ariyalur chengalpattu chennai coimbatore cuddalore dharmapuri dindigul erode kallakurichi kancheepuram kanchipuram kanniyakumari kanyakumari karur krishnagiri madurai mayiladuthurai nagapattinam namakkal nilgiris thenilgiris perambalur pudukkottai ramanathapuram ranipet salem sivaganga sivagangai tenkasi thanjavur theni thoothukkudi thoothukudi tiruchirappalli tirunelveli tirupathur tirupattur tiruppur tiruvallur tiruvannamalai tiruvarur vellore villupuram viluppuram virudhunagar').split(' '));
  const isDate = (v) => (typeof v === 'number' && v > 40000 && v < 60000) || /^\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}|^\d{4}-\d{2}-\d{2}/.test(String(v));

  // [field, test(cleaned heading, share of sample values passing a check, average length)] - the surest first
  const GUESSES = [
    ['udise', (h, share) => share((v) => /^33\d{9}$/.test(v)) >= 0.8],
    ['labid', (h, share) => share((v) => /_(HL|SC)\d*$/i.test(v)) >= 0.8],
    ['labtype', (h, share) => share((v) => /^(ht|sc|hl|hi-?tech.*|smart ?class.*)$/i.test(v)) >= 0.8],
    ['district', (h, share) => share((v) => DISTRICTS.has(v.toLowerCase().replace(/[^a-z]/g, ''))) >= 0.8],
    ['oem', (h, share) => /oem|make|brand|vendor|manufacturer/.test(h) || share((v) => /^(avo|ks ?smart|zebronics|acer|arche.*|cp-?plus|viewsonic|d-?link|hp|dell|lenovo|epson|benq)$/i.test(v)) >= 0.8],
    ['contact', (h, share) => share((v) => /^(\+?91[\s-]?)?[6-9]\d{9}$/.test(v)) >= 0.8],
    ['status', (h, share) => !/sla/.test(h) && share((v) => /^(new|open|closed|resolved|pending|completed|done|assigned|in ?progress|processing.*)$/i.test(v)) >= 0.8],
    ['sla', (h) => /sla|overdue|breach/.test(h)],
    ['closed', (h, share) => /clos|resolv|complet/.test(h) && share(isDate) >= 0.8],
    ['opened', (h, share) => /open|rais|log|creat|report|regist|date|received/.test(h) && !/clos|resolv|update|complet/.test(h) && share(isDate) >= 0.8],
    ['school', (h, share) => /school|campus|institution/.test(h) ? share((v) => /[a-z]{3}/i.test(v)) >= 0.8 : share((v) => /\b(pums|pups|ghs|ghss|gghss|school)\b/i.test(v)) >= 0.6],
    ['block', (h) => /block|taluk/.test(h)],
    ['engineer', (h) => /engineer|technician|attendedby|allottedto/.test(h)],
    ['ticket', (h, share, length, unique) => /ticket|refer|^ref|complaint(no|id|num)|callno|callid|srno|srnumber|incident/.test(h) && !/^s(l)?no$|date/.test(h) && unique >= 0.9 && share((v) => /\d/.test(v)) >= 0.8],
    ['issue', (h, share, length) => /fault|problem|complaint|issue|descri|detail|remark|nature/.test(h) && length >= 8 && share((v) => /[a-z]{3}/i.test(v)) >= 0.8],
  ];

  /** Fields for the columns whose headings are unfamiliar: {cleanedHeading: field}. Nothing known is moved. */
  const guess = (headers, rows) => {
    const taken = new Set(headers.map(auto).filter(Boolean));
    const free = headers.filter((h) => !auto(h) && !/pass|pwd|ipaddress/i.test(h));
    const samples = new Map(free.map((h) => [h, rows.slice(0, 200).map((r) => (r[h] === undefined ? '' : r[h])).filter((v) => String(v).trim() !== '').slice(0, 60)]));
    const out = {};
    for (const [field, test] of GUESSES) {
      if (taken.has(field)) continue;
      const found = free.find((h) => {
        const values = samples.get(h);
        if (!values.length || out[clean(h)]) return false;
        const share = (check) => values.filter((v) => check(typeof v === 'number' && check === isDate ? v : String(v).trim())).length / values.length;
        const length = values.reduce((n, v) => n + String(v).length, 0) / values.length;
        return test(clean(h), share, length, new Set(values.map(String)).size / values.length);
      });
      if (found) { out[clean(found)] = field; taken.add(field); }
    }
    // still no fault column: the one with the longest text
    if (!['issue', 'issuetype', 'equipment'].some((f) => taken.has(f))) {
      const long = free.filter((h) => !out[clean(h)]).map((h) => ({ h, n: samples.get(h).reduce((a, v) => a + String(v).length, 0) / (samples.get(h).length || 1) })).sort((a, b) => b.n - a.n)[0];
      if (long && long.n >= 20) out[clean(long.h)] = 'issue';
    }
    return out;
  };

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

  // what the tick list shows: [field it asks for, label, fields that count]
  const MAIN = [
    ['school', 'School', ['school', 'udise', 'labid']],
    ['issue', 'Fault', ['issue', 'issuetype', 'equipment']],
    ['ticket', 'Ticket number', ['ticket']],
    ['opened', 'Opening date', ['opened', 'age']],
    ['district', 'District', ['district']],
    ['labtype', 'Smart Class / Hi-Tech', ['labtype', 'labid']],
    ['oem', 'OEM', ['oem']],
  ];

  /**
   * Draws the sheet ticks and the tick list into `box`. sheets: [{name, headers, rows, use, guess}].
   * `changed()` is called after every choice. Headings and samples come from the file, so only textContent is used.
   */
  const render = (box, sheets, choices, changed) => {
    const wasOpen = box.querySelector('details') ? box.querySelector('details').open : false;
    box.replaceChildren();
    if (!sheets.length) { box.style.display = 'none'; return; }
    box.style.display = 'block';

    const used = sheets.filter((s) => s.use);
    const headers = [...new Set(used.flatMap((s) => s.headers))];
    const owner = (h) => used.find((s) => s.headers.includes(h));
    const matched = (h) => choice(h, { ...(owner(h).guess || {}), ...choices });
    const pick = (h, value) => {
      if (value === choice(h, owner(h).guess || {})) delete choices[clean(h)];
      else choices[clean(h)] = value;
      try { localStorage.setItem(STORE, JSON.stringify(choices)); } catch (e) {}
      changed();
    };
    const dropdown = (options, value, label) => {
      const select = el('select', 'flex:0 1 220px;max-width:100%;');
      select.className = 'form-control';
      select.setAttribute('aria-label', label);
      options.forEach(([v, text]) => { const o = el('option', '', text); o.value = v; select.append(o); });
      select.value = value;
      return select;
    };

    const panel = el('div', 'border:1px solid var(--border-color);border-radius:8px;padding:0.5rem 0.75rem;margin-top:0.75rem;');
    if (sheets.length > 1) {
      const which = el('div', 'margin-bottom:0.4rem;');
      sheets.forEach((s) => {
        if (!s.use && !s.unticked) return;
        const label = el('label', 'display:flex;gap:0.5rem;align-items:center;min-height:32px;');
        const tick = el('input');
        tick.type = 'checkbox'; tick.checked = s.use;
        tick.onchange = () => { s.use = tick.checked; s.unticked = true; changed(); };
        label.append(tick, el('span', '', 'Sheet: ' + s.name + ' (' + s.rows.length + ' rows)'));
        which.append(label);
      });
      panel.append(which);
    }

    panel.append(el('div', 'font-weight:700;margin:0.25rem 0;', 'Matched automatically'));
    MAIN.forEach(([field, label, counts]) => {
      const rank = (h) => { const i = byKey.get(matched(h)).known.indexOf(clean(h)); return i < 0 ? 999 : i; };
      // the column the importer reads first is the one to name (Description before Title)
      const from = headers.filter((h) => counts.includes(matched(h))).sort((a, b) => counts.indexOf(matched(a)) - counts.indexOf(matched(b)) || rank(a) - rank(b));
      const line = el('div', 'display:flex;flex-wrap:wrap;gap:0.3rem 0.6rem;align-items:center;min-height:30px;');
      if (from.length) {
        line.append(el('span', '', '✅ ' + label), el('span', 'color:var(--text-muted);overflow-wrap:anywhere;', '← ' + from[0]));
      } else {
        line.append(el('span', 'font-weight:700;color:#b45309;', '⚠️ ' + label + ' not found'));
        const select = dropdown([['', 'Choose a column, if there is one'], ...headers.map((h) => [h, h])], '', 'Column that holds ' + label);
        select.onchange = () => { if (select.value) pick(select.value, field); };
        line.append(select);
      }
      panel.append(line);
    });

    const details = el('details', 'margin-top:0.4rem;');
    details.open = wasOpen;
    details.append(el('summary', 'cursor:pointer;color:var(--text-muted);', 'Something wrong? Change a column'));
    headers.forEach((h) => {
      const line = el('div', 'display:flex;flex-wrap:wrap;gap:0.4rem 0.75rem;align-items:center;padding:0.4rem 0;border-top:1px solid var(--border-color);');
      const left = el('div', 'flex:1 1 180px;min-width:0;overflow-wrap:anywhere;');
      const sample = /pass|pwd/i.test(h) ? '' : owner(h).rows.map((r) => String(r[h] === undefined ? '' : r[h]).trim()).filter(Boolean).slice(0, 2).join(' · ');
      left.append(el('div', 'font-weight:700;', h), el('div', 'font-size:0.72rem;color:var(--text-muted);', sample.slice(0, 90)));
      const select = dropdown([['', 'Don\'t import'], ...FIELDS.map((f) => [f.key, f.label])], matched(h), 'What the column ' + h + ' holds');
      select.onchange = () => pick(h, select.value);
      line.append(left, select);
      details.append(line);
    });
    panel.append(details);
    box.append(panel);
  };

  window.columnMap = { FIELDS, auto, choice, guess, apply, missing, render, saved };
})();
