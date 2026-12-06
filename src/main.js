import {
  createChart, CandlestickSeries, BarSeries, LineSeries, AreaSeries, HistogramSeries,
  ColorType, CrosshairMode, PriceScaleMode, LineStyle,
} from 'lightweight-charts';
import './style.css';
import {
  INTERVALS, intervalSec, fetchKlines, demoKlines, fetchSymbols, fetch24h,
  subscribeKline, subscribeTickers, splitSymbol, displayName, ALIASES, precisionFor, fmtPrice, fmtVol, TZ_SHIFT,
} from './data.js';
import { sma, ema, bollinger, rsi, macd, heikinAshi } from './indicators.js';
import { sessionBoxes, smcStructure, SESSIONS } from './studies.js';
import { Drawings } from './drawings.js';
import { icons, toolList } from './icons.js';

// ---------------------------------------------------------------------------
// State + persistence
// ---------------------------------------------------------------------------
const $ = (sel) => document.querySelector(sel);
const store = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem('zv:' + k)) ?? d; } catch { return d; } },
  set: (k, v) => localStorage.setItem('zv:' + k, JSON.stringify(v)),
};

const CHART_TYPES = [
  { id: 'candles', label: 'Candles' },
  { id: 'hollow', label: 'Hollow candles' },
  { id: 'heikin', label: 'Heikin Ashi' },
  { id: 'bars', label: 'Bars' },
  { id: 'line', label: 'Line' },
  { id: 'area', label: 'Area' },
];

const INDICATORS = [
  { id: 'volume', label: 'Volume' },
  { id: 'ma20', label: 'MA 20', color: '#f2a93b' },
  { id: 'ma50', label: 'MA 50', color: '#4fa3ff' },
  { id: 'ema21', label: 'EMA 21', color: '#d276f0' },
  { id: 'ema200', label: 'EMA 200', color: '#ff6f5b' },
  { id: 'bb', label: 'Bollinger Bands 20, 2', color: '#7f93b3' },
  { id: 'rsi', label: 'RSI 14', color: '#b48cff' },
  { id: 'macd', label: 'MACD 12, 26, 9', color: '#4fa3ff' },
  { id: 'sessions', label: 'Sessions: Tokyo, London, New York', color: SESSIONS[1].color },
  { id: 'smc', label: 'SMC order blocks + BOS / CHoCH', color: '#1fbf8f' },
];

const GOLD = 'PAXGUSDT';
const isMobile = () => window.matchMedia('(max-width: 900px)').matches;

const state = {
  symbol: store.get('symbol', 'BTCUSDT'),
  interval: store.get('interval', '1h'),
  chartType: store.get('chartType', 'candles'),
  indicators: store.get('indicators', { volume: true, ma20: true, ma50: true }),
  watchlist: store.get('watchlist', ['BTCUSDT', GOLD, 'ETHUSDT', 'BNBUSDT', 'SOLUSDT', 'XRPUSDT', 'ADAUSDT', 'DOGEUSDT', 'AVAXUSDT', 'LINKUSDT', 'DOTUSDT']),
  alerts: store.get('alerts', []),
  theme: store.get('theme', 'dark'),
  logScale: store.get('logScale', false),
  sidebar: isMobile() ? false : store.get('sidebar', true),
  risk: store.get('risk', { account: 1000, riskPct: 1 }),
  bars: [],
  tickers: new Map(),
  demo: false,
};
const save = () => ['symbol', 'interval', 'chartType', 'indicators', 'watchlist', 'alerts', 'theme', 'logScale', 'risk']
  .forEach((k) => store.set(k, state[k]));

// One-time: existing users get Gold added to their saved watchlist.
if (!store.get('m:gold', false)) {
  if (!state.watchlist.includes(GOLD)) state.watchlist.splice(1, 0, GOLD);
  store.set('m:gold', true);
  store.set('watchlist', state.watchlist);
}

// ---------------------------------------------------------------------------
// Chart
// ---------------------------------------------------------------------------
const cssVar = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
document.documentElement.dataset.theme = state.theme;

const chart = createChart($('#chart'), {
  autoSize: true,
  layout: { background: { type: ColorType.Solid, color: 'transparent' }, fontSize: 11 },
  crosshair: { mode: CrosshairMode.Normal },
  timeScale: { timeVisible: true, secondsVisible: false, rightOffset: 8, barSpacing: 8 },
});

const UP = () => cssVar('--up');
const DOWN = () => cssVar('--down');

let main = null;          // main price series
let volume = null;        // volume histogram
let ind = [];             // [{id, name, series, compute(bars) -> data}]
let alertLines = [];
let drawings = null;

function applyTheme() {
  document.documentElement.dataset.theme = state.theme;
  const grid = cssVar('--grid');
  const border = cssVar('--border');
  chart.applyOptions({
    layout: {
      textColor: cssVar('--muted'),
      panes: { separatorColor: border, separatorHoverColor: cssVar('--hover') },
    },
    grid: { vertLines: { color: grid }, horzLines: { color: grid } },
    rightPriceScale: { borderColor: border },
    timeScale: { borderColor: border },
    crosshair: {
      vertLine: { color: cssVar('--crosshair'), labelBackgroundColor: cssVar('--label-bg') },
      horzLine: { color: cssVar('--crosshair'), labelBackgroundColor: cssVar('--label-bg') },
    },
  });
  $('#themeBtn').innerHTML = state.theme === 'dark' ? icons.sun : icons.moon;
  rebuildSeries();
}

