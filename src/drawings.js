// Drawing tools rendered into an SVG overlay above pane 0 of the chart.
// Points are stored as {time, price} so drawings survive zoom, scroll and reloads.

const TWO_POINT = new Set(['trend', 'ray', 'rect', 'fib', 'measure']);
const ONE_POINT = new Set(['hline', 'vline']);
const FIB_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export class Drawings {
  constructor({ chart, svg, getSeries, getBars, getIntervalSec, formatPrice, onChange, onToolChange }) {
    Object.assign(this, { chart, svg, getSeries, getBars, getIntervalSec, formatPrice, onChange, onToolChange });
    this.items = [];
    this.tool = 'cursor';
    this.pending = null;
    this.dirty = true;

    chart.subscribeClick((p) => this.handleClick(p));
    chart.subscribeCrosshairMove((p) => this.handleMove(p));
    chart.timeScale().subscribeVisibleLogicalRangeChange(() => this.invalidate());
    chart.subscribeCrosshairMove(() => this.invalidate());

    svg.addEventListener('click', (e) => {
      if (this.tool !== 'eraser') return;
      const g = e.target.closest('[data-id]');
      if (!g) return;
      this.items = this.items.filter((d) => d.id !== g.dataset.id);
      this.changed();
    });

    const loop = () => {
      if (this.dirty) { this.dirty = false; this.render(); }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  invalidate() { this.dirty = true; }
  changed() { this.invalidate(); this.onChange?.(this.items); }

  setItems(items) { this.items = items ?? []; this.pending = null; this.invalidate(); }
  clear() { this.items = []; this.pending = null; this.changed(); }

  setTool(tool) {
    this.tool = tool;
    this.pending = null;
    this.svg.classList.toggle('erasing', tool === 'eraser');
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

  toXY(pt) {
    const l = this.timeToLogical(pt.time);
    if (l == null) return null;
    const x = this.chart.timeScale().logicalToCoordinate(l);
    const y = this.getSeries().priceToCoordinate(pt.price);
    return x == null || y == null ? null : { x, y };
  }

  fromParam(p) {
    if (!p.point || (p.paneIndex ?? 0) !== 0 || !this.getBars().length) return null;
    const l = p.logical ?? this.chart.timeScale().coordinateToLogical(p.point.x);
    const price = this.getSeries().coordinateToPrice(p.point.y);
    if (l == null || price == null) return null;
    return { time: this.logicalToTime(l), price };
  }

  // ---- interaction ---------------------------------------------------------
  handleClick(p) {
    if (this.tool === 'cursor' || this.tool === 'eraser') return;
    const pt = this.fromParam(p);
    if (!pt) return;
    if (ONE_POINT.has(this.tool)) {
      this.items.push({ id: crypto.randomUUID(), type: this.tool, a: pt });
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

  handleMove(p) {
    if (!this.pending) return;
    const pt = this.fromParam(p);
    if (pt) { this.pending.b = pt; this.invalidate(); }
  }

  cancel() {
    if (this.pending) { this.pending = null; this.invalidate(); return true; }
    if (this.tool !== 'cursor') { this.setTool('cursor'); return true; }
    return false;
  }

  // ---- rendering -----------------------------------------------------------
  render() {
    const series = this.getSeries();
    if (!series || !this.getBars().length) { this.svg.innerHTML = ''; return; }
    const w = this.chart.timeScale().width();
    const h = this.chart.panes()[0]?.getHeight() ?? 0;
    const parts = [`<defs><clipPath id="zv-clip"><rect x="0" y="0" width="${w}" height="${h}"/></clipPath></defs><g clip-path="url(#zv-clip)">`];
    for (const d of [...this.items, ...(this.pending ? [this.pending] : [])]) {
      const svg = this.shape(d, w, h);
      if (svg) parts.push(`<g class="dw${d.id === 'pending' ? ' pending' : ''}" data-id="${d.id}">${svg}</g>`);
    }
    parts.push('</g>');
    this.svg.innerHTML = parts.join('');
  }

  label(x, y, text, anchor = 'start') {
    return `<text class="dw-label" x="${x}" y="${y}" text-anchor="${anchor}">${esc(text)}</text>`;
  }

  shape(d, w, h) {
    const A = this.toXY(d.a);
    if (!A) return '';
    const fp = this.formatPrice;
    switch (d.type) {
      case 'hline':
        return `<line class="dw-hit" x1="0" y1="${A.y}" x2="${w}" y2="${A.y}"/><line class="dw-line" x1="0" y1="${A.y}" x2="${w}" y2="${A.y}"/>` +
          this.label(w - 6, A.y - 5, fp(d.a.price), 'end');
      case 'vline':
        return `<line class="dw-hit" x1="${A.x}" y1="0" x2="${A.x}" y2="${h}"/><line class="dw-line" x1="${A.x}" y1="0" x2="${A.x}" y2="${h}"/>`;
    }
    const B = this.toXY(d.b);
    if (!B) return '';
    switch (d.type) {
      case 'trend':
        return `<line class="dw-hit" x1="${A.x}" y1="${A.y}" x2="${B.x}" y2="${B.y}"/><line class="dw-line" x1="${A.x}" y1="${A.y}" x2="${B.x}" y2="${B.y}"/>` +
          `<circle class="dw-handle" cx="${A.x}" cy="${A.y}" r="3.5"/><circle class="dw-handle" cx="${B.x}" cy="${B.y}" r="3.5"/>`;
      case 'ray': {
        const dx = B.x - A.x, dy = B.y - A.y;
        const k = dx === 0 ? 0 : (dx > 0 ? (w - A.x) / dx : -A.x / dx);
        const E = dx === 0 ? B : { x: A.x + dx * Math.max(k, 1), y: A.y + dy * Math.max(k, 1) };
        return `<line class="dw-hit" x1="${A.x}" y1="${A.y}" x2="${E.x}" y2="${E.y}"/><line class="dw-line" x1="${A.x}" y1="${A.y}" x2="${E.x}" y2="${E.y}"/>` +
          `<circle class="dw-handle" cx="${A.x}" cy="${A.y}" r="3.5"/>`;
      }
      case 'rect': {
        const x = Math.min(A.x, B.x), y = Math.min(A.y, B.y);
        return `<rect class="dw-rect" x="${x}" y="${y}" width="${Math.abs(B.x - A.x)}" height="${Math.abs(B.y - A.y)}"/>`;
      }
      case 'fib': {
        const x1 = Math.min(A.x, B.x), x2 = Math.max(A.x, B.x);
        return FIB_LEVELS.map((lv) => {
          const price = d.b.price + (d.a.price - d.b.price) * lv;
          const y = this.getSeries().priceToCoordinate(price);
          if (y == null) return '';
          return `<line class="dw-hit" x1="${x1}" y1="${y}" x2="${x2}" y2="${y}"/><line class="dw-fib" x1="${x1}" y1="${y}" x2="${x2}" y2="${y}"/>` +
            this.label(x1 + 4, y - 4, `${lv} (${fp(price)})`);
        }).join('') + `<line class="dw-guide" x1="${A.x}" y1="${A.y}" x2="${B.x}" y2="${B.y}"/>`;
      }
      case 'measure': {
        const diff = d.b.price - d.a.price;
        const pct = (diff / d.a.price) * 100;
        const bars = Math.round(this.timeToLogical(d.b.time) - this.timeToLogical(d.a.time));
        const up = diff >= 0;
        const x = Math.min(A.x, B.x), y = Math.min(A.y, B.y);
        const cx = (A.x + B.x) / 2;
        const ty = up ? y - 8 : y + Math.abs(B.y - A.y) + 16;
        return `<rect class="dw-measure ${up ? 'up' : 'down'}" x="${x}" y="${y}" width="${Math.abs(B.x - A.x)}" height="${Math.abs(B.y - A.y)}"/>` +
          this.label(cx, ty, `${up ? '+' : ''}${fp(diff)} (${pct.toFixed(2)}%) · ${bars} bars`, 'middle');
      }
    }
    return '';
  }
}
