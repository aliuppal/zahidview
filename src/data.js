// Market data: Binance public market-data endpoints (no API key needed).
const REST = 'https://data-api.binance.vision/api/v3';
const WS = 'wss://data-stream.binance.vision';

// lightweight-charts renders in UTC; shift timestamps so axes show local time.
export const TZ_SHIFT = -new Date().getTimezoneOffset() * 60;

export const INTERVALS = [
  { id: '1m', label: '1m', sec: 60 },
  { id: '5m', label: '5m', sec: 300 },
  { id: '15m', label: '15m', sec: 900 },
  { id: '1h', label: '1H', sec: 3600 },
  { id: '4h', label: '4H', sec: 14400 },
  { id: '1d', label: 'D', sec: 86400 },
  { id: '1w', label: 'W', sec: 604800 },
  { id: '1M', label: 'M', sec: 2592000 },
];
export const intervalSec = (id) => INTERVALS.find((i) => i.id === id)?.sec ?? 3600;

const QUOTES = ['FDUSD', 'USDT', 'USDC', 'TUSD', 'BUSD', 'BTC', 'ETH', 'BNB', 'EUR', 'TRY', 'BRL', 'JPY', 'DAI'];
// Friendly names for symbols whose ticker is not self-explanatory.
export const ALIASES = {
  PAXGUSDT: { name: 'GOLD', note: 'PAX Gold token, tracks 1 troy oz of gold', keywords: ['GOLD', 'XAU'] },
  XAUTUSDT: { name: 'GOLD', note: 'Tether Gold token, tracks 1 troy oz of gold', keywords: ['GOLD', 'XAU'] },
};

export function displayName(symbol) {
  const { base, quote } = splitSymbol(symbol);
  const a = ALIASES[symbol];
  return { base, quote, name: a?.name ?? base, tag: a ? base : '', note: a?.note ?? '' };
}

export function splitSymbol(symbol) {
  const q = QUOTES.find((q) => symbol.endsWith(q) && symbol.length > q.length);
  return q ? { base: symbol.slice(0, -q.length), quote: q } : { base: symbol, quote: '' };
}

const toBar = (k) => ({
  time: k[0] / 1000 + TZ_SHIFT,
  open: +k[1], high: +k[2], low: +k[3], close: +k[4], volume: +k[5],
});

async function getJSON(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

export async function fetchKlines(symbol, interval, limit = 1000) {
  const rows = await getJSON(`${REST}/klines?symbol=${symbol}&interval=${interval}&limit=${limit}`);
  return rows.map(toBar);
}

let symbolCache = null;
export async function fetchSymbols() {
  if (symbolCache) return symbolCache;
  const rows = await getJSON(`${REST}/ticker/price`);
  symbolCache = rows.map((r) => ({ symbol: r.symbol, price: +r.price, ...splitSymbol(r.symbol) }));
  return symbolCache;
}

const toTicker = (t) => ({
  symbol: t.symbol ?? t.s,
  last: +(t.lastPrice ?? t.c),
  open: +(t.openPrice ?? t.o),
  high: +(t.highPrice ?? t.h),
  low: +(t.lowPrice ?? t.l),
  volume: +(t.volume ?? t.v),
  quoteVolume: +(t.quoteVolume ?? t.q),
});

export async function fetch24h(symbols) {
  if (!symbols.length) return [];
  const rows = await getJSON(`${REST}/ticker/24hr?symbols=${encodeURIComponent(JSON.stringify(symbols))}`);
  return rows.map(toTicker);
}

// WebSocket with automatic reconnect. onStatus receives 'live' | 'connecting' | 'offline'.
function openStream(url, onMessage, onStatus = () => {}) {
  let ws, closed = false, retry = 0, timer;
  const connect = () => {
    onStatus('connecting');
    ws = new WebSocket(url);
    ws.onopen = () => { retry = 0; onStatus('live'); };
    ws.onmessage = (e) => { try { onMessage(JSON.parse(e.data)); } catch { /* ignore malformed frame */ } };
    ws.onclose = () => {
      if (closed) return;
      onStatus('offline');
      timer = setTimeout(connect, Math.min(15000, 1000 * 2 ** retry++));
    };
  };
  connect();
  return () => { closed = true; clearTimeout(timer); ws?.close(); };
}

export function subscribeKline(symbol, interval, onBar, onStatus) {
  return openStream(`${WS}/ws/${symbol.toLowerCase()}@kline_${interval}`, (m) => {
    const k = m.k;
    if (!k) return;
    onBar({
      time: k.t / 1000 + TZ_SHIFT,
      open: +k.o, high: +k.h, low: +k.l, close: +k.c, volume: +k.v,
    });
  }, onStatus);
}

export function subscribeTickers(symbols, onTicker) {
  if (!symbols.length) return () => {};
  const streams = symbols.map((s) => `${s.toLowerCase()}@miniTicker`).join('/');
  return openStream(`${WS}/stream?streams=${streams}`, (m) => m.data && onTicker(toTicker(m.data)));
}

// Offline fallback: deterministic random walk so the UI still works without network.
export function demoKlines(symbol, interval, n = 600) {
  const sec = intervalSec(interval);
  let seed = [...symbol].reduce((a, c) => a + c.charCodeAt(0), 0);
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const end = Math.floor(Date.now() / 1000 / sec) * sec + TZ_SHIFT;
  let price = 100 + rnd() * 900;
  const bars = [];
  for (let i = n - 1; i >= 0; i--) {
    const open = price;
    const close = Math.max(0.01, open * (1 + (rnd() - 0.49) * 0.02));
    const high = Math.max(open, close) * (1 + rnd() * 0.008);
    const low = Math.min(open, close) * (1 - rnd() * 0.008);
    bars.push({ time: end - i * sec, open, high, low, close, volume: 50 + rnd() * 500 });
    price = close;
  }
  return bars;
}

export function precisionFor(price) {
  if (!isFinite(price) || price === 0) return 2;
  if (price >= 100) return 2;
  if (price >= 1) return 4;
  if (price >= 0.01) return 5;
  return 8;
}

export function fmtPrice(p, precision = precisionFor(p)) {
  if (p == null || !isFinite(p)) return '—';
  return p.toLocaleString('en-US', { minimumFractionDigits: precision, maximumFractionDigits: precision });
}

export function fmtVol(v) {
  if (v == null || !isFinite(v)) return '—';
  const units = [[1e12, 'T'], [1e9, 'B'], [1e6, 'M'], [1e3, 'K']];
  for (const [n, u] of units) if (Math.abs(v) >= n) return (v / n).toFixed(2) + u;
  return v.toFixed(2);
}
