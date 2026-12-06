// Drawing tools and chart studies rendered into an SVG overlay above pane 0.
// Points are stored as {time, price} so drawings survive zoom, scroll and reloads.
// In crosshair mode, every drawing exposes handles that can be dragged (mouse or touch).

import { atr } from './studies.js';

const TWO_POINT = new Set(['trend', 'ray', 'rect', 'fib', 'measure']);
const ONE_POINT = new Set(['hline', 'vline', 'long', 'short']);
const FIB_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export class Drawings {
  constructor(opts) {
    Object.assign(this, opts); // chart, svg, getSeries, getBars, getIntervalSec, formatPrice, getRisk, onChange, onToolChange, onEditPosition
    this.items = [];
    this.tool = 'cursor';
    this.pending = null;
    this.drag = null;
    this.studies = { sessions: null, smc: null };
    this.dirty = true;

    const { chart, svg } = this;
    svg.classList.add('editing');
    chart.subscribeClick((p) => this.handleClick(p));
    chart.subscribeCrosshairMove((p) => { this.handleMove(p); this.invalidate(); });
    chart.timeScale().subscribeVisibleLogicalRangeChange(() => this.invalidate());
    new ResizeObserver(() => this.invalidate()).observe(svg);

    svg.addEventListener('click', (e) => {
      const g = e.target.closest('[data-id]');
      if (!g) return;
      if (this.tool === 'eraser') {
        this.items = this.items.filter((d) => d.id !== g.dataset.id);
        this.changed();
      }
    });
    svg.addEventListener('pointerdown', (e) => this.startDrag(e));

    const loop = () => {
      if (this.dirty) { this.dirty = false; this.render(); }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  invalidate() { this.dirty = true; }
  changed() { this.invalidate(); this.onChange?.(this.items); }

  setItems(items) { this.items = items ?? []; this.pending = null; this.invalidate(); }
  setStudies(studies) { this.studies = studies; this.invalidate(); }
  clear() { this.items = []; this.pending = null; this.changed(); }
  update(id, patch) {
    const d = this.items.find((x) => x.id === id);
    if (d) { Object.assign(d, patch); this.changed(); }
  }
  remove(id) { this.items = this.items.filter((x) => x.id !== id); this.changed(); }

  setTool(tool) {
    this.tool = tool;
    this.pending = null;
    this.svg.classList.toggle('erasing', tool === 'eraser');
    this.svg.classList.toggle('editing', tool === 'cursor');
    this.onToolChange?.(tool);
    this.invalidate();
  }

  // ---- coordinate conversion ---------------------------------------------
  timeToLogical(time) {
    const b = this.getBars();
    const iv = this.getIntervalSec();
    if (!b.length) return null;
    const last = b.length - 1;
    if (time <= b[0].time) return (time - b[0].time) / iv;
    if (time >= b[last].time) return last + (time - b[last].time) / iv;
    let lo = 0, hi = last;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (b[mid].time <= time) lo = mid; else hi = mid;
    }
    return lo + (time - b[lo].time) / (b[hi].time - b[lo].time);
  }

  logicalToTime(l) {
    const b = this.getBars();
    const iv = this.getIntervalSec();
    const last = b.length - 1;
    if (l <= 0) return b[0].time + l * iv;
    if (l >= last) return b[last].time + (l - last) * iv;
    const i = Math.floor(l);
    return b[i].time + (l - i) * (b[i + 1].time - b[i].time);
  }

  // lightweight-charts only maps whole logical indexes (fractions return 0), so interpolate.
  lx(l) {
    const ts = this.chart.timeScale();
    const f = Math.floor(l);
    const c0 = ts.logicalToCoordinate(f);
    if (l === f || c0 == null) return c0;
    const c1 = ts.logicalToCoordinate(f + 1);
    return c1 == null ? c0 : c0 + (l - f) * (c1 - c0);
  }

  xOf(time) {
    const l = this.timeToLogical(time);
    return l == null ? null : this.lx(l);
  }
  yOf(price) { return this.getSeries().priceToCoordinate(price); }

  toXY(pt) {
    const x = this.xOf(pt.time), y = this.yOf(pt.price);
    return x == null || y == null ? null : { x, y };
  }

  fromXY(x, y) {
    const l = this.chart.timeScale().coordinateToLogical(x);
    const price = this.getSeries().coordinateToPrice(y);
    if (l == null || price == null) return null;
    return { time: this.logicalToTime(l), price };
  }

  fromParam(p) {
    if (!p.point || (p.paneIndex ?? 0) !== 0 || !this.getBars().length) return null;
    return this.fromXY(p.point.x, p.point.y);
  }

  // ---- placing -------------------------------------------------------------
  handleClick(p) {
    if (this.tool === 'cursor') { this.deselect(); return; }
    if (this.tool === 'eraser') return;
    const pt = this.fromParam(p);
    if (!pt) return;
    if (ONE_POINT.has(this.tool)) {
      this.items.push(this.tool === 'long' || this.tool === 'short' ? this.newPosition(this.tool, pt) : { id: crypto.randomUUID(), type: this.tool, a: pt });
      this.changed();
      this.setTool('cursor');
    } else if (TWO_POINT.has(this.tool)) {
      if (!this.pending) {
        this.pending = { id: 'pending', type: this.tool, a: pt, b: pt };
      } else {
        this.items.push({ ...this.pending, id: crypto.randomUUID(), b: pt });
        this.pending = null;
        this.changed();
        this.setTool('cursor');
      }
    }
    this.invalidate();
  }

  // A new position risks 1.5 ATR for a 2R target, spanning 24 bars.
  newPosition(type, pt) {
    const bars = this.getBars();
    const risk = atr(bars) * 1.5 || pt.price * 0.01;
    const dir = type === 'long' ? 1 : -1;
    return {
      id: crypto.randomUUID(), type,
      a: pt,
      b: { time: pt.time + 24 * this.getIntervalSec(), price: pt.price },
      tp: pt.price + dir * risk * 2,
      sl: pt.price - dir * risk,
    };
  }

  handleMove(p) {
    if (!this.pending) return;
    const pt = this.fromParam(p);
    if (pt) this.pending.b = pt;
  }

  cancel() {
    if (this.pending) { this.pending = null; this.invalidate(); return true; }
    if (this.tool !== 'cursor') { this.setTool('cursor'); return true; }
    return false;
  }

  // ---- dragging handles ------------------------------------------------------
  startDrag(e) {
    if (this.tool !== 'cursor') return;
    const delEl = e.target.closest('[data-del]');
    if (delEl) {
      e.preventDefault();
      e.stopPropagation();
      this.remove(delEl.dataset.del);
      this.selected = null;
      return;
    }
    const editEl = e.target.closest('[data-edit]');
    if (editEl) {
      e.preventDefault();
      this.selected = editEl.dataset.edit;
      const d = this.items.find((x) => x.id === editEl.dataset.edit);
      if (d) this.onEditPosition?.(d);
      this.invalidate();
      return;
    }
    const h = e.target.closest('[data-pt]');
    if (!h) return;
    e.preventDefault();
    e.stopPropagation();
    // Pressing on a drawing selects it (shows the delete button); dragging moves it.
    this.selected = h.dataset.id;
    this.invalidate();
    const rect = this.svg.getBoundingClientRect();
    const orig = this.items.find((x) => x.id === h.dataset.id);
    this.drag = { id: h.dataset.id, pt: h.dataset.pt, start: this.fromXY(e.clientX - rect.left, e.clientY - rect.top), orig: orig && JSON.parse(JSON.stringify(orig)) };
    const move = (ev) => {
      const d = this.items.find((x) => x.id === this.drag?.id);
      const pos = this.fromXY(ev.clientX - rect.left, ev.clientY - rect.top);
      if (!d || !pos) return;
      const k = this.drag.pt;
      if (k === 'move') {
        const o = this.drag.orig, s0 = this.drag.start;
        if (!o || !s0) return;
        const dt = pos.time - s0.time, dp = pos.price - s0.price;
        for (const key of ['a', 'b']) if (o[key]) d[key] = { time: o[key].time + dt, price: o[key].price + dp };
        if (o.tp != null) { d.tp = o.tp + dp; d.sl = o.sl + dp; }
      } else if (k === 'tp' || k === 'sl') d[k] = pos.price;
      else if ((d.type === 'long' || d.type === 'short') && k === 'b') d.b = { time: Math.max(pos.time, d.a.time + this.getIntervalSec()), price: d.a.price };
      else d[k] = pos;
      this.invalidate();
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      this.drag = null;
      this.changed();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  }

  // ---- rendering -----------------------------------------------------------
  render() {
    const series = this.getSeries();
    if (!series || !this.getBars().length) { this.svg.innerHTML = ''; return; }
    const w = this.chart.timeScale().width();
    const h = this.chart.panes()[0]?.getHeight() ?? 0;
    const parts = [`<defs><clipPath id="zv-clip"><rect x="0" y="0" width="${w}" height="${h}"/></clipPath></defs><g clip-path="url(#zv-clip)">`];
    parts.push(this.renderSessions(), this.renderSmc(w));
    for (const d of [...this.items, ...(this.pending ? [this.pending] : [])]) {
      this.cur = d;
      const svg = this.shape(d, w, h);
      if (svg) parts.push(`<g class="dw${d.id === 'pending' ? ' pending' : ''}${d.id === this.selected ? ' selected' : ''}" data-id="${d.id}">${svg}</g>`);
    }
    parts.push('</g>');
    this.svg.innerHTML = parts.join('');
    this.renderDeleteButton(w, h);
  }

  // Floating delete button next to the selected drawing.
  renderDeleteButton(w, h) {
    if (!this.selected || this.tool !== 'cursor') return;
    const g = this.svg.querySelector('.dw.selected');
    if (!g) { if (!this.items.some((d) => d.id === this.selected)) this.selected = null; return; }
    const shapes = [...g.querySelectorAll('.dw-line, .dw-rect, .dw-fib, .dw-measure, .pos-zone, .dw-handle')];
    if (!shapes.length) return;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity;
    for (const s of shapes) {
      const b = s.getBBox();
      x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.width);
    }
    const cx = Math.max(16, Math.min(x1 + 16, w - 90));
    const cy = Math.max(16, Math.min(y0 - 16, h - 16));
    this.svg.insertAdjacentHTML('beforeend',
      `<g class="dw-del" data-del="${this.selected}" transform="translate(${cx} ${cy})"><title>Delete drawing (Del)</title>` +
      '<circle r="13"/><path d="M-4.5 -4.5 4.5 4.5M4.5 -4.5 -4.5 4.5"/></g>');
  }

  deselect() {
    if (this.selected) { this.selected = null; this.invalidate(); }
  }

  deleteSelected() {
    if (!this.selected) return false;
    this.remove(this.selected);
    this.selected = null;
    return true;
  }

  label(x, y, text, anchor = 'start', cls = '') {
    return `<text class="dw-label ${cls}" x="${x}" y="${y}" text-anchor="${anchor}">${esc(text)}</text>`;
  }

  handle(d, pt, x, y) {
    if (d.id === 'pending') return '';
    return `<circle class="dw-handle" cx="${x}" cy="${y}" r="4"/><circle class="dw-grab" data-id="${d.id}" data-pt="${pt}" cx="${x}" cy="${y}" r="12"/>`;
  }

  line(x1, y1, x2, y2, cls = 'dw-line') {
    const grab = this.cur && this.cur.id !== 'pending' ? ` data-id="${this.cur.id}" data-pt="move"` : '';
    return `<line class="dw-hit"${grab} x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/><line class="${cls}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
  }

  // Index-space helpers for studies.
  ix(i) { return this.lx(i); }

  renderSessions() {
    const boxes = this.studies.sessions;
    if (!boxes?.length) return '';
    const range = this.chart.timeScale().getVisibleLogicalRange();
    return boxes.filter((b) => !range || (b.i1 >= range.from - 1 && b.i0 <= range.to + 1)).map((b) => {
      const x0 = this.ix(b.i0 - 0.5), x1 = this.ix(b.i1 + 0.5);
      const y0 = this.yOf(b.high), y1 = this.yOf(b.low);
      if (x0 == null || x1 == null || y0 == null || y1 == null) return '';
      return `<rect class="st-session" x="${x0}" y="${y0}" width="${Math.max(1, x1 - x0)}" height="${Math.max(1, y1 - y0)}" style="--c:${b.color}"/>` +
        (x1 - x0 > 34 ? `<text class="st-label" x="${x0 + 3}" y="${y0 - 4}" style="fill:${b.color}">${b.name}</text>` : '');
    }).join('');
  }

  renderSmc(w) {
    const s = this.studies.smc;
    if (!s) return '';
    const out = [];
    for (const ob of s.obs) {
      const x0 = this.ix(ob.i0 - 0.5);
      const x1 = ob.i1 == null ? w : this.ix(ob.i1);
      const y0 = this.yOf(ob.top), y1 = this.yOf(ob.bottom);
      if (x0 == null || x1 == null || y0 == null || y1 == null) continue;
      const cls = `st-ob ${ob.bull ? 'bull' : 'bear'}${ob.i1 == null ? '' : ' done'}`;
      out.push(`<rect class="${cls}" x="${x0}" y="${y0}" width="${Math.max(1, x1 - x0)}" height="${Math.max(1, y1 - y0)}"/>`);
      if (ob.i1 == null) out.push(`<text class="st-label ${ob.bull ? 'bull' : 'bear'}" x="${w - 6}" y="${(y0 + y1) / 2 + 4}" text-anchor="end">${ob.bull ? 'Bull OB' : 'Bear OB'}</text>`);
    }
    for (const st of s.structure) {
      const x0 = this.ix(st.i0), x1 = this.ix(st.i1), y = this.yOf(st.price);
      if (x0 == null || x1 == null || y == null) continue;
      const cls = st.bull ? 'bull' : 'bear';
      out.push(`<line class="st-bos ${cls}" x1="${x0}" y1="${y}" x2="${x1}" y2="${y}"/>`,
        `<text class="st-label ${cls}" x="${(x0 + x1) / 2}" y="${st.bull ? y - 4 : y + 12}" text-anchor="middle">${st.kind}</text>`);
    }
    return out.join('');
  }

  // Walk the bars after entry to see whether the target or stop was hit first.
  positionStatus(d) {
    const bars = this.getBars();
    const long = d.type === 'long';
    const start = Math.max(0, Math.ceil(this.timeToLogical(d.a.time) ?? 0));
    const end = Math.min(bars.length - 1, Math.floor(this.timeToLogical(d.b.time) ?? 0));
    for (let i = start; i <= end; i++) {
      const b = bars[i];
      if (long ? b.low <= d.sl : b.high >= d.sl) return { state: 'stop', price: d.sl };
      if (long ? b.high >= d.tp : b.low <= d.tp) return { state: 'target', price: d.tp };
    }
    if (start > bars.length - 1) return { state: 'pending' };
    return { state: 'open', price: bars[Math.min(end, bars.length - 1)].close };
  }

  shapePosition(d) {
    const fp = this.formatPrice;
    const long = d.type === 'long';
    const xa = this.xOf(d.a.time), xb = this.xOf(d.b.time);
    const ye = this.yOf(d.a.price), yt = this.yOf(d.tp), ys = this.yOf(d.sl);
    if ([xa, xb, ye, yt, ys].some((v) => v == null)) return '';
    const x = Math.min(xa, xb), width = Math.max(2, Math.abs(xb - xa));
    const risk = Math.abs(d.a.price - d.sl);
    const reward = Math.abs(d.tp - d.a.price);
    const rr = risk ? reward / risk : 0;
    const pct = (p) => ((Math.abs(p - d.a.price) / d.a.price) * 100).toFixed(2);
    const { account, riskPct } = this.getRisk();
    const qty = risk ? (account * riskPct / 100) / risk : 0;
    const st = this.positionStatus(d);
    let status = '';
    if (st.state === 'target') status = `Target hit +${pct(d.tp)}%`;
    else if (st.state === 'stop') status = `Stop hit −${pct(d.sl)}%`;
    else if (st.state === 'open') {
      const pnl = ((st.price - d.a.price) / d.a.price) * 100 * (long ? 1 : -1);
      status = `Open ${pnl >= 0 ? '+' : ''}${pnl.toFixed(2)}%`;
    }
    const cx = x + width / 2;
    const pill = `${long ? 'Long' : 'Short'} · R:R ${rr.toFixed(2)} · Qty ${qty < 10 ? qty.toFixed(4) : qty.toFixed(2)}${status ? ' · ' + status : ''}`;
    const pillW = Math.max(120, pill.length * 6.3 + 16);
    const tpAbove = yt < ye;
    const py = Math.max(yt, ys) + 30;
    return `<rect class="pos-zone profit" x="${x}" y="${Math.min(ye, yt)}" width="${width}" height="${Math.abs(yt - ye)}"/>` +
      `<rect class="pos-zone loss" x="${x}" y="${Math.min(ye, ys)}" width="${width}" height="${Math.abs(ys - ye)}"/>` +
      `<line class="pos-entry" x1="${x}" y1="${ye}" x2="${x + width}" y2="${ye}"/>` +
      this.label(x + 4, tpAbove ? yt - 5 : yt + 14, `Target ${fp(d.tp)} (${pct(d.tp)}%)`, 'start', 'pos-tp') +
      this.label(x + 4, tpAbove ? ys + 14 : ys - 5, `Stop ${fp(d.sl)} (${pct(d.sl)}%)`, 'start', 'pos-sl') +
      `<g class="pos-pill ${st.state}" data-edit="${d.id === 'pending' ? '' : d.id}"><rect x="${cx - pillW / 2}" y="${py - 10}" width="${pillW}" height="20" rx="4"/>` +
      `<text x="${cx}" y="${py + 4}" text-anchor="middle">${esc(pill)}</text></g>` +
      this.handle(d, 'a', xa, ye) + this.handle(d, 'b', xb, ye) +
      this.handle(d, 'tp', xa, yt) + this.handle(d, 'sl', xa, ys);
  }

  shape(d, w, h) {
    if (d.type === 'long' || d.type === 'short') return this.shapePosition(d);
    const A = this.toXY(d.a);
    if (!A) return '';
    const fp = this.formatPrice;
    switch (d.type) {
      case 'hline':
        return this.line(0, A.y, w, A.y) + this.label(w - 6, A.y - 5, fp(d.a.price), 'end') + this.handle(d, 'a', Math.min(Math.max(A.x, 20), w - 20), A.y);
      case 'vline':
        return this.line(A.x, 0, A.x, h) + this.handle(d, 'a', A.x, Math.min(A.y, h - 20));
    }
    const B = this.toXY(d.b);
    if (!B) return '';
    const handles = this.handle(d, 'a', A.x, A.y) + this.handle(d, 'b', B.x, B.y);
    switch (d.type) {
      case 'trend':
        return this.line(A.x, A.y, B.x, B.y) + handles;
      case 'ray': {
        const dx = B.x - A.x, dy = B.y - A.y;
        const k = dx === 0 ? 1 : Math.max(1, dx > 0 ? (w - A.x) / dx : -A.x / dx);
        return this.line(A.x, A.y, A.x + dx * k, A.y + dy * k) + handles;
      }
      case 'rect': {
        const x = Math.min(A.x, B.x), y = Math.min(A.y, B.y);
        return `<rect class="dw-rect" x="${x}" y="${y}" width="${Math.abs(B.x - A.x)}" height="${Math.abs(B.y - A.y)}"/>` + handles;
      }
      case 'fib': {
        const x1 = Math.min(A.x, B.x), x2 = Math.max(A.x, B.x);
        return FIB_LEVELS.map((lv) => {
          const price = d.b.price + (d.a.price - d.b.price) * lv;
          const y = this.yOf(price);
          if (y == null) return '';
          return this.line(x1, y, x2, y, 'dw-fib') + this.label(x1 + 4, y - 4, `${lv} (${fp(price)})`);
        }).join('') + `<line class="dw-guide" x1="${A.x}" y1="${A.y}" x2="${B.x}" y2="${B.y}"/>` + handles;
      }
      case 'measure': {
        const diff = d.b.price - d.a.price;
        const pct = (diff / d.a.price) * 100;
        const bars = Math.round(this.timeToLogical(d.b.time) - this.timeToLogical(d.a.time));
        const up = diff >= 0;
        const x = Math.min(A.x, B.x), y = Math.min(A.y, B.y);
        const ty = up ? y - 8 : y + Math.abs(B.y - A.y) + 16;
        return `<rect class="dw-measure ${up ? 'up' : 'down'}" x="${x}" y="${y}" width="${Math.abs(B.x - A.x)}" height="${Math.abs(B.y - A.y)}"/>` +
          this.label((A.x + B.x) / 2, ty, `${up ? '+' : ''}${fp(diff)} (${pct.toFixed(2)}%) · ${bars} bars`, 'middle') + handles;
      }
    }
    return '';
  }
}
