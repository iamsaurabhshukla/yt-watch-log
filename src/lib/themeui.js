import { h, s } from './dom.js';
import { setPref, currentTheme } from './theme.js';

export function themeIcon(theme) {
  const a = { viewBox: '0 0 24 24', 'aria-hidden': 'true' };
  if (theme === 'dark') return s('svg', a, s('path', { d: 'M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5a8.5 8.5 0 1 0 10.7 10.7z' }));
  return s('svg', a, s('circle', { cx: 12, cy: 12, r: 4 }), ...[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => s('line', { x1: 12, y1: 2.5, x2: 12, y2: 5, transform: `rotate(${deg} 12 12)` })));
}

/**
 * Switches between light and dark, based on what is ON SCREEN, so every click visibly does something.
 * ("Follow the computer" stays available under Settings.) onChange runs after the theme is applied.
 */
export function themeButton(onChange) {
  const shown = currentTheme();
  const next = shown === 'dark' ? 'light' : 'dark';
  return h('button', { class: 'btn themebtn', type: 'button', title: `Switch to ${next} theme`, 'aria-label': `Switch to ${next} theme`,
    onclick: () => { setPref(next); onChange(); } }, themeIcon(shown));
}
