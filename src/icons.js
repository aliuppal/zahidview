// Monoline 1.6px-stroke icons, drawn on a 24px grid, colored by currentColor.
const s = (body) => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const icons = {
  cursor: s('<path d="M12 3v18M3 12h18"/>'),
  trend: s('<path d="M4 19 20 5"/><circle cx="4" cy="19" r="1.6"/><circle cx="20" cy="5" r="1.6"/>'),
  ray: s('<path d="M5 18 21 6"/><circle cx="5" cy="18" r="1.6"/>'),
  hline: s('<path d="M3 12h18"/><circle cx="12" cy="12" r="1.6"/>'),
  vline: s('<path d="M12 3v18"/><circle cx="12" cy="12" r="1.6"/>'),
  rect: s('<rect x="4" y="6" width="16" height="12" rx="1"/>'),
  fib: s('<path d="M3 5h18M3 9.5h18M3 14h18M3 19h18"/>'),
  measure: s('<path d="M5 19 19 5M8 5h11v11"/>'),
  long: s('<path d="M4 18h16"/><rect x="4" y="5" width="16" height="8" rx="1" opacity=".55"/><path d="m9 10 3-3 3 3M12 7v8"/>'),
  short: s('<path d="M4 6h16"/><rect x="4" y="11" width="16" height="8" rx="1" opacity=".55"/><path d="m9 14 3 3 3-3M12 17V9"/>'),
  gold: s('<path d="M3 19h18M5 19l2-6h4l2 6M11 19l2-6h4l2 6M8 13l2-6h4l2 6"/>'),
  eraser: s('<path d="m7 20-3.5-3.5a1.5 1.5 0 0 1 0-2.1L13 4.9a1.5 1.5 0 0 1 2.1 0l4 4a1.5 1.5 0 0 1 0 2.1L10.5 20H20"/><path d="m9 11 6 6"/>'),
  trash: s('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>'),
  search: s('<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>'),
  candles: s('<path d="M8 3v3M8 16v5M16 5v5M16 17v3"/><rect x="5.5" y="6" width="5" height="10" rx=".5"/><rect x="13.5" y="10" width="5" height="7" rx=".5"/>'),
  indicators: s('<path d="M3 17c3-6 5-9 8-4s5 2 10-6"/><path d="M3 21h18"/>'),
  bell: s('<path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15z"/><path d="M10 21h4"/>'),
  camera: s('<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>'),
  sun: s('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'),
  moon: s('<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>'),
  expand: s('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>'),
  panel: s('<rect x="3" y="4" width="18" height="16" rx="1.5"/><path d="M15 4v16"/>'),
  plus: s('<path d="M12 5v14M5 12h14"/>'),
  close: s('<path d="M6 6l12 12M18 6 6 18"/>'),
  chevron: s('<path d="m6 9 6 6 6-6"/>'),
};

export const toolList = [
  { id: 'cursor', label: 'Crosshair', key: 'Esc' },
  { id: 'trend', label: 'Trend line', key: 'Alt+T' },
  { id: 'ray', label: 'Ray', key: 'Alt+Y' },
  { id: 'hline', label: 'Horizontal line', key: 'Alt+H' },
  { id: 'vline', label: 'Vertical line', key: 'Alt+V' },
  { id: 'rect', label: 'Rectangle', key: 'Alt+R' },
  { id: 'fib', label: 'Fib retracement', key: 'Alt+F' },
  { id: 'measure', label: 'Measure', key: 'Alt+M' },
  { id: 'long', label: 'Long position', key: 'Alt+L' },
  { id: 'short', label: 'Short position', key: 'Alt+S' },
  { id: 'eraser', label: 'Eraser (click a drawing)', key: 'Alt+E' },
];
