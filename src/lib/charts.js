// Small hand-written SVG charts. No libraries, no inline style attributes (extension CSP).
// Structural colours (grid, lanes, axis text) come from CSS classes so they follow the theme;
// series colours are passed in by the caller (already adjusted for the current theme).

import { h, s } from './dom.js';
import { fmtDur, fmtClock } from './time.js';
export { GROUP_COLOR } from './theme.js';

const TIME_STEPS = [60, 300, 600, 900, 1800, 3600, 7200, 10800, 21600, 43200, 86400];
const COUNT_STEPS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 5000];
const step = (max, steps, ticks = 4) => steps.find((x) => x >= max / ticks) || steps[steps.length - 1];
const timeLabel = (sec) => (sec >= 3600 ? `${Math.round((sec / 3600) * 10) / 10}h` : `${Math.round(sec / 60)}m`);

/** Rectangle with only the top corners rounded. */
function topRounded(x, y, w, h, r) {
  if (r <= 0) return `M${x} ${y}h${w}v${h}h${-w}z`;
  return `M${x} ${y + h}V${y + r}Q${x} ${y} ${x + r} ${y}H${x + w - r}Q${x + w} ${y} ${x + w} ${y + r}V${y + h}z`;
}

/**
 * One chart for everything: stacked columns.
 *   items: [{label, tip, parts:[{value, color}]}]
 *   unit:  'time' (values are seconds) | 'count' | 'percent' (each column is scaled to 100%)
 *   goal:  seconds, draws a dashed goal line (time only)
 */
export function columns({ items, unit = 'time', goal = 0, height = 220, width = 720, aria = 'Chart' }) {
  const W = width, L = unit === 'time' ? 40 : 36, R = 8, T = 10, B = 24;
  const innerW = W - L - R, innerH = height - T - B;
  const data = items.map((it) => {
    const total = it.parts.reduce((a, p) => a + p.value, 0);
    const parts = unit === 'percent' ? it.parts.map((p) => ({ ...p, value: total > 0 ? (p.value / total) * 100 : 0 })) : it.parts;
    return { ...it, parts, total };
  });
  let top, tick, label;
  if (unit === 'percent') { top = 100; tick = 25; label = (v) => `${v}%`; }
  else if (unit === 'count') { const m = Math.max(1, ...data.map((d) => d.total)); tick = step(m, COUNT_STEPS); top = Math.ceil(m / tick) * tick; label = (v) => String(v); }
  else { const m = Math.max(60, goal * 1.1, ...data.map((d) => d.total)); tick = step(m, TIME_STEPS); top = Math.ceil(m / tick) * tick; label = timeLabel; }

  const svg = s('svg', { viewBox: `0 0 ${W} ${height}`, role: 'img', class: 'chart', 'aria-label': aria });
  for (let v = 0; v <= top; v += tick) {
    const y = T + innerH - (v / top) * innerH;
    svg.append(s('line', { class: 'gl', x1: L, x2: W - R, y1: y, y2: y }));
    svg.append(s('text', { x: L - 6, y: y + 4, 'text-anchor': 'end', class: 'axis' }, label(v)));
  }
  const n = Math.max(1, data.length);
  const slot = innerW / n, bw = Math.max(2, Math.min(44, slot * 0.72));
  const every = Math.ceil(n / 12);
  data.forEach((d, i) => {
    const x = L + i * slot + (slot - bw) / 2;
    const g = s('g', { class: 'col', 'data-tip': d.tip || '', role: 'img', 'aria-label': (d.tip || d.label || '').replace(/\n/g, '. ') });
    g.append(s('rect', { class: 'hit', x: L + i * slot, y: T, width: slot, height: innerH }));
    const shown = d.parts.filter((p) => p.value > 0);
    let y = T + innerH;
    shown.forEach((p, pi) => {
      const hh = Math.max(1, (p.value / top) * innerH);
      y -= hh;
      if (pi === shown.length - 1) g.append(s('path', { class: 'seg', d: topRounded(x, y, bw, hh, Math.min(4, bw / 2, hh)), fill: p.color }));
      else g.append(s('rect', { class: 'seg', x, y, width: bw, height: hh, fill: p.color }));
    });
    svg.append(g);
    if (i % every === 0) svg.append(s('text', { x: x + bw / 2, y: height - 7, 'text-anchor': 'middle', class: 'axis' }, d.label));
  });
  if (unit === 'time' && goal > 0) {
    const y = T + innerH - (goal / top) * innerH;
    svg.append(s('line', { class: 'goalln', x1: L, x2: W - R, y1: y, y2: y }));
    svg.append(s('text', { x: W - R, y: y - 4, 'text-anchor': 'end', class: 'axis goal' }, 'goal'));
  }
  return svg;
}