const displayBars = () => (state.chartType === 'heikin' ? heikinAshi(state.bars) : state.bars);
const isLine = () => state.chartType === 'line' || state.chartType === 'area';
const mainData = () => (isLine() ? state.bars.map((b) => ({ time: b.time, value: b.close })) : displayBars());
const volData = () => state.bars.map((b) => ({
  time: b.time, value: b.volume,
  color: (b.close >= b.open ? UP() : DOWN()) + '66',
}));

function priceFormat() {
  const precision = precisionFor(state.bars.at(-1)?.close ?? 1);
  return { type: 'price', precision, minMove: 1 / 10 ** precision };
}

function createMainSeries() {
  const up = UP(), down = DOWN(), accent = cssVar('--accent');
  const common = { priceFormat: priceFormat() };
  switch (state.chartType) {
    case 'hollow':
      return chart.addSeries(CandlestickSeries, { ...common, upColor: 'rgba(0,0,0,0)', downColor: down, borderUpColor: up, borderDownColor: down, wickUpColor: up, wickDownColor: down });
    case 'bars':
      return chart.addSeries(BarSeries, { ...common, upColor: up, downColor: down, thinBars: false });
    case 'line':
      return chart.addSeries(LineSeries, { ...common, color: accent, lineWidth: 2 });
    case 'area':
      return chart.addSeries(AreaSeries, { ...common, lineColor: accent, topColor: accent + '55', bottomColor: accent + '05', lineWidth: 2 });
    default:
      return chart.addSeries(CandlestickSeries, { ...common, upColor: up, downColor: down, borderVisible: false, wickUpColor: up, wickDownColor: down });
  }
}

const overlayLine = (color, width = 1.5, extra = {}) =>
  ({ color, lineWidth: width, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, ...extra });

function rebuildSeries() {
  // Tear everything down, then rebuild in a fixed order so pane indices stay stable.
  for (const s of [main, volume, ...ind.map((i) => i.series)]) if (s) chart.removeSeries(s);
  main = volume = null;
  ind = [];
  alertLines = [];

  main = createMainSeries();
  main.priceScale().applyOptions({
    mode: state.logScale ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal,
    scaleMargins: { top: 0.08, bottom: state.indicators.volume ? 0.2 : 0.06 },
  });

  if (state.indicators.volume) {
    volume = chart.addSeries(HistogramSeries, { priceFormat: { type: 'volume' }, priceScaleId: 'vol', priceLineVisible: false, lastValueVisible: false });
    volume.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
  }

  const add = (id, name, type, opts, compute, pane = 0) =>
    ind.push({ id, name, series: chart.addSeries(type, opts, pane), compute });

  const on = state.indicators;
  for (const def of INDICATORS) {
    if (!on[def.id]) continue;
    switch (def.id) {
      case 'ma20': add('ma20', 'MA 20', LineSeries, overlayLine(def.color), (b) => sma(b, 20)); break;
      case 'ma50': add('ma50', 'MA 50', LineSeries, overlayLine(def.color), (b) => sma(b, 50)); break;
      case 'ema21': add('ema21', 'EMA 21', LineSeries, overlayLine(def.color), (b) => ema(b, 21)); break;
      case 'ema200': add('ema200', 'EMA 200', LineSeries, overlayLine(def.color, 2), (b) => ema(b, 200)); break;
      case 'bb':
        add('bbU', 'BB upper', LineSeries, overlayLine(def.color, 1), (b) => bollinger(b).upper);
        add('bbM', 'BB basis', LineSeries, overlayLine(def.color, 1, { lineStyle: LineStyle.Dashed }), (b) => bollinger(b).middle);
        add('bbL', 'BB lower', LineSeries, overlayLine(def.color, 1), (b) => bollinger(b).lower);
        break;
    }
  }
  let pane = 1;
  if (on.rsi) {
    const p = pane++;
    add('rsi', 'RSI 14', LineSeries, { ...overlayLine('#b48cff', 1.5), lastValueVisible: true, priceFormat: { type: 'price', precision: 2, minMove: 0.01 } }, (b) => rsi(b), p);
    const s = ind.at(-1).series;
    for (const lvl of [70, 30]) s.createPriceLine({ price: lvl, color: cssVar('--muted'), lineStyle: LineStyle.Dashed, lineWidth: 1, axisLabelVisible: false });
  }
  if (on.macd) {
    const p = pane++;
    add('macdH', 'Hist', HistogramSeries, { priceLineVisible: false, lastValueVisible: false }, (b) =>
      macd(b).hist.map((d) => ({ ...d, color: (d.value >= 0 ? UP() : DOWN()) + 'aa' })), p);
    add('macd', 'MACD', LineSeries, overlayLine('#4fa3ff', 1.5), (b) => macd(b).macd, p);
    add('macdS', 'Signal', LineSeries, overlayLine('#f2a93b', 1.5), (b) => macd(b).signal, p);
  }

  // Drop panes left empty by a removed indicator, then size the sub-panes.
  const panes = chart.panes();
  for (let i = panes.length - 1; i > 0; i--) if (panes[i].getSeries().length === 0) chart.removePane(i);
  chart.panes().forEach((p, i) => p.setStretchFactor(i === 0 ? 1 : 0.28));

  setAllData();
  drawAlertLines();
  updateStudies();
}

