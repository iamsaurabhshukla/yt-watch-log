import { s } from './dom.js';

const P = {
  today: '<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M4 10h16M9 3v4M15 3v4"/>',
  trends: '<path d="M4 17l5-6 4 3 7-8"/><path d="M4 21h16"/>',
  insights: '<path d="M6 20v-8M12 20V5M18 20v-5"/>',
  categories: '<path d="M3.5 12.5V4.5h8l9 9-8 8z"/><circle cx="8" cy="9" r="1.2"/>',
  log: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/>',
  settings: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  calendar: '<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M4 10h16M9 3v4M15 3v4"/>',
  prev: '<path d="M14.5 6l-6 6 6 6"/>',
  next: '<path d="M9.5 6l6 6-6 6"/>',
  download: '<path d="M12 4v11M7.5 11l4.5 4.5L16.5 11M5 20h14"/>'
};

/** Small stroke icon (inherits colour from the text). */
export function icon(name) {
  const svg = s('svg', { viewBox: '0 0 24 24', class: 'ico', 'aria-hidden': 'true', focusable: 'false' });
  const doc = new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg">${P[name] || ''}</svg>`, 'image/svg+xml');
  for (const node of doc.documentElement.children) svg.append(document.importNode(node, true));
  return svg;
}
