/**
 * Tidies the free text schools type into the helpdesk, for the ticket list only (the stored text is never changed):
 * the fault without the repeated school name, UDISE code and phone numbers, and the numbers on their own.
 */
(function () {
  // a mobile number, but not part of a UDISE code or a serial number
  const PHONE = /(?<![A-Za-z0-9])(?:\+?91[\s-]?)?([6-9]\d{4}[\s-]?\d{5})(?![A-Za-z0-9])/g;
  // the words schools put in front of a number: "HM PH.NO :", "ALTERNATIVE CONTACT NO:", "AI Phone no -"
  const LABEL = /(?:\b(?:h\.?\s?m|a\.?\s?i|head\s?master|alternat(?:iv)?e|alt|mobile|cell|phone|ph|contact|whats\s?app)\b\.?[\s.]*)*(?:\b(?:number|num|no)\b)?[\s.:=#-]*$/i;
  const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const who = (label) => /h\.?\s?m|head/i.test(label) ? 'HM' : /\ba\.?\s?i\b/i.test(label) ? 'AI' : /alt/i.test(label) ? 'Alternate' : 'School';

  window.parseTicketText = function (text, schoolName) {
    let rest = String(text || '').replace(/Â(?=[\s ]|$)/g, '').replace(/ /g, ' ');
    rest = rest.replace(/^\s*(?:CCC\s+)?Ticket\s*#\d+\s*:\s*/i, '');

    const phones = [];
    let out = '', from = 0, m;
    PHONE.lastIndex = 0;
    while ((m = PHONE.exec(rest))) {
      const before = rest.slice(from, m.index);
      const label = (before.match(LABEL) || [''])[0];
      const number = m[1].replace(/\D/g, '');
      if (!phones.some((p) => p.number === number)) phones.push({ who: who(label), number });
      out += before.slice(0, before.length - label.length) + ' ';
      from = m.index + m[0].length;
    }
    rest = out + rest.slice(from);

    rest = rest.replace(/\bu[\s-]?dise\s*(?:code|number|no)?\s*[.:=#-]*\s*33\d{9}\b/gi, ' ').replace(/\b33\d{9}\b/g, ' ');
    const name = String(schoolName || '').trim();
    if (name.length > 4) {
      const pattern = name.split(/[\s,.-]+/).filter(Boolean).map(esc).join('[\\s,.-]*');
      rest = rest.replace(new RegExp('(?:\\bschool\\s*(?:name)?\\s*[.:=-]+\\s*)?' + pattern, 'gi'), ' ');
    }
    rest = rest.replace(/\bschool\s*name\s*[:=-]+\s*(?=$|\s{2,})/gi, ' ')
      .replace(/\b(?:problem|issue|complaint)\s*[:=-]+/gi, ' ')
      .replace(/\s+/g, ' ')
      .replace(/^[\s,;:.|/=-]+|[\s,;:|/=-]+$/g, '')
      .trim();
    return { fault: rest, phones };
  };
})();