// Sessions and SMC are drawn on the overlay. Sessions only make sense intraday.
function updateStudies() {
  if (!drawings) return;
  const on = state.indicators;
  drawings.setStudies({
    sessions: on.sessions && intervalSec(state.interval) <= 3600 ? sessionBoxes(state.bars, TZ_SHIFT) : null,
    smc: on.smc ? smcStructure(state.bars) : null,
  });
}

function setAllData() {
  if (!main) return;
  main.applyOptions({ priceFormat: priceFormat() });
  main.setData(mainData());
  volume?.setData(volData());
  for (const i of ind) i.series.setData(i.compute(state.bars));
}

// Live tick: only the last point changes, so update() is enough.
function updateLast() {
  const md = mainData();
  if (md.length) main.update(md.at(-1));
  const vd = volData();
  if (volume && vd.length) volume.update(vd.at(-1));
  for (const i of ind) {
    const d = i.compute(state.bars);
    if (d.length) i.series.update(d.at(-1));
  }
}

// ---------------------------------------------------------------------------
// Legend (OHLC + indicator values under the crosshair)
// ---------------------------------------------------------------------------
const legendEl = $('#legend');
let hoverTime = null;

function renderLegend(time = hoverTime) {
  const bars = displayBars();
  if (!bars.length) { legendEl.innerHTML = ''; return; }
  let idx = bars.length - 1;
  if (time != null) {
    const j = bars.findIndex((b) => b.time === time);
    if (j >= 0) idx = j;
  }
  const b = bars[idx];
  const prev = bars[idx - 1];
  const chg = prev ? b.close - prev.close : b.close - b.open;
  const pct = prev ? (chg / prev.close) * 100 : 0;
  const cls = chg >= 0 ? 'up' : 'down';
  const p = precisionFor(b.close);
  const { name, quote, tag } = displayName(state.symbol);
  const intLabel = INTERVALS.find((i) => i.id === state.interval)?.label;
  const sign = chg >= 0 ? '+' : '';
  const studyTags = [
    state.indicators.sessions && (intervalSec(state.interval) <= 3600
      ? SESSIONS.map((s) => `<span class="lg-ind"><i style="background:${s.color}"></i>${s.name}</span>`).join('')
      : '<span class="lg-ind">Sessions: switch to 1H or lower</span>'),
    state.indicators.smc && '<span class="lg-ind"><i style="background:var(--up)"></i>SMC order blocks</span>',
  ].filter(Boolean).join('');
  const rows = ind
    .filter((i) => !['macdH', 'bbM'].includes(i.id))
    .map((i) => {
      const d = i.series.data().find((x) => x.time === b.time);
      const v = d && 'value' in d ? d.value : null;
      const color = i.series.options().color;
      return `<span class="lg-ind"><i style="background:${color}"></i>${i.name} <b style="color:${color}">${v == null ? '—' : fmtPrice(v, i.id === 'rsi' ? 2 : p)}</b></span>`;
    }).join('');
  legendEl.innerHTML = `
    <div class="lg-title"><b>${name}</b><span>/${quote}</span>${tag ? `<span class="tag">${tag}</span>` : ''}<span class="dot">·</span>${intLabel}<span class="dot">·</span>Binance${state.demo ? '<span class="demo-tag">DEMO DATA</span>' : ''}</div>
    <div class="lg-ohlc ${cls}">
      <span>O<b>${fmtPrice(b.open, p)}</b></span><span>H<b>${fmtPrice(b.high, p)}</b></span>
      <span>L<b>${fmtPrice(b.low, p)}</b></span><span>C<b>${fmtPrice(b.close, p)}</b></span>
      <span><b>${sign}${fmtPrice(chg, p)} (${sign}${pct.toFixed(2)}%)</b></span>
      ${state.indicators.volume ? `<span>Vol<b>${fmtVol(state.bars[idx]?.volume)}</b></span>` : ''}
    </div>
    <div class="lg-inds">${rows}${studyTags}</div>`;
}

chart.subscribeCrosshairMove((param) => {
  hoverTime = param.time ?? null;
  renderLegend();
});

// ---------------------------------------------------------------------------
// Drawings
// ---------------------------------------------------------------------------
drawings = new Drawings({
  chart,
  svg: $('#overlay'),
  getSeries: () => main,
  getBars: () => state.bars,
  getIntervalSec: () => intervalSec(state.interval),
  formatPrice: (v) => fmtPrice(v, precisionFor(state.bars.at(-1)?.close ?? v)),
  getRisk: () => state.risk,
  onEditPosition: (d) => openPositionModal(d),
  onChange: (items) => store.set('drawings:' + state.symbol, items),
  onToolChange: (tool) => {
    document.querySelectorAll('#toolbar [data-tool]').forEach((b) => b.classList.toggle('active', b.dataset.tool === tool));
    $('#chart').classList.toggle('drawing', tool !== 'cursor' && tool !== 'eraser');
  },
});

