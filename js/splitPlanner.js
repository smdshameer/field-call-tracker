/**
 * Suggested split of a shared district's open tickets between the engineers who cover it.
 * Pure function (no DOM, no network) so it can be tested: tests/split.test.mjs.
 *
 * suggestSplit({ tickets: [{id, lat, lng}], engineers: [{id, name, homeGps}], load: {engineerId: openTicketsElsewhere} })
 *   -> { assign: {ticketId: engineerId}, mode: 'distance' | 'load', skipped: [names with no usable base], counts: {engineerId: n}, km: {ticketId: km} }
 *
 * distance mode: every ticket goes to the engineer with the nearest saved base. With balance !== false the busiest engineers then
 *   hand tickets over (the ones that cost the least extra distance) until nobody is above a fair share; balance: false = purely nearest.
 * load mode (fewer than two engineers have a base): tickets are dealt to whoever has the fewest open tickets.
 */
(function (root) {
  function parseGps(s) {
    const m = String(s || '').match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
    return m ? { lat: parseFloat(m[1]), lng: parseFloat(m[2]) } : null;
  }
  function km(a, b) {
    const R = 6371, rad = (x) => x * Math.PI / 180;
    const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  const hasPoint = (t) => typeof t.lat === 'number' && typeof t.lng === 'number' && isFinite(t.lat) && isFinite(t.lng);

  function suggestSplit(opts) {
    const tickets = (opts && opts.tickets) || [];
    const engineers = (opts && opts.engineers) || [];
    const load0 = (opts && opts.load) || {};
    const assign = {}, kmOf = {}, counts = {};
    engineers.forEach((e) => { counts[e.id] = 0; });
    if (!engineers.length || !tickets.length) return { assign, mode: 'load', skipped: [], counts, km: kmOf };

    const bases = new Map();
    engineers.forEach((e) => { const b = parseGps(e.homeGps); if (b) bases.set(e.id, b); });
    const skipped = engineers.filter((e) => !bases.has(e.id)).map((e) => e.name);
    const load = {};
    engineers.forEach((e) => { load[e.id] = load0[e.id] || 0; });
    // Fair level: fill the least-loaded engineers up to a common level L so that the new tickets exactly fit (water-filling).
    // Someone already above L takes no more; everyone else may go one above L to keep tickets with the nearest engineer.
    const loads = engineers.map((e) => load[e.id]).sort((a, b) => a - b);
    let level = loads[0] + tickets.length, left = tickets.length;
    for (let i = 0; i < loads.length; i++) {
      const next = i + 1 < loads.length ? loads[i + 1] : Infinity;
      if (loads[i] + left / (i + 1) <= next || next === Infinity) { level = loads[i] + left / (i + 1); break; }
      left -= (next - loads[i]) * (i + 1);
      loads[i + 1] = next;
    }
    const capOf = (e) => (load0[e.id] || 0) >= level ? (load0[e.id] || 0) : Math.ceil(level) + 1;

    const leastLoaded = (list) => list.slice().sort((a, b) => load[a.id] - load[b.id] || a.name.localeCompare(b.name))[0];
    const give = (t, e) => { assign[t.id] = e.id; load[e.id]++; counts[e.id]++; };

    if (bases.size < 2) {   // no distances to work with: deal out by load
      tickets.forEach((t) => give(t, leastLoaded(engineers)));
      return { assign, mode: 'load', skipped, counts, km: kmOf };
    }

    const usable = engineers.filter((e) => bases.has(e.id));
    const placed = tickets.filter(hasPoint), loose = tickets.filter((t) => !hasPoint(t));
    const dist = (t, e) => km({ lat: t.lat, lng: t.lng }, bases.get(e.id));
    placed.forEach((t) => {
      let best = usable[0], bd = Infinity;
      usable.forEach((e) => { const d = dist(t, e); if (d < bd) { bd = d; best = e; } });
      give(t, best); kmOf[t.id] = Math.round(bd * 10) / 10;
    });
    // hand over from the busiest engineers, cheapest extra distance first (skipped when balance is false: purely nearest)
    const rounds = opts && opts.balance === false ? 0 : placed.length * 2;
    for (let guard = 0; guard < rounds; guard++) {
      const over = usable.filter((e) => load[e.id] > capOf(e)).sort((a, b) => (load[b.id] - capOf(b)) - (load[a.id] - capOf(a)))[0];
      if (!over) break;
      let move = null;
      placed.filter((t) => assign[t.id] === over.id).forEach((t) => {
        usable.filter((e) => e !== over && load[e.id] < capOf(e)).forEach((e) => {
          const extra = dist(t, e) - dist(t, over);
          if (!move || extra < move.extra) move = { t, e, extra };
        });
      });
      if (!move) break;
      load[over.id]--; counts[over.id]--;
      give(move.t, move.e); kmOf[move.t.id] = Math.round(dist(move.t, move.e) * 10) / 10;
    }
    loose.forEach((t) => give(t, leastLoaded(usable)));   // no school GPS: whoever has the fewest
    return { assign, mode: 'distance', skipped, counts, km: kmOf };
  }

  root.splitPlanner = { suggestSplit, parseGps, km };
})(typeof window !== 'undefined' ? window : globalThis);
