// Chart studies drawn on the overlay (not as series): trading sessions and SMC structure.

// ---------------------------------------------------------------- sessions
// Forex-convention sessions in each market's own time zone, so DST is handled.
export const SESSIONS = [
  { name: 'Tokyo', zone: 'Asia/Tokyo', start: [9, 0], end: [18, 0], color: '#4fa3ff' },
  { name: 'London', zone: 'Europe/London', start: [8, 0], end: [17, 0], color: '#b48cff' },
  { name: 'New York', zone: 'America/New_York', start: [8, 0], end: [17, 0], color: '#ff8a4c' },
];

const fmtCache = {};
function zoneOffsetMin(zone, ms) {
  const f = (fmtCache[zone] ||= new Intl.DateTimeFormat('en-US', {
    timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  }));
  const p = Object.fromEntries(f.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  const asUTC = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second);
  return Math.round((asUTC - ms) / 60000);
}

function zonedToUtc(zone, y, m, d, hh, mm) {
  const guess = Date.UTC(y, m, d, hh, mm);
  const off = zoneOffsetMin(zone, guess);
  let utc = guess - off * 60000;
  const off2 = zoneOffsetMin(zone, utc);
  if (off2 !== off) utc = guess - off2 * 60000;
  return utc;
}

// bars[].time is chart time (UTC seconds + shift). Returns boxes in bar-index space.
export function sessionBoxes(bars, shift) {
  const n = bars.length;
  if (n < 2) return [];
  const utc = (i) => (bars[i].time - shift) * 1000;
  const lowerBound = (ms) => {
    let lo = 0, hi = n;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (utc(mid) < ms) lo = mid + 1; else hi = mid; }
    return lo;
  };
  const first = utc(0), last = utc(n - 1);
  const DAY = 86400000;
  const boxes = [];
  for (let day = Math.floor(first / DAY) * DAY - DAY; day <= last + DAY; day += DAY) {
    const dt = new Date(day);
    const [y, m, d] = [dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate()];
    for (const s of SESSIONS) {
      const s0 = zonedToUtc(s.zone, y, m, d, ...s.start);
      const s1 = zonedToUtc(s.zone, y, m, d, ...s.end);
      if (s1 <= first || s0 > last) continue;
      const i0 = lowerBound(s0), i1 = lowerBound(s1) - 1;
      if (i1 < i0) continue;
      let high = -Infinity, low = Infinity;
      for (let i = i0; i <= i1; i++) { high = Math.max(high, bars[i].high); low = Math.min(low, bars[i].low); }
      boxes.push({ name: s.name, color: s.color, i0, i1, high, low });
    }
  }
  return boxes;
}

// ---------------------------------------------------------------- SMC
// Swing pivots (len bars each side) define structure. A close beyond the last
// swing is a break of structure: BOS if it continues the trend, CHoCH if it flips it.
// The order block is the extreme candle of the leg that caused the break; it is
// mitigated once price closes back through it.
export function smcStructure(bars, len = 5) {
  const n = bars.length;
  const obs = [];
  const structure = [];
  let sh = null, sl = null, trend = 0;
  for (let t = 0; t < n; t++) {
    const p = t - len;
    if (p >= len) {
      let isHigh = true, isLow = true;
      for (let k = p - len; k <= p + len; k++) {
        if (k === p) continue;
        if (bars[k].high >= bars[p].high) isHigh = false;
        if (bars[k].low <= bars[p].low) isLow = false;
      }
      if (isHigh) sh = { i: p, price: bars[p].high, broken: false };
      if (isLow) sl = { i: p, price: bars[p].low, broken: false };
    }
    const c = bars[t].close;
    for (const ob of obs) {
      if (ob.i1 == null && (ob.bull ? c < ob.bottom : c > ob.top)) ob.i1 = t;
    }
    if (sh && !sh.broken && c > sh.price) {
      sh.broken = true;
      structure.push({ bull: true, price: sh.price, i0: sh.i, i1: t, kind: trend === -1 ? 'CHoCH' : 'BOS' });
      trend = 1;
      let best = -1;
      for (let k = sh.i; k < t; k++) if (best < 0 || bars[k].low < bars[best].low) best = k;
      if (best >= 0) obs.push({ bull: true, top: bars[best].high, bottom: bars[best].low, i0: best, i1: null });
    }
    if (sl && !sl.broken && c < sl.price) {
      sl.broken = true;
      structure.push({ bull: false, price: sl.price, i0: sl.i, i1: t, kind: trend === 1 ? 'CHoCH' : 'BOS' });
      trend = -1;
      let best = -1;
      for (let k = sl.i; k < t; k++) if (best < 0 || bars[k].high > bars[best].high) best = k;
      if (best >= 0) obs.push({ bull: false, top: bars[best].high, bottom: bars[best].low, i0: best, i1: null });
    }
  }
  const pick = (bull, active, max) => obs.filter((o) => o.bull === bull && (o.i1 == null) === active).slice(-max);
  return {
    obs: [...pick(true, false, 1), ...pick(false, false, 1), ...pick(true, true, 3), ...pick(false, true, 3)],
    structure: structure.slice(-6),
  };
}

// Average true range, used to size a new long/short position.
export function atr(bars, period = 14) {
  const n = bars.length;
  if (n < 2) return bars[0] ? bars[0].high - bars[0].low : 0;
  let sum = 0, count = 0;
  for (let i = Math.max(1, n - period); i < n; i++) {
    const b = bars[i], pc = bars[i - 1].close;
    sum += Math.max(b.high - b.low, Math.abs(b.high - pc), Math.abs(b.low - pc));
    count++;
  }
  return sum / count;
}