function buildToolbar() {
  const tb = $('#toolbar');
  tb.innerHTML = toolList.map((t) =>
    `<button class="tool${t.id === 'cursor' ? ' active' : ''}" data-tool="${t.id}" title="${t.label} (${t.key})" aria-label="${t.label}">${icons[t.id]}</button>`
  ).join('') + `<span class="tool-sep"></span><button class="tool" id="clearDrawings" title="Remove all drawings on this symbol" aria-label="Remove all drawings">${icons.trash}</button>`;
  tb.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.id === 'clearDrawings') {
      if (drawings.items.length && confirm(`Remove all ${drawings.items.length} drawings on ${state.symbol}?`)) drawings.clear();
      return;
    }
    drawings.setTool(b.dataset.tool === drawings.tool ? 'cursor' : b.dataset.tool);
  });
}

// ---------------------------------------------------------------------------
// Loading a symbol / interval
// ---------------------------------------------------------------------------
let stopKline = () => {};
let demoTimer = null;
let loadToken = 0;

async function load() {
  const token = ++loadToken;
  stopKline(); clearInterval(demoTimer);
  $('#loading').hidden = false;
  $('#symbolName').textContent = ALIASES[state.symbol] ? `${ALIASES[state.symbol].name} · ${state.symbol}` : state.symbol;
  $('#goldBtn').classList.toggle('active', state.symbol === GOLD);
  document.querySelectorAll('#intervals button').forEach((b) => b.classList.toggle('active', b.dataset.id === state.interval));

  let bars;
  try {
    bars = await fetchKlines(state.symbol, state.interval);
    state.demo = false;
  } catch {
    bars = demoKlines(state.symbol, state.interval);
    state.demo = true;
  }
  if (token !== loadToken) return;
  state.bars = bars;
  setAllData();
  drawAlertLines();
  drawings.setItems(store.get('drawings:' + state.symbol, []));
  updateStudies();
  resetView();
  $('#loading').hidden = true;
  renderLegend();
  renderWatchlist();
  renderDetails();
  updateTitle(bars.at(-1)?.close);
  restartTickers();

  if (state.demo) {
    setStatus('offline', 'Offline: showing demo data');
    demoTimer = setInterval(() => {
      const last = state.bars.at(-1);
      const c = last.close * (1 + (Math.random() - 0.5) * 0.002);
      onBar({ ...last, close: c, high: Math.max(last.high, c), low: Math.min(last.low, c), volume: last.volume + Math.random() * 5 });
    }, 1000);
  } else {
    stopKline = subscribeKline(state.symbol, state.interval, onBar, (s) => {
      setStatus(s, { live: 'Live · Binance real-time', connecting: 'Connecting…', offline: 'Reconnecting…' }[s]);
    });
  }
}

function onBar(bar) {
  const bars = state.bars;
  const last = bars.at(-1);
  if (!last || bar.time > last.time) bars.push(bar);
  else if (bar.time === last.time) bars[bars.length - 1] = bar;
  else return;
  updateLast();
  if (hoverTime == null) renderLegend();
  if (state.indicators.sessions || state.indicators.smc) updateStudies();
  else drawings.invalidate();
  updateTitle(bar.close);
  checkAlerts(state.symbol, bar.close);
}

function resetView() {
  const n = state.bars.length;
  chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, n - (isMobile() ? 70 : 150)), to: n + (isMobile() ? 4 : 8) });
  main?.priceScale().applyOptions({ autoScale: true });
  $('#autoBtn').classList.add('active');
}

let lastTitlePrice = null;
function updateTitle(price) {
  if (price == null) return;
  const arrow = lastTitlePrice == null ? '' : price >= lastTitlePrice ? '▲ ' : '▼ ';
  lastTitlePrice = price;
  document.title = `${state.symbol} ${arrow}${fmtPrice(price)} · ZahidView`;
}

function setSymbol(sym) {
  if (isMobile() && state.sidebar) { state.sidebar = false; applySidebar(); }
  if (!sym || sym === state.symbol) return;
  state.symbol = sym;
  lastTitlePrice = null;
  save();
  load();
}

