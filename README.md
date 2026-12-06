# ZahidView

A browser-based charting and market-watch platform for crypto markets: live candles, indicators, drawing tools, a watchlist and price alerts. No account or API key needed.

## Features

- **Live charts** from Binance public market data, with real-time updates over WebSocket
- **Timeframes:** 1m, 5m, 15m, 1H, 4H, D, W, M
- **Chart types:** candles, hollow candles, Heikin Ashi, bars, line, area
- **Indicators:** Volume, MA 20/50, EMA 21/200, Bollinger Bands, RSI 14 and MACD (each in its own pane)
- **Drawing tools:** trend line, ray, horizontal and vertical lines, rectangle, Fibonacci retracement, measure, eraser. Drag any drawing or its handles to move it. Drawings are saved per symbol.
- **Long / Short positions:** places entry, target and stop (1.5 ATR risk, 2R target). Drag the handles or tap the label to edit; shows R:R, position size from account and risk %, and whether target or stop was hit.
- **Sessions:** Tokyo, London and New York session ranges (1H and lower), DST-aware
- **SMC:** order blocks plus BOS / CHoCH market-structure breaks
- **Gold:** one-tap Gold button (PAXG/USDT, a token that tracks 1 troy oz of gold). Search "gold" or "xau" too.
- **Mobile friendly:** bottom tool bar, slide-out watchlist, touch dragging
- **Watchlist** with live prices and flashing ticks, plus a 24h stats card
- **Price alerts:** in-app toast plus a browser notification when price crosses a level
- **Symbol search** across every Binance spot pair (press `/` or just start typing)
- Dark and light themes, log scale, chart screenshot, fullscreen
- Works offline with demo data if the market API can't be reached

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| `/` or any letter | Symbol search |
| `Alt+T` / `Alt+Y` | Trend line / Ray |
| `Alt+H` / `Alt+V` | Horizontal / Vertical line |
| `Alt+R` / `Alt+F` / `Alt+M` | Rectangle / Fib retracement / Measure |
| `Alt+L` / `Alt+S` | Long / Short position |
| `Alt+E` | Eraser |
| `Alt+A` | Create an alert at the hovered price |
| `Esc` | Cancel the current tool |

## Run locally

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # production build in dist/
```

## Deploy

Every push to `main` builds the app and publishes it to GitHub Pages (`.github/workflows/deploy.yml`).
Turn this on once under **Settings → Pages → Source: GitHub Actions**.

## Credits

- Charts are rendered with [Lightweight Charts™](https://github.com/tradingview/lightweight-charts) (Apache-2.0) by TradingView.
- Market data comes from the Binance public API. It is for information only and is not financial advice.
