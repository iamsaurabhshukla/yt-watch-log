// Theme: 'system' | 'light' | 'dark'. The choice is kept in localStorage (synchronous, so the page can
// paint in the right theme immediately). Chart colours that are passed as attributes come from here.

const KEY = 'ywl-theme';
export const PREFS = ['system', 'light', 'dark'];
export const PREF_LABEL = { system: 'System', light: 'Light', dark: 'Dark' };

const LIGHT = { watching: '#2563eb', background: '#8b5cf6', paused: '#e0a526', other: '#cbd5df' };
const DARK = { watching: '#5b9cff', background: '#a78bfa', paused: '#f0b44c', other: '#4a586b' };

/** Live object: read it at paint time. */
export const GROUP_COLOR = { ...LIGHT };
let current = 'light';

export function getPref() {
  try { const v = localStorage.getItem(KEY); return PREFS.includes(v) ? v : 'system'; } catch { return 'system'; }
}

export function resolveTheme(pref = getPref()) {
  if (pref === 'light' || pref === 'dark') return pref;
  try { return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'; } catch { return 'light'; }
}

export function currentTheme() { return current; }

/** Applies a preference (or 'light'/'dark' directly) to the document and the chart palette. */
export function applyTheme(pref = getPref()) {
  current = resolveTheme(pref);
  Object.assign(GROUP_COLOR, current === 'dark' ? DARK : LIGHT);
  if (typeof document !== 'undefined') document.documentElement.setAttribute('data-theme', current);
  return current;
}

export function setPref(pref) {
  try { localStorage.setItem(KEY, pref); } catch { /* private mode: still apply for this session */ }
  return applyTheme(pref);
}

export function nextPref(pref = getPref()) { return PREFS[(PREFS.indexOf(pref) + 1) % PREFS.length]; }

/** Calls cb when the OS theme changes while the preference is 'system'. */
export function onSystemChange(cb) {
  try {
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
      if (getPref() === 'system') { applyTheme('system'); cb(); }
    });
  } catch { /* no matchMedia */ }
}

/** Keeps every open page in step: theme changed in another page (popup <-> dashboard) or by the computer. */
export function onThemeChange(cb) {
  window.addEventListener('storage', (e) => { if (e.key === KEY || e.key === null) { applyTheme(); cb(); } });
  onSystemChange(cb);
}

// ---- colour adjustment: user-chosen category colours stay readable on dark backgrounds
function hexToHsl(hex) {
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  let h = 0, s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h /= 6;
  }
  return [h, s, l];
}
function hslToHex(h, s, l) {
  const f = (p, q, t) => { if (t < 0) t += 1; if (t > 1) t -= 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const to = (x) => Math.round(x * 255).toString(16).padStart(2, '0');
  return `#${to(f(p, q, h + 1 / 3))}${to(f(p, q, h))}${to(f(p, q, h - 1 / 3))}`;
}

/** Colour to DRAW with in the current theme (the stored colour is never changed). */
export function displayColor(hex) {
  if (current !== 'dark' || !/^#[0-9a-fA-F]{6}$/.test(hex)) return hex;
  const [h, s, l] = hexToHsl(hex);
  return hslToHex(h, Math.min(0.62, s), Math.min(0.68, Math.max(l, 0.58)));
}