// ---------------------------------------------------------------------------
// Header: intervals, chart type, indicators, misc buttons
// ---------------------------------------------------------------------------
function buildHeader() {
  document.querySelectorAll('[data-icon]').forEach((el) => (el.innerHTML = icons[el.dataset.icon] ?? ''));

  $('#intervals').innerHTML = INTERVALS.map((i) => `<button data-id="${i.id}" title="${i.id}">${i.label}</button>`).join('');
  $('#intervals').addEventListener('click', (e) => {
    const id = e.target.closest('button')?.dataset.id;
    if (id && id !== state.interval) { state.interval = id; save(); load(); }
  });

  const ctMenu = $('#chartTypeMenu');
  const renderCt = () => {
    ctMenu.innerHTML = CHART_TYPES.map((t) => `<button class="menu-item${t.id === state.chartType ? ' checked' : ''}" data-id="${t.id}">${t.label}</button>`).join('');
    $('#chartTypeLabel').textContent = CHART_TYPES.find((t) => t.id === state.chartType)?.label ?? 'Candles';
  };
  renderCt();
  ctMenu.addEventListener('click', (e) => {
    const id = e.target.closest('[data-id]')?.dataset.id;
    if (!id) return;
    state.chartType = id; save(); renderCt(); closeMenus(); rebuildSeries(); renderLegend();
  });

  $('#indicatorMenu').innerHTML = INDICATORS.map((d) =>
    `<label class="menu-item check"><input type="checkbox" data-id="${d.id}" ${state.indicators[d.id] ? 'checked' : ''}/><i style="background:${d.color ?? 'var(--muted)'}"></i>${d.label}</label>`).join('');
  $('#indicatorMenu').addEventListener('change', (e) => {
    state.indicators = { ...state.indicators, [e.target.dataset.id]: e.target.checked };
    save(); rebuildSeries(); renderLegend();
  });

  document.querySelectorAll('[data-menu]').forEach((btn) => btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const m = document.getElementById(btn.dataset.menu);
    const open = m.hidden;
    closeMenus();
    m.hidden = !open;
    btn.classList.toggle('open', open);
    if (open) {
      // Fixed positioning so the menu escapes the scrollable top bar on phones.
      const r = btn.getBoundingClientRect();
      m.style.top = `${r.bottom + 4}px`;
      m.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - m.offsetWidth - 8))}px`;
    }
  }));
  document.addEventListener('click', (e) => { if (!e.target.closest('.menu')) closeMenus(); });

  $('#themeBtn').addEventListener('click', () => { state.theme = state.theme === 'dark' ? 'light' : 'dark'; save(); applyTheme(); renderLegend(); });
  $('#fullscreenBtn').addEventListener('click', () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()));
  $('#sidebarBtn').addEventListener('click', () => {
    state.sidebar = !state.sidebar;
    if (!isMobile()) store.set('sidebar', state.sidebar);
    applySidebar();
  });
  $('#scrim').addEventListener('click', () => { state.sidebar = false; applySidebar(); });
  $('#goldBtn').addEventListener('click', () => setSymbol(GOLD));
  $('#screenshotBtn').addEventListener('click', screenshot);
  $('#alertBtn').addEventListener('click', () => openAlertModal());

  $('#logBtn').classList.toggle('active', state.logScale);
  $('#logBtn').addEventListener('click', () => {
    state.logScale = !state.logScale; save();
    $('#logBtn').classList.toggle('active', state.logScale);
    main.priceScale().applyOptions({ mode: state.logScale ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal });
  });
  $('#autoBtn').addEventListener('click', () => {
    const on = !$('#autoBtn').classList.contains('active');
    main.priceScale().applyOptions({ autoScale: on });
    $('#autoBtn').classList.toggle('active', on);
  });
  $('#resetBtn').addEventListener('click', resetView);
}

function closeMenus() {
  document.querySelectorAll('.menu').forEach((m) => (m.hidden = true));
  document.querySelectorAll('[data-menu]').forEach((b) => b.classList.remove('open'));
}

function applySidebar() {
  $('#app').classList.toggle('no-sidebar', !state.sidebar);
  $('#scrim').hidden = !(state.sidebar && isMobile());
  $('#sidebarBtn').classList.toggle('active', state.sidebar);
}

function screenshot() {
  const canvas = chart.takeScreenshot();
  const a = document.createElement('a');
  a.download = `ZahidView_${state.symbol}_${state.interval}_${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.png`;
  a.href = canvas.toDataURL('image/png');
  a.click();
  toast('Chart image downloaded');
}

// ---------------------------------------------------------------------------
// Watchlist, details, live tickers
// ---------------------------------------------------------------------------
let stopTickers = () => {};
let tickerToken = 0;

async function restartTickers() {
  const token = ++tickerToken;
  stopTickers();
  stopTickers = () => {};
  if (state.demo) return;
  const syms = [...new Set([...state.watchlist, state.symbol, ...state.alerts.filter((a) => !a.triggered).map((a) => a.symbol)])];
  try {
    (await fetch24h(syms)).forEach((t) => state.tickers.set(t.symbol, t));
  } catch { /* the stream will fill in */ }
  if (token !== tickerToken) return;
  renderWatchlist();
  renderDetails();
  stopTickers = subscribeTickers(syms, onTicker);
}

function onTicker(t) {
  const prev = state.tickers.get(t.symbol);
  state.tickers.set(t.symbol, t);
  const row = document.querySelector(`#watchlist [data-symbol="${t.symbol}"]`);
  if (row) {
    paintRow(row, t);
    if (prev && prev.last !== t.last) {
      const el = row.querySelector('.wl-last');
      el.classList.remove('flash-up', 'flash-down');
      void el.offsetWidth;
      el.classList.add(t.last > prev.last ? 'flash-up' : 'flash-down');
    }
  }
  if (t.symbol === state.symbol) renderDetails();
  else checkAlerts(t.symbol, t.last);
}

function paintRow(row, t) {
  const pct = ((t.last - t.open) / t.open) * 100;
  row.querySelector('.wl-last').textContent = fmtPrice(t.last);
  const c = row.querySelector('.wl-chg');
  c.textContent = `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%`;
  c.className = 'wl-chg ' + (pct >= 0 ? 'up' : 'down');
}