/** matrix[weekday 0=Sun][hour] seconds. Rows ordered from `weekStart`. */
export function heatmap(matrix, weekStart = 1) {
  const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const L = 34, cw = 26, ch = 18, T = 16;
  const W = L + cw * 24 + 4, H = T + ch * 7 + 4;
  const max = Math.max(1, ...matrix.flat());
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', class: 'chart', 'aria-label': 'When you watch: weekday by hour' });
  for (let hr = 0; hr < 24; hr += 3) svg.append(s('text', { x: L + hr * cw + 2, y: 10, class: 'axis' }, String(hr).padStart(2, '0')));
  for (let r = 0; r < 7; r++) {
    const wd = (weekStart + r) % 7;
    svg.append(s('text', { x: L - 6, y: T + r * ch + 13, 'text-anchor': 'end', class: 'axis' }, names[wd]));
    for (let hr = 0; hr < 24; hr++) {
      const v = matrix[wd][hr];
      const a = v <= 0 ? 1 : 0.14 + 0.86 * Math.sqrt(v / max);
      svg.append(s('rect', { class: v > 0 ? 'heat' : 'cell0', x: L + hr * cw + 1, y: T + r * ch + 1, width: cw - 2, height: ch - 2, rx: 3, 'fill-opacity': a.toFixed(2),
        'data-tip': `${names[wd]} ${String(hr).padStart(2, '0')}:00\n${v > 0 ? fmtDur(v) + ' in total' : 'Nothing played'}` }));
    }
  }
  return svg;
}

/** lanes: [{label, items:[{start,end,color,tip}]}]; gaps: [{start,end,tip}] */
export function dayTimeline({ lanes, dayStart, dayEnd, gaps = [], hour12 = false }) {
  const W = 720, L = 86, R = 8, T = 18, laneH = 20, pad = 8;
  const H = T + Math.max(1, lanes.length) * (laneH + pad) + 4;
  const span = dayEnd - dayStart;
  const x = (t) => L + ((Math.min(dayEnd, Math.max(dayStart, t)) - dayStart) / span) * (W - L - R);
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', class: 'chart', 'aria-label': 'Timeline of the day' });
  for (let hr = 0; hr <= 24; hr += 3) {
    const xx = L + (hr / 24) * (W - L - R);
    svg.append(s('line', { class: 'gl', x1: xx, x2: xx, y1: T - 4, y2: H - 2 }));
    if (hr < 24) svg.append(s('text', { x: xx + 3, y: 11, class: 'axis' }, hour12 ? `${hr % 12 || 12}${hr < 12 ? 'a' : 'p'}` : String(hr).padStart(2, '0')));
  }
  if (!lanes.length) svg.append(s('text', { x: L, y: T + 14, class: 'axis' }, 'Nothing recorded'));
  lanes.forEach((lane, i) => {
    const y = T + i * (laneH + pad);
    svg.append(s('rect', { class: 'lane', x: L, y, width: W - L - R, height: laneH, rx: 4 }));
    svg.append(s('text', { x: L - 8, y: y + 14, 'text-anchor': 'end', class: 'axis' }, lane.label));
    for (const it of lane.items) {
      const x1 = x(it.start), x2 = x(it.end);
      svg.append(s('rect', { class: 'tl', x: x1, y, width: Math.max(1.5, x2 - x1), height: laneH, rx: 2, fill: it.color, 'data-tip': it.tip }));
    }
  });
  for (const g of gaps) {
    svg.append(s('rect', { x: x(g.start), y: T - 2, width: Math.max(2, x(g.end) - x(g.start)), height: H - T, fill: '#ef4444', 'fill-opacity': 0.16, 'data-tip': g.tip }));
  }
  return svg;
}

/** Single-row stacked bar (popup): [{value,color,label}] */
export function stackedRow(parts) {
  const total = parts.reduce((a, p) => a + p.value, 0);
  const row = h('div', { class: 'srow', role: 'img', 'aria-label': 'Split by category' });
  if (total <= 0) { row.classList.add('empty'); return row; }
  for (const p of parts) {
    if (p.value <= 0) continue;
    const seg = h('span', { title: `${p.label}: ${fmtDur(p.value)}` });
    seg.style.width = `${(p.value / total) * 100}%`;
    seg.style.background = p.color;
    row.append(seg);
  }
  return row;
}

export { fmtClock };