function renderWatchlist() {
  const ul = $('#watchlist');
  if (!state.watchlist.length) {
    ul.innerHTML = '<li class="empty">Your watchlist is empty. Use + to add symbols.</li>';
    return;
  }
  ul.innerHTML = state.watchlist.map((s) => {
    const { name, quote, tag } = displayName(s);
    return `<li data-symbol="${s}" class="${s === state.symbol ? 'active' : ''}" tabindex="0">
      <span class="wl-sym"><b>${name}</b><small>${tag || quote}</small></span>
      <span class="wl-last">—</span><span class="wl-chg">—</span>
      <button class="wl-del" title="Remove ${s}" aria-label="Remove ${s}">${icons.close}</button></li>`;
  }).join('');
  ul.querySelectorAll('li[data-symbol]').forEach((li) => {
    const t = state.tickers.get(li.dataset.symbol);
    if (t) paintRow(li, t);
  });
}

$('#watchlist').addEventListener('click', (e) => {
  const li = e.target.closest('li[data-symbol]');
  if (!li) return;
  if (e.target.closest('.wl-del')) {
    state.watchlist = state.watchlist.filter((s) => s !== li.dataset.symbol);
    save(); renderWatchlist(); restartTickers();
    return;
  }
  setSymbol(li.dataset.symbol);
});
$('#watchlist').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') setSymbol(e.target.closest('li[data-symbol]')?.dataset.symbol);
});

function renderDetails() {
  const t = state.tickers.get(state.symbol);
  const { base, quote, name, note } = displayName(state.symbol);
  const last = t?.last ?? state.bars.at(-1)?.close;
  const chg = t ? t.last - t.open : 0;
  const pct = t ? (chg / t.open) * 100 : 0;
  const sign = chg >= 0 ? '+' : '';
  const pos = t && t.high > t.low ? ((t.last - t.low) / (t.high - t.low)) * 100 : 50;
  $('#details').innerHTML = `
    <div class="d-head"><b>${name}</b><span>${quote ? '/ ' + quote : ''}</span><em>Binance · Spot</em></div>
    ${note ? `<div class="d-note">${note}</div>` : ''}
    <div class="d-price">${fmtPrice(last)} <small>${quote}</small></div>
    <div class="d-chg ${chg >= 0 ? 'up' : 'down'}">${t ? `${sign}${fmtPrice(chg)} (${sign}${pct.toFixed(2)}%)` : '—'} <span>24h</span></div>
    ${t ? `<div class="d-range"><span>${fmtPrice(t.low)}</span><div class="bar"><i style="left:${pos}%"></i></div><span>${fmtPrice(t.high)}</span></div>
    <dl class="d-stats">
      <dt>24h high</dt><dd>${fmtPrice(t.high)}</dd>
      <dt>24h low</dt><dd>${fmtPrice(t.low)}</dd>
      <dt>Volume (${base})</dt><dd>${fmtVol(t.volume)}</dd>
      <dt>Volume (${quote || 'quote'})</dt><dd>${fmtVol(t.quoteVolume)}</dd>
    </dl>` : ''}`;
}

// ---------------------------------------------------------------------------
// Symbol search
// ---------------------------------------------------------------------------
const searchModal = $('#searchModal');
const searchInput = $('#searchInput');
const CHECK_ICON = icons.close.replace('M6 6l12 12M18 6 6 18', 'M5 12.5 10 17 19 7');
let results = [];
let sel = 0;

function openSearch(initial = '', mode = 'open') {
  searchModal.dataset.mode = mode;
  searchInput.value = initial;
  $('#searchResults').innerHTML = '<li class="empty">Loading symbols…</li>';
  searchModal.showModal();
  searchInput.focus();
  renderResults();
}

const normQuery = () => searchInput.value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');

async function renderResults() {
  const q = normQuery();
  let list;
  try { list = await fetchSymbols(); } catch {
    $('#searchResults').innerHTML = '<li class="empty">Symbol list is unavailable while offline.</li>';
    return;
  }
  if (q !== normQuery()) return; // a newer keystroke is already rendering
  const aliasHit = (s) => q.length >= 2 && ALIASES[s.symbol]?.keywords.some((k) => k.startsWith(q));
  const score = (s) => (s.symbol === q ? 0 : aliasHit(s) || s.base === q ? 1 : s.symbol.startsWith(q) ? 2 : 3);
  results = list
    .filter((s) => s.price > 0 && (!q || s.symbol.includes(q) || aliasHit(s)))
    .sort((a, b) => score(a) - score(b) || (b.quote === 'USDT') - (a.quote === 'USDT') || a.symbol.localeCompare(b.symbol))
    .slice(0, 60);
  sel = 0;
  paintResults();
}

function paintResults() {
  const ul = $('#searchResults');
  if (!results.length) { ul.innerHTML = '<li class="empty">No symbols match.</li>'; return; }
  ul.innerHTML = results.map((r, i) => {
    const inList = state.watchlist.includes(r.symbol);
    return `<li data-symbol="${r.symbol}" class="${i === sel ? 'sel' : ''}">
      <span class="sr-sym"><b>${r.base}</b><small>/${r.quote}</small></span>
      <span class="sr-meta">${ALIASES[r.symbol] ? 'Gold · 1 oz token' : 'Binance · spot crypto'}</span>
      <span class="sr-price">${fmtPrice(r.price)}</span>
      <button class="sr-add${inList ? ' on' : ''}" title="${inList ? 'In watchlist' : 'Add to watchlist'}" aria-label="Add ${r.symbol} to watchlist">${inList ? CHECK_ICON : icons.plus}</button>
    </li>`;
  }).join('');
  ul.querySelector('.sel')?.scrollIntoView({ block: 'nearest' });
}

function addToWatchlist(sym) {
  if (state.watchlist.includes(sym)) return;
  state.watchlist = [...state.watchlist, sym];
  save(); renderWatchlist(); restartTickers();
  toast(`${sym} added to watchlist`);
}

function pickResult(sym) {
  searchModal.close();
  if (searchModal.dataset.mode === 'add') addToWatchlist(sym);
  else setSymbol(sym);
}

searchInput.addEventListener('input', renderResults);
searchInput.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown') { sel = Math.min(sel + 1, results.length - 1); paintResults(); e.preventDefault(); }
  if (e.key === 'ArrowUp') { sel = Math.max(sel - 1, 0); paintResults(); e.preventDefault(); }
  if (e.key === 'Enter' && results[sel]) pickResult(results[sel].symbol);
});
$('#searchResults').addEventListener('click', (e) => {
  const li = e.target.closest('li[data-symbol]');
  if (!li) return;
  if (e.target.closest('.sr-add')) { addToWatchlist(li.dataset.symbol); paintResults(); return; }
  pickResult(li.dataset.symbol);
});
$('#symbolBtn').addEventListener('click', () => openSearch());
$('#addWatchBtn').addEventListener('click', () => openSearch('', 'add'));
document.querySelectorAll('dialog [data-close]').forEach((b) => b.addEventListener('click', () => b.closest('dialog').close()));
document.querySelectorAll('dialog').forEach((d) => d.addEventListener('click', (e) => { if (e.target === d) d.close(); }));

// ---------------------------------------------------------------------------
// Alerts
// ---------------------------------------------------------------------------
const alertModal = $('#alertModal');
let hoverPrice = null;
chart.subscribeCrosshairMove((p) => {
  hoverPrice = p.point && (p.paneIndex ?? 0) === 0 && main ? main.coordinateToPrice(p.point.y) : null;
});

function openAlertModal() {
  const price = hoverPrice ?? state.bars.at(-1)?.close;
  $('#alertSymbol').value = state.symbol;
  $('#alertPrice').value = price ? +price.toFixed(precisionFor(price)) : '';
  alertModal.showModal();
  $('#alertPrice').select();
}

$('#alertForm').addEventListener('submit', () => {
  const price = parseFloat($('#alertPrice').value);
  const cur = state.tickers.get(state.symbol)?.last ?? state.bars.at(-1)?.close;
  if (!isFinite(price) || !cur) return;
  state.alerts = [...state.alerts, { id: crypto.randomUUID(), symbol: state.symbol, price, dir: price >= cur ? 'above' : 'below', created: Date.now(), triggered: false }];
  save(); drawAlertLines(); renderAlerts(); restartTickers();
  toast(`Alert set: ${state.symbol} crossing ${fmtPrice(price)}`);
  if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission();
});

function drawAlertLines() {
  if (!main) return;
  alertLines.forEach((l) => { try { main.removePriceLine(l); } catch { /* series was rebuilt */ } });
  alertLines = state.alerts
    .filter((a) => a.symbol === state.symbol && !a.triggered)
    .map((a) => main.createPriceLine({ price: a.price, color: cssVar('--accent'), lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: 'Alert' }));
}

function checkAlerts(symbol, price) {
  let fired = false;
  for (const a of state.alerts) {
    if (a.triggered || a.symbol !== symbol) continue;
    if ((a.dir === 'above' && price >= a.price) || (a.dir === 'below' && price <= a.price)) {
      a.triggered = true;
      a.firedAt = Date.now();
      fired = true;
      const msg = `${symbol} crossed ${fmtPrice(a.price)} (now ${fmtPrice(price)})`;
      toast(msg, 'alert');
      if ('Notification' in window && Notification.permission === 'granted') new Notification('ZahidView alert', { body: msg });
    }
  }
  if (fired) { save(); drawAlertLines(); renderAlerts(); }
}

function renderAlerts() {
  const active = state.alerts.filter((a) => !a.triggered).length;
  $('#alertCount').textContent = active || '';
  const ul = $('#alertsList');
  if (!state.alerts.length) {
    ul.innerHTML = '<li class="empty">No alerts yet. Hover a price on the chart and press Alt+A, or use the Alert button.</li>';
    return;
  }
  ul.innerHTML = [...state.alerts].reverse().map((a) => `<li class="${a.triggered ? 'done' : ''}">
    <span class="al-main"><b>${a.symbol}</b> crossing ${a.dir === 'above' ? '↑' : '↓'} ${fmtPrice(a.price)}</span>
    <span class="al-sub">${a.triggered ? 'Triggered ' + new Date(a.firedAt).toLocaleString() : 'Active'}</span>
    <button class="wl-del" data-id="${a.id}" title="Delete alert" aria-label="Delete alert">${icons.close}</button></li>`).join('');
}
$('#alertsList').addEventListener('click', (e) => {
  const id = e.target.closest('[data-id]')?.dataset.id;
  if (!id) return;
  state.alerts = state.alerts.filter((a) => a.id !== id);
  save(); drawAlertLines(); renderAlerts();
});

document.querySelectorAll('.tab').forEach((tab) => tab.addEventListener('click', () => {
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t === tab));
  $('#watchlistPane').hidden = tab.dataset.tab !== 'watchlist';
  $('#alertsPane').hidden = tab.dataset.tab !== 'alerts';
}));

// ---------------------------------------------------------------------------
// Status bar, toasts, keyboard
// ---------------------------------------------------------------------------
function setStatus(kind, text) {
  const el = $('#status');
  el.className = 'status ' + kind;
  el.querySelector('span').textContent = text;
}

function toast(text, kind = '') {
  const el = document.createElement('div');
  el.className = 'toast ' + kind;
  el.textContent = text;
  $('#toasts').append(el);
  const life = kind === 'alert' ? 8000 : 2600;
  setTimeout(() => el.classList.add('out'), life);
  setTimeout(() => el.remove(), life + 400);
}

const tickClock = () => {
  const d = new Date();
  const off = -d.getTimezoneOffset() / 60;
  $('#clock').textContent = `${d.toLocaleTimeString([], { hour12: false })} UTC${off >= 0 ? '+' : ''}${off}`;
};
tickClock();
setInterval(tickClock, 1000);

// ---------------------------------------------------------------------------
// Long / short position editor
// ---------------------------------------------------------------------------
const posModal = $('#posModal');
let editing = null;

function openPositionModal(d) {
  editing = d;
  const p = precisionFor(d.a.price);
  $('#posTitle').textContent = d.type === 'long' ? 'Long position' : 'Short position';
  $('#posEntry').value = +d.a.price.toFixed(p);
  $('#posTp').value = +d.tp.toFixed(p);
  $('#posSl').value = +d.sl.toFixed(p);
  $('#posAccount').value = state.risk.account;
  $('#posRisk').value = state.risk.riskPct;
  updatePosSummary();
  posModal.showModal();
}

function updatePosSummary() {
  const entry = +$('#posEntry').value, tp = +$('#posTp').value, sl = +$('#posSl').value;
  const account = +$('#posAccount').value, riskPct = +$('#posRisk').value;
  const risk = Math.abs(entry - sl), reward = Math.abs(tp - entry);
  const long = editing?.type === 'long';
  const valid = risk > 0 && (long ? tp > entry && sl < entry : tp < entry && sl > entry);
  const qty = risk ? (account * riskPct / 100) / risk : 0;
  $('#posSummary').innerHTML = valid
    ? `R:R <b>${(reward / risk).toFixed(2)}</b> · Qty <b>${qty.toFixed(qty < 10 ? 4 : 2)}</b> · Risk <b>${fmtPrice(account * riskPct / 100, 2)}</b> · Reward <b>${fmtPrice(qty * reward, 2)}</b>`
    : `<span class="down">For a ${long ? 'long' : 'short'}, the target must be ${long ? 'above' : 'below'} entry and the stop ${long ? 'below' : 'above'} it.</span>`;
  $('#posSave').disabled = !valid;
}
posModal.addEventListener('input', updatePosSummary);
$('#posForm').addEventListener('submit', () => {
  if (!editing) return;
  const price = +$('#posEntry').value;
  drawings.update(editing.id, { a: { ...editing.a, price }, b: { ...editing.b, price }, tp: +$('#posTp').value, sl: +$('#posSl').value });
  state.risk = { account: +$('#posAccount').value || 1000, riskPct: +$('#posRisk').value || 1 };
  save();
  drawings.invalidate();
});
$('#posDelete').addEventListener('click', () => { if (editing) drawings.remove(editing.id); posModal.close(); });

const toolKeys = { t: 'trend', y: 'ray', h: 'hline', v: 'vline', r: 'rect', f: 'fib', m: 'measure', l: 'long', s: 'short', e: 'eraser' };
document.addEventListener('keydown', (e) => {
  if (document.querySelector('dialog[open]')) return;
  if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) return;
  const k = e.key.toLowerCase();
  if (e.key === 'Escape') { if (!drawings.cancel()) drawings.deselect(); closeMenus(); return; }
  if ((e.key === 'Delete' || e.key === 'Backspace') && drawings.deleteSelected()) { e.preventDefault(); return; }
  if (e.altKey && toolKeys[k]) { drawings.setTool(toolKeys[k]); e.preventDefault(); return; }
  if (e.altKey && k === 'a') { openAlertModal(); e.preventDefault(); return; }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  // Typing a letter anywhere opens symbol search, prefilled with that letter.
  if (e.key === '/') { openSearch(); e.preventDefault(); return; }
  if (/^[a-z0-9]$/i.test(e.key)) { openSearch(e.key.toUpperCase()); e.preventDefault(); }
});

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------
buildHeader();
buildToolbar();
applySidebar();
applyTheme();
renderAlerts();
load();

if (import.meta.env.DEV) window.__zv = { chart, drawings, state };
