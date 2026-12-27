// Dashboard: Today · Trends · Insights · Categories · Log · Settings.
// Speed rule: data is loaded once per page change; changing a setting (a category, a channel, a theme ...)
// recomputes from the cached data and repaints at once, then saves in the background.

import { h, mount, debounce } from './lib/dom.js';
import { icon } from './lib/icons.js';
import { previousDay, deltaText } from './lib/compare.js';
import * as db from './lib/db.js';
import { loadRange, ask } from './lib/loader.js';
import { loadSettings, saveSettings, normalizeSettings, categoryInfo, assignChannel, UNCATEGORIZED, UNCAT_COLOR, TEMPLATES } from './lib/settings.js';
import { LEVELS, LEVEL_LABEL } from './lib/classifier.js';
import { toPieces, analyze, buildSessions, lanesForDay, activeDays, GROUP_LABEL, GROUP_OF, BUCKET_LABEL } from './lib/aggregate.js';
import { buildCSV, DATASETS, eventLabel, urlOf } from './lib/exporter.js';
import { buildBackup, validateBackup } from './lib/backup.js';
import { columns, heatmap, dayTimeline } from './lib/charts.js';
import { GROUP_COLOR, displayColor, applyTheme, getPref, setPref, onThemeChange, PREFS, PREF_LABEL } from './lib/theme.js';
import { statusLine } from './lib/status.js';
import { isLocked, channelKeyFrom } from './lib/lock.js';
import { themeButton } from './lib/themeui.js';
import { localDateKey, startOfLocalDay, addLocalDays, parseDateKey, fmtDur, fmtClock, fmtDateLabel } from './lib/time.js';

const VIEWS = [['today', 'Today'], ['trends', 'Trends'], ['insights', 'Insights'], ['categories', 'Categories'], ['lock', 'Lock'], ['log', 'Log'], ['settings', 'Settings']];
const $ = (id) => document.getElementById(id);
const todayKey = () => localDateKey(Date.now());

const S = {
  view: 'today', settings: null, tracking: true, day: todayKey(),
  range: { preset: '7', customFrom: '', customTo: '' },
  data: null, lock: null, info: null, prev: null, search: '', logLimit: 40, showAllVideos: false, dataset: 'sessions', kwOpen: new Set()
};
let token = 0;

// ------------------------------------------------------------------ helpers
const catInfo = (id) => {
  const c = categoryInfo(S.settings, id);
  return { ...c, color: displayColor(id === UNCATEGORIZED ? UNCAT_COLOR : c.color) };
};
const conf = (c) => Math.min(99, Math.round(c * 100));
const pct = (v, t) => (t > 0 ? `${Math.round((v / t) * 100)}%` : '0%');
const clock = (ms) => fmtClock(ms, S.settings.hour12);
const el = (tag, cls, ...kids) => h(tag, { class: cls }, ...kids);
const short = (t, n = 28) => (t.length > n ? t.slice(0, n - 1) + '…' : t);

let flashTimer = 0;
function flash(msg, err = false, action = null) {
  const t = $('toast');
  t.textContent = '';
  t.append(h('span', null, msg));
  if (action) t.append(h('button', { class: 'btn small', onclick: () => { t.className = ''; action.fn(); } }, action.label));
  t.className = 'on' + (err ? ' err' : '') + (action ? ' act' : '');
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => { t.className = ''; }, action ? 7000 : 1900);
}

function download(name, text, mime = 'text/csv;charset=utf-8', bom = true) {
  const url = URL.createObjectURL(new Blob([bom ? '\ufeff' + text : text], { type: mime }));
  const a = h('a', { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 15000);
}

function select(options, current, onchange, label) {
  const sel = h('select', { 'aria-label': label }, options.map(([v, l]) => h('option', { value: v, selected: String(v) === String(current) }, l)));
  sel.addEventListener('change', () => onchange(sel.value));
  return sel;
}
function sw(checked, onchange, label) {
  const i = h('input', { type: 'checkbox', checked, 'aria-label': label });
  i.addEventListener('change', () => onchange(i.checked));
  return h('label', { class: 'switch' }, i, h('span'));
}

// ------------------------------------------------------------------ data + settings
function compute(raw, from, to) {
  const pieces = toPieces(raw.segs, from, to);
  return { ...raw, from, to, pieces, analysis: analyze(pieces, raw.videos, S.settings, { from, to }), sessions: buildSessions(pieces, raw.videos, S.settings) };
}
async function load(from, to) { S.data = compute(await loadRange(from, to), from, to); return S.data; }
const recompute = () => { if (S.data) S.data = compute(S.data, S.data.from, S.data.to); };

function rangeBounds() {
  const now = Date.now(), today = startOfLocalDay(now), d = new Date(now), r = S.range;
  const end = addLocalDays(today, 1);
  const n = { 7: 7, 14: 14, 30: 30, 90: 90 }[r.preset];
  if (n) return [addLocalDays(today, -(n - 1)), end];
  if (r.preset === 'month') return [new Date(d.getFullYear(), d.getMonth(), 1).getTime(), end];
  if (r.preset === 'lastmonth') return [new Date(d.getFullYear(), d.getMonth() - 1, 1).getTime(), new Date(d.getFullYear(), d.getMonth(), 1).getTime()];
  if (r.preset === 'custom') {
    const a = parseDateKey(r.customFrom), b = parseDateKey(r.customTo);
    if (a != null && b != null && b >= a) return [a, addLocalDays(b, 1)];
  }
  return [addLocalDays(today, -6), end];
}

let settingsDirty = false;
const persistSettings = debounce(async () => {
  try { await saveSettings(S.settings); settingsDirty = false; await ask({ type: 'applySettings' }); flash('Saved'); } catch { flash('Could not save settings', true); }
}, 300);
const markDirty = () => { settingsDirty = true; persistSettings(); };

/** Change a setting: apply + repaint immediately, save in the background. */
function updateSettings(fn, after) {
  fn(S.settings);
  S.settings = normalizeSettings(S.settings);
  recompute();
  markDirty();
  if (after) after(); else paint();
}

/** Set (or clear with 'auto') the category of one video, and offer to apply it to the whole channel. */
function setVideoCategory(v, val, after) {
  updateSettings((st) => { if (val === 'auto') delete st.videoOverrides[v.videoId]; else st.videoOverrides[v.videoId] = val; }, after);
  if (val !== 'auto' && val !== UNCATEGORIZED && (v.channel || v.channelKey)) {
    flash(`Moved to ${catInfo(val).name}`, false, {
      label: `All from ${short(v.channel || v.channelKey, 18)}`,
      fn: () => updateSettings((st) => { assignChannel(st, { channelKey: v.channelKey, channel: v.channel }, val); delete st.videoOverrides[v.videoId]; }, after)
    });
  }
}

function exportDataset(kind) {
  const d = S.data;
  const r = buildCSV(kind, { pieces: d.pieces, analysis: d.analysis, sessions: d.sessions, videos: d.videos, events: d.events, settings: S.settings, from: d.from, to: d.to });
  download(r.filename, r.text);
  flash(`Downloaded ${r.count} rows`);
}

// ------------------------------------------------------------------ shared pieces
function catBars(analysis) {
  const list = analysis.cats.filter((c) => c.play > 0).map((c) => ({ ...catInfo(c.id), value: c.play }));
  if (!list.length) return el('div', 'empty', 'Nothing played in this period.');
  return bars(list);
}
function bars(items) {
  if (!items.length) return el('div', 'empty', 'Nothing yet.');
  const max = Math.max(...items.map((x) => x.value)), total = items.reduce((a, x) => a + x.value, 0);
  return el('div', 'cbars', items.map((x) => el('div', 'cbar',
    el('div', 'name', h('i', { class: 'dot', style: { background: x.color } }), h('span', { title: x.name }, x.name)),
    el('div', 'track', h('div', { class: 'fill', style: { width: `${(x.value / max) * 100}%`, background: x.color } })),
    el('div', 'val num', fmtDur(x.value), h('small', null, pct(x.value, total))))));
}

function catChip(id) {
  const c = catInfo(id);
  return h('span', { class: 'chip' }, h('i', { class: 'dot', style: { background: c.color } }), c.name);
}

/** A category chip you can click to change. `v` needs videoId, channel, channelKey, cat, catSource, catConf, catReasons. */
function catPicker(v, after) {
  const opts = [...S.settings.categories.map((c) => [c.id, c.name]), [UNCATEGORIZED, 'Uncategorized']];
  if (v.catSource === 'video') opts.push(['auto', '↺ Back to automatic']);
  const sel = select(opts, v.cat, (val) => setVideoCategory(v, val, after), `Category of ${v.title || 'video'}`);
  const tag = v.catSource === 'auto'
    ? h('span', { class: 'autotag', title: `Sorted automatically (${conf(v.catConf)}% sure): ${(v.catReasons || []).join('; ')}. Change it any time.` }, `auto ${conf(v.catConf)}%`)
    : v.catSource === 'video' ? h('span', { class: 'autotag you', title: 'You chose this' }, 'you') : null;
  return [h('label', { class: 'catpick' }, h('i', { class: 'dot', style: { background: catInfo(v.cat).color } }), sel), tag];
}

function videoRow(v, max, extra, picker) {
  const title = v.title || 'Untitled video';
  return h('li', { class: 'vrow' },
    h('div', null,
      v.videoId ? h('a', { class: 'vtitle', href: urlOf(v.videoId, v.page), target: '_blank', rel: 'noopener noreferrer' }, title) : h('span', { class: 'vtitle' }, title),
      h('div', { class: 'vmeta' }, picker ? picker(v) : catChip(v.cat), v.channel ? h('span', null, v.channel) : null, extra)),
    h('div', { class: 'vtime num' }, fmtDur(v.play)),
    h('div', { class: 'vbar' }, h('i', { style: { width: `${max > 0 ? (v.play / max) * 100 : 0}%`, background: catInfo(v.cat).color } })));
}

const PRESETS = [['7', '7 days'], ['30', '30 days'], ['90', '90 days'], ['month', 'This month'], ['lastmonth', 'Last month'], ['custom', 'Custom']];

function rangeBar({ exportable }) {
  const bar = el('div', 'bar');
  const seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Period' }, PRESETS.map(([v, label]) => h('button', {
    type: 'button', 'aria-pressed': String(S.range.preset === v),
    onclick: () => {
      S.range.preset = v;
      if (v === 'custom' && !S.range.customFrom) { const [f, t] = rangeBounds(); S.range.customFrom = localDateKey(f); S.range.customTo = localDateKey(t - 1); }
      render();
    } }, label)));
  bar.append(seg);
  if (S.range.preset === 'custom') {
    const mk = (key) => { const i = h('input', { type: 'date', value: S.range[key], max: todayKey(), 'aria-label': key === 'customFrom' ? 'From' : 'To' }); i.addEventListener('change', () => { S.range[key] = i.value; render(); }); return i; };
    bar.append(el('div', 'exp', mk('customFrom'), h('span', { class: 'muted' }, 'to'), mk('customTo')));
  }
  bar.append(el('span', 'sp'));
  if (exportable) {
    bar.append(el('div', 'exp',
      select(DATASETS.map((d) => [d.id, d.label]), S.dataset, (v) => { S.dataset = v; }, 'What to export'),
      h('button', { class: 'btn primary', onclick: () => exportDataset(S.dataset) }, 'Download CSV'),
      h('button', { class: 'btn', onclick: () => window.print() }, 'Print')));
  }
  return bar;
}

const legend = (items) => el('div', 'legend', ...items.map((x) => h('span', null, h('i', { class: 'dot', style: { background: x.color } }), x.name)));
const orderedCats = () => [...S.settings.categories.map((c) => c.id), UNCATEGORIZED];
const catParts = (map) => orderedCats().map((id) => ({ value: map[id] || 0, color: catInfo(id).color }));
const presentCats = (maps) => orderedCats().filter((id) => maps.some((m) => (m[id] || 0) > 0)).map((id) => ({ name: catInfo(id).name, color: catInfo(id).color }));

// ------------------------------------------------------------------ TODAY
function dayVideos(d) {
  const per = new Map();
  for (const r of d.sessions) {
    let v = per.get(r.videoId);
    if (!v) { v = { videoId: r.videoId, title: r.title, channel: r.channel, channelKey: r.channelKey, cat: r.cat, catSource: r.catSource, catConf: r.catConf, catReasons: r.catReasons, page: r.page, play: 0, background: 0, paused: 0, first: Infinity, last: 0 }; per.set(r.videoId, v); }
    v.play += r.play; v.background += r.background; v.paused += r.paused;
    v.first = Math.min(v.first, r.firstPlay ?? r.start); v.last = Math.max(v.last, r.lastPlay ?? r.end);
  }
  const all = [...per.values()];
  return { played: all.filter((v) => v.play >= 1).sort((a, b) => b.play - a.play), openOnly: all.filter((v) => v.play < 1).length };
}

async function loadToday() {
  const a = parseDateKey(S.day);
  await load(a, addLocalDays(a, 1));
  S.prev = await previousDay(a, Date.now()).catch(() => null);
}

function paintToday() {
  const d = S.data, A = d.analysis, T = A.totals, isToday = S.day === todayKey();
  const goal = S.settings.goalMinutes * 60, dayStart = d.from, dayEnd = d.to;
  const line = isToday ? statusLine(d.live ? d.live.open : [], S.tracking, d.videos) : null;
  const title = new Date(dayStart).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });

  const dateInput = h('input', { type: 'date', class: 'dateinp', value: S.day, max: todayKey(), 'aria-hidden': 'true', tabindex: '-1' });
  dateInput.addEventListener('change', () => { if (parseDateKey(dateInput.value) != null) { S.day = dateInput.value; render(); } });
  const pick = () => { try { dateInput.showPicker(); } catch { dateInput.focus(); } };
  const daybar = el('div', 'daybar',
    el('div', 'daynav',
      h('button', { class: 'btn icon', 'aria-label': 'Previous day', title: 'Previous day', onclick: () => { S.day = localDateKey(addLocalDays(dayStart, -1)); render(); } }, icon('prev')),
      h('h1', null, title),
      h('button', { class: 'btn icon', 'aria-label': 'Next day', title: 'Next day', disabled: isToday, onclick: () => { S.day = localDateKey(addLocalDays(dayStart, 1)); render(); } }, icon('next'))),
    el('div', 'dayact',
      el('span', 'dateWrap', h('button', { class: 'btn', onclick: pick }, 'Pick a day'), dateInput),
      isToday ? null : h('button', { class: 'btn', onclick: () => { S.day = todayKey(); render(); } }, 'Back to today'),
      h('button', { class: 'btn', onclick: () => exportDataset('sessions') }, 'Export day')));

  // The day in plain sentences.
  const delta = deltaText(T.play, S.prev, fmtDur, isToday);
  const goalLine = !goal ? '' : T.play > goal ? `That is ${fmtDur(T.play - goal)} over your ${S.settings.goalMinutes}-minute goal. ` : `You have ${fmtDur(goal - T.play)} left of your ${S.settings.goalMinutes}-minute goal. `;
  const hero = el('section', 'hero',
    h('h2', { class: 'headline' }, T.play ? ['You played ', el('span', 'big num', fmtDur(T.play)), isToday ? ' today.' : ' that day.'] : ['Nothing played ', el('span', 'big', isToday ? 'yet today.' : 'that day.')]),
    goalLine || delta ? el('p', 'lede', goalLine, delta && (T.play || delta.arrow !== '→') ? `${delta.text}.` : '') : null,
    goal ? h('div', { class: 'goal' + (T.play > goal ? ' over' : '') }, h('i', { style: { width: `${Math.min(100, (T.play / goal) * 100)}%` } })) : null,
    line ? el('div', 'now', h('i', { class: 'dot', style: { background: line.color } }), h('span', null, line.text)) : null);

  const catCard = el('section', 'card', h('h2', null, 'By category'), catBars(A));

  const dv = dayVideos(d);
  const newestFirst = dv.played.slice().sort((x, y) => y.last - x.last);
  const shown = S.showAllVideos ? newestFirst : newestFirst.slice(0, 12);
  const vidCard = el('section', 'card', h('h2', null, 'What you watched'),
    dv.played.length > 12 ? h('button', { class: 'btn small more', onclick: () => { S.showAllVideos = !S.showAllVideos; paint(); } }, S.showAllVideos ? 'Show the latest 12' : `Show all ${dv.played.length}`) : null,
    shown.length ? h('ol', { class: 'ledger' }, shown.map((v) => h('li', { class: 'entry' },
      el('div', 'at num', clock(v.first), h('small', null, clock(v.last))),
      h('div', null,
        h('a', { class: 'vtitle', href: urlOf(v.videoId, v.page), target: '_blank', rel: 'noopener noreferrer' }, v.title || 'Untitled video'),
        el('div', 'vmeta', catPicker(v), v.channel ? h('span', null, v.channel) : null, v.background >= 60 ? h('span', null, `${fmtDur(v.background)} in background`) : null)),
      el('div', 'len num', fmtDur(v.play))))) : el('div', 'empty', 'No videos played.'),
    dv.openOnly ? el('p', 'hint', `${dv.openOnly} more video${dv.openOnly > 1 ? 's were' : ' was'} opened but not played.`) : null);

  const lanesAll = lanesForDay(d.pieces, S.day);
  const lanes = lanesAll.slice(0, 10).map((l, i) => ({
    label: `Tab ${i + 1}`,
    items: l.items.map((p) => ({ start: p.start, end: p.end, color: GROUP_COLOR[GROUP_OF[p.bucket]],
      tip: `${clock(p.start)} to ${clock(p.end)}\n${BUCKET_LABEL[p.bucket]}${d.videos.get(p.videoId) ? '\n' + d.videos.get(p.videoId).title : ''}` }))
  }));
  const gaps = d.events.filter((e) => ['gap', 'tracking_off', 'tab_gap'].includes(e.type) && e.end - e.start >= 60000)
    .map((e) => ({ start: Math.max(e.start, dayStart), end: Math.min(e.end, dayEnd), tip: `${eventLabel(e.type)}: ${clock(e.start)}–${clock(e.end)}` })).filter((g) => g.end > g.start);
  const tlCard = el('section', 'card',
    el('div', 'split num', ...['watching', 'background', 'paused'].map((g) => h('span', null, h('i', { class: 'dot', style: { background: GROUP_COLOR[g] } }), GROUP_LABEL[g], h('b', null, fmtDur(T[g]))))),
    el('div', 'hd', h('h2', null, 'Your day'), el('div', 'legend',
      gaps.length ? h('span', null, h('i', { class: 'dot', style: { background: '#f5a3a3' } }), 'Tracking not running') : null)),
    el('div', 'xscroll', dayTimeline({ lanes, dayStart, dayEnd, gaps, hour12: S.settings.hour12 })),
    lanesAll.length > 10 ? el('p', 'hint', `Showing the first 10 of ${lanesAll.length} tabs.`) : null);

  const bedOn = S.settings.bedStart !== S.settings.bedEnd;
  const facts = [['Lecture time at your speed', fmtDur(T.media)], ['All tabs together', fmtDur(T.union)],
    ['Videos played', `${A.videoCount}${A.shortCount ? ` (${A.shortCount} Shorts)` : ''}`], ['Ads', fmtDur(T.ad)],
    ['Playing while away from the keyboard', fmtDur(T.away)], bedOn ? ['Played after bedtime', fmtDur(T.late)] : null].filter(Boolean);
  const factCard = el('section', 'card', h('h2', null, 'Details'), h('dl', { class: 'facts num' }, facts.map(([k, v]) => h('div', null, h('dt', null, k), h('dd', null, v)))));

  const welcome = d.videos.size === 0 && T.open === 0
    ? el('section', 'card welcome', h('h2', null, 'Start by watching something'),
      h('p', null, 'Open any YouTube video in this browser and this page fills in by itself. Everything stays on this computer, and you can pause tracking with the switch at the top.'))
    : null;
  return [daybar, hero, welcome, tlCard, vidCard, catCard, factCard];
}

// ------------------------------------------------------------------ TRENDS
async function loadRangeView() { const [f, t] = rangeBounds(); await load(f, t); }

function paintTrends() {
  const d = S.data, A = d.analysis, T = A.totals;
  const elapsed = Math.max(1, activeDays(A, todayKey()).length);
  const bedOn = S.settings.bedStart !== S.settings.bedEnd;
  const tiles = el('div', 'tiles',
    ...[['Total playing', fmtDur(T.play), `${fmtDur(T.media)} of lecture time`], ['Daily average', fmtDur(T.play / elapsed), `over ${elapsed} day${elapsed > 1 ? 's' : ''}`],
      ['Videos', String(A.videoCount), A.shortCount ? `${A.shortCount} Shorts` : 'played'], bedOn ? ['After bedtime', fmtDur(T.late), `${S.settings.bedStart}:00 to ${S.settings.bedEnd}:00`] : ['Paused but open', fmtDur(T.paused), 'a video was loaded']]
      .map(([k, v, sub]) => el('div', 'tile', el('div', 'k', k), el('div', 'v num', v), el('div', 's', sub))));

  const items = A.days.map((x) => {
    const lines = orderedCats().filter((id) => (x.cats[id] || 0) > 0).map((id) => `${catInfo(id).name} ${fmtDur(x.cats[id])}`);
    const dt = new Date(parseDateKey(x.date));
    return { parts: catParts(x.cats), label: A.days.length <= 10 ? dt.toLocaleDateString(undefined, { weekday: 'short' }) + ' ' + dt.getDate() : dt.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }),
      tip: `${fmtDateLabel(x.date)}: ${fmtDur(x.play)}${lines.length ? '\n' + lines.join(' · ') : ''}` };
  });
  const chans = [];
  for (const c of A.cats) for (const x of c.channels.values()) chans.push({ name: x.name, value: x.play, color: catInfo(c.id).color });
  chans.sort((a, b) => b.value - a.value);
  const top = A.videos.filter((v) => v.play > 0).slice(0, 5);

  return [rangeBar({ exportable: true }), tiles,
    el('section', 'card', h('h2', null, 'Time by category'), catBars(A)),
    el('section', 'card', el('div', 'hd', h('h2', null, 'Each day'), legend(presentCats(A.days.map((x) => x.cats)))),
      columns({ items, goal: S.settings.goalMinutes * 60, aria: 'Time per day, by category' })),
    el('div', 'grid2',
      el('section', 'card', h('h2', null, 'Top channels'), bars(chans.slice(0, 7))),
      el('section', 'card', h('h2', null, 'Most watched videos'), top.length ? el('ul', 'vlist', top.map((v) => videoRow(v, top[0].play))) : el('div', 'empty', 'Nothing yet.'))),
    el('section', 'card', h('h2', null, 'When you watch'), el('div', 'xscroll', heatmap(A.heat, S.settings.weekStart)),
      el('div', 'heatleg', 'Less', ...[0.14, 0.35, 0.6, 0.8, 1].map((o) => h('i', { class: 'hl', style: { opacity: String(o) } })), 'More'))];
}

// ------------------------------------------------------------------ INSIGHTS
function paintInsights() {
  const d = S.data, A = d.analysis, T = A.totals;
  const today = todayKey();
  const days = activeDays(A, today);
  const sessions = d.sessions.filter((r) => r.play >= 30);
  const avg = sessions.length ? sessions.reduce((a, r) => a + r.play, 0) / sessions.length : 0;
  const longest = sessions.reduce((m, r) => (r.play > m.play ? r : m), { play: 0 });
  const goal = S.settings.goalMinutes * 60;
  const within = goal ? days.filter((x) => x.play <= goal).length : days.filter((x) => x.play > 0).length;
  const lateDays = days.filter((x) => x.late >= 600).length;
  const bedOn = S.settings.bedStart !== S.settings.bedEnd;
  const tiles = el('div', 'tiles',
    ...[['Average session', fmtDur(avg), `${sessions.length} sessions`], ['Longest session', fmtDur(longest.play), longest.title ? short(longest.title, 30) : 'none yet'],
      goal ? ['Days within goal', `${within} of ${days.length}`, days.length < A.days.length ? `${S.settings.goalMinutes} min a day, since tracking began` : `${S.settings.goalMinutes} min a day`] : ['Days with viewing', `${within} of ${days.length}`, 'set a goal in Settings'],
      bedOn ? ['Late-night days', String(lateDays), '10+ minutes after bedtime'] : ['Total playing', fmtDur(T.play), 'in this period']]
      .map(([k, v, sub]) => el('div', 'tile', el('div', 'k', k), el('div', 'v num', v), el('div', 's', sub))));

  const dlabel = (x) => { const dt = new Date(parseDateKey(x.date)); return days.length <= 10 ? dt.toLocaleDateString(undefined, { weekday: 'short' }) + ' ' + dt.getDate() : dt.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }); };
  const attention = A.days.map((x) => ({ label: dlabel(x), tip: `${fmtDateLabel(x.date)}\nWatching ${fmtDur(x.watching)} · Background ${fmtDur(x.background)} · Paused ${fmtDur(x.paused)}`,
    parts: ['watching', 'background', 'paused'].map((g) => ({ value: x[g], color: GROUP_COLOR[g] })) }));

  const hourItems = A.hours.map((m, hr) => ({ label: String(hr).padStart(2, '0'), parts: catParts(m),
    tip: `${String(hr).padStart(2, '0')}:00 · ${fmtDur(Object.values(m).reduce((a, b) => a + b, 0))} in total` }));

  const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const sums = Array.from({ length: 7 }, () => ({})), counts = Array(7).fill(0);
  for (const x of days) {
    const wd = new Date(parseDateKey(x.date)).getDay();
    counts[wd]++;
    for (const [id, v] of Object.entries(x.cats)) sums[wd][id] = (sums[wd][id] || 0) + v;
  }
  const wkItems = Array.from({ length: 7 }, (_, r) => {
    const wd = (S.settings.weekStart + r) % 7, c = Math.max(1, counts[wd]);
    const avgMap = Object.fromEntries(Object.entries(sums[wd]).map(([k, v]) => [k, v / c]));
    return { label: names[wd], parts: catParts(avgMap), tip: `${names[wd]}: ${fmtDur(Object.values(avgMap).reduce((a, b) => a + b, 0))} on average (${counts[wd]} day${counts[wd] === 1 ? '' : 's'})` };
  });

  const mix = A.days.map((x) => ({ label: dlabel(x), parts: catParts(x.cats), tip: `${fmtDateLabel(x.date)}\n${orderedCats().filter((id) => (x.cats[id] || 0) > 0).map((id) => `${catInfo(id).name} ${pct(x.cats[id], x.play)}`).join(' · ') || 'Nothing played'}` }));

  const edges = [300, 900, 1800, 3600, 7200], labels = ['under 5m', '5–15m', '15–30m', '30–60m', '1–2h', '2h+'];
  const bucket = labels.map(() => ({ n: 0, t: 0 }));
  for (const r of sessions) { let i = edges.findIndex((e) => r.play < e); if (i < 0) i = edges.length; bucket[i].n++; bucket[i].t += r.play; }
  const lenItems = labels.map((l, i) => ({ label: l, parts: [{ value: bucket[i].n, color: GROUP_COLOR.watching }], tip: `${l}: ${bucket[i].n} session${bucket[i].n === 1 ? '' : 's'}, ${fmtDur(bucket[i].t)} in total` }));

  const sideCard = bedOn
    ? el('section', 'card', h('h2', null, 'After bedtime'), el('p', 'hint', `Playing time between ${S.settings.bedStart}:00 and ${S.settings.bedEnd}:00, per day.`),
      columns({ items: A.days.map((x) => ({ label: dlabel(x), parts: [{ value: x.late, color: GROUP_COLOR.background }], tip: `${fmtDateLabel(x.date)}: ${fmtDur(x.late)} after bedtime` })), height: 190, width: 440, aria: 'Late-night viewing per day' }))
    : el('section', 'card', h('h2', null, 'Paused but open'), el('p', 'hint', 'Time a video sat loaded but paused, per day.'),
      columns({ items: A.days.map((x) => ({ label: dlabel(x), parts: [{ value: x.paused, color: GROUP_COLOR.paused }], tip: `${fmtDateLabel(x.date)}: ${fmtDur(x.paused)}` })), height: 190, width: 440, aria: 'Paused time per day' }));

  return [rangeBar({ exportable: false }), tiles,
    el('section', 'card', el('div', 'hd', h('h2', null, 'How you watch, day by day'), legend(['watching', 'background', 'paused'].map((g) => ({ name: GROUP_LABEL[g], color: GROUP_COLOR[g] })))),
      columns({ items: attention, goal, aria: 'Watching, background and paused time per day' })),
    el('div', 'grid2',
      el('section', 'card', el('div', 'hd', h('h2', null, 'Your hours'), legend(presentCats(A.hours))), columns({ items: hourItems, height: 200, width: 440, aria: 'Playing time by hour of day' })),
      el('section', 'card', el('div', 'hd', h('h2', null, 'Your weekdays (average)'), legend(presentCats(sums))), columns({ items: wkItems, height: 200, width: 440, aria: 'Average playing time by weekday' }))),
    el('section', 'card', el('div', 'hd', h('h2', null, 'Category mix over time'), legend(presentCats(A.days.map((x) => x.cats)))),
      columns({ items: mix, unit: 'percent', aria: 'Share of each category per day' })),
    el('div', 'grid2',
      el('section', 'card', h('h2', null, 'Session lengths'), el('p', 'hint', 'How long each sitting lasts before you stop.'), columns({ items: lenItems, unit: 'count', height: 190, width: 440, aria: 'Number of sessions by length' })),
      sideCard)];
}

// ------------------------------------------------------------------ CATEGORIES
function channelRows() {
  const map = new Map();
  for (const v of S.data.videos.values()) {
    const key = v.channelKey || (v.channel ? 'n:' + v.channel.trim().toLowerCase() : '');
    if (!key) continue;
    let r = map.get(key);
    if (!r) { r = { key, channelKey: v.channelKey || '', name: v.channel || key, videos: 0, play: 0 }; map.set(key, r); }
    r.videos++;
  }
  for (const c of S.data.analysis.cats) for (const x of c.channels.values()) { const r = map.get(x.key); if (r) r.play += x.play; }
  return [...map.values()].sort((a, b) => b.play - a.play || a.name.localeCompare(b.name));
}

function buildBreakdown() {
  const A = S.data.analysis;
  const cats = A.cats.filter((c) => c.play > 0);
  if (!cats.length) return el('div', 'empty', 'Nothing played in this period.');
  return el('div', null, cats.map((c, i) => {
    const info = catInfo(c.id);
    const chans = [...c.channels.values()].sort((a, b) => b.play - a.play);
    return h('details', { class: 'dt', open: i === 0 },
      h('summary', null, h('i', { class: 'dot', style: { background: info.color } }), info.name, h('span', { class: 'tot muted' }, `${fmtDur(c.play)}, ${c.videos.size} video${c.videos.size === 1 ? '' : 's'}`)),
      el('div', 'sub', chans.map((ch) => h('div', null,
        h('h4', null, h('span', null, ch.name), h('span', { class: 'num muted' }, fmtDur(ch.play))),
        h('ul', null, [...ch.videos.values()].filter((v) => v.play > 0).sort((a, b) => b.play - a.play).map((v) => h('li', null, h('span', { title: v.title }, v.title || 'Untitled video'), h('span', { class: 'num' }, fmtDur(v.play)))))))));
  }));
}

/** Videos that deserve a human look: automatic picks that are not near-certain, and videos it would not guess. */
function reviewItems() {
  return S.data.analysis.videos.filter((v) => v.play >= 30 && v.catSource !== 'video' && v.catSource !== 'channel' && ((v.catSource === 'auto' && v.catConf < 0.85) || v.catSource === 'none'))
    .slice(0, 10);
}

function paintCategories() {
  const cats = S.settings.categories;
  const A = S.data.analysis;
  const breakdownHost = el('div', 'bd');
  const reviewHost = el('section', 'card');
  const refresh = () => { mount(breakdownHost, buildBreakdown()); paintReview(); };

  function paintReview() {
    const items = reviewItems();
    const unsorted = !S.settings.lookup && items.some((v) => v.catSource === 'none');
    reviewHost.hidden = !items.length;
    if (!items.length) return;
    const nameOf = (id) => catInfo(id).name;
    mount(reviewHost, h('h2', null, 'Check and fix'),
      el('p', 'hint', 'Automatic picks it is not certain about, and videos it would not guess. Confirming teaches it.'),
      unsorted ? el('div', 'callout', 'Titles alone are not enough for some videos. YouTube knows their official category. ', h('button', { class: 'btn small', onclick: () => turnOnLookup() }, 'Turn on lookup')) : null,
      items.map((v) => {
        const sug = v.catSource === 'auto' ? { id: v.cat, confidence: v.catConf } : v.suggestion;
        const why = v.catSource === 'auto' ? `Sorted automatically as ${nameOf(v.cat)} (${conf(v.catConf)}% sure)${v.catReasons.length ? ' · ' + v.catReasons.join(' · ') : ''}`
          : sug ? `Not sure. Maybe ${nameOf(sug.id)} (${conf(sug.confidence)}%)` : 'No clue from the title or channel';
        return el('div', 'rvrow',
          h('div', null,
            h('a', { class: 'vtitle', href: urlOf(v.videoId, v.page), target: '_blank', rel: 'noopener noreferrer' }, v.title || 'Untitled video'),
            el('div', 'why', v.channel ? h('span', null, v.channel) : null, h('span', null, `${fmtDur(v.play)} watched`), h('span', null, why))),
          el('div', 'acts', catPicker(v, refresh)[0],
            sug ? h('button', { class: 'btn small', onclick: () => setVideoCategory(v, sug.id, refresh) }, v.catSource === 'auto' ? 'Confirm' : `Use ${short(nameOf(sug.id), 14)}`) : null));
      }));
  }
  paintReview();
  refresh();

  // --- your categories + keywords
  const catRows = cats.map((c) => {
    const color = h('input', { type: 'color', value: c.color, 'aria-label': `Colour for ${c.name}` });
    color.addEventListener('input', () => { const cur = S.settings.categories.find((x) => x.id === c.id); if (cur) { cur.color = color.value; markDirty(); } });
    color.addEventListener('change', () => updateSettings((st) => { st.categories.find((x) => x.id === c.id).color = color.value; }));
    const name = h('input', { type: 'text', value: c.name, maxlength: 40, 'aria-label': 'Category name' });
    name.addEventListener('change', () => { const v = name.value.trim(); if (v) updateSettings((st) => { st.categories.find((x) => x.id === c.id).name = v; }); else name.value = c.name; });
    const box = el('div', 'kwbox');
    box.hidden = !S.kwOpen.has(c.id);
    const ta = h('textarea', { 'aria-label': `Keywords for ${c.name}`, placeholder: 'words that suggest this category, separated by commas', value: c.keywords.join(', ') });
    ta.addEventListener('change', () => updateSettings((st) => { st.categories.find((x) => x.id === c.id).keywords = ta.value.split(/[,\n]/); }));
    const tpl = TEMPLATES.find((t) => t.id === c.id);
    box.append(ta, el('div', 'acts', el('span', 'hint', 'Titles and channel names are matched against these words. Your own choices always win.'),
      tpl ? h('button', { class: 'btn small', onclick: () => updateSettings((st) => { st.categories.find((x) => x.id === c.id).keywords = tpl.keywords.slice(); }) }, 'Reset to suggested') : null));
    const kwbtn = h('button', { class: 'btn small kwbtn', onclick: () => { if (S.kwOpen.has(c.id)) S.kwOpen.delete(c.id); else S.kwOpen.add(c.id); box.hidden = !S.kwOpen.has(c.id); } }, `Keywords (${c.keywords.length})`);
    const del = h('button', { class: 'btn small danger', onclick: () => {
      if (!confirm(`Delete the category "${c.name}"? Its channels become uncategorized.`)) return;
      updateSettings((st) => {
        st.categories = st.categories.filter((x) => x.id !== c.id);
        for (const k of Object.keys(st.channelMap)) if (st.channelMap[k] === c.id) delete st.channelMap[k];
        for (const k of Object.keys(st.videoOverrides)) if (st.videoOverrides[k] === c.id) delete st.videoOverrides[k];
      });
    } }, 'Delete');
    return [el('div', 'catrow', color, name, kwbtn, del), box];
  });
  const newName = h('input', { type: 'text', placeholder: 'New category, e.g. Maths', maxlength: 40, 'aria-label': 'New category name' });
  const addCat = () => {
    const v = newName.value.trim();
    if (!v) return;
    const palette = ['#2e8b57', '#d2691e', '#2563eb', '#8b5cf6', '#e0a526', '#0891b2', '#db2777', '#65a30d'];
    updateSettings((st) => { st.categories.push({ id: 'c' + Date.now().toString(36), name: v, color: palette[st.categories.length % palette.length], keywords: [] }); });
  };
  newName.addEventListener('keydown', (e) => { if (e.key === 'Enter') addCat(); });
  const missing = TEMPLATES.filter((t) => !cats.some((c) => c.id === t.id));
  const catsCard = el('section', 'card', h('h2', null, 'Your categories'),
    cats.length ? catRows : el('div', 'empty', 'No categories yet. Add one below.'),
    missing.length ? [el('p', 'hint', 'Add a ready-made category with suggested keywords:'),
      el('div', 'chips', missing.map((t) => h('button', { class: 'chipbtn', onclick: () => updateSettings((st) => { st.categories.push({ id: t.id, name: t.name, color: t.color, keywords: t.keywords.slice() }); }) },
        h('i', { class: 'dot', style: { background: displayColor(t.color) } }), `+ ${t.name}`)))] : null,
    el('div', 'addrow', newName, h('button', { class: 'btn primary', onclick: addCat }, 'Add category')));

  // --- automatic sorting
  const clf = A.classifier, st = clf.stats();
  const accNote = st.n >= 12 && st.covered > 0
    ? el('div', 'callout', 'On the ', h('b', null, `${st.n} videos`), ' you sorted yourself, automatic sorting would have sorted ', h('b', null, pct(st.covered, st.n)), ' and been right on ', h('b', null, pct(st.correct, st.covered)), ' of those. (Tested without peeking at your answer.)')
    : el('div', 'callout', 'Sort a few videos or channels yourself and it learns your style. It will tell you here how accurate it is on your own choices.');
  const autoCard = el('section', 'card', h('h2', null, 'Automatic sorting'),
    el('div', 'row', el('div', 'l', h('b', null, 'Sort videos for me'), h('span', null, 'Order of authority: the video you set, then its channel, then automatic. Automatic uses words in the title, channel name and description, YouTube\u2019s own category when available, and what you have taught it.')),
      el('div', 'ctl', sw(S.settings.autoSort, (v) => updateSettings((x) => { x.autoSort = v; }), 'Sort videos automatically'))),
    el('div', 'row', el('div', 'l', h('b', null, 'How sure it must be'), h('span', null, 'Careful sorts fewer videos but almost never gets one wrong. The rest wait in Check and fix.')),
      el('div', 'ctl', select(Object.keys(LEVELS).map((k) => [k, LEVEL_LABEL[k]]), S.settings.autoLevel, (v) => updateSettings((x) => { x.autoLevel = v; }), 'Confidence level'))),
    accNote, lookupBlock());

  // --- channels
  const rows = channelRows();
  const list = el('div', 'scroll');
  for (const r of rows) {
    const mine = S.settings.channelMap[r.channelKey] || S.settings.channelMap['n:' + r.name.trim().toLowerCase()] || '';
    const auto = clf.channel(r.key);
    const options = [['', auto ? `Auto: ${catInfo(auto.id).name}` : 'Auto: not sure yet'], ...cats.map((c) => [c.id, c.name])];
    const dot = h('i', { class: 'dot', style: { background: catInfo(mine || (auto && auto.id) || UNCATEGORIZED).color } });
    const row = el('div', 'chrow', el('div', 'n', h('b', { title: r.name }, r.name), h('span', null, `${r.videos} video${r.videos === 1 ? '' : 's'}`)),
      h('span', { class: 'num muted t2' }, r.play > 0 ? fmtDur(r.play) : ''),
      el('div', 'ctl', dot, select(options, mine, (v) => {
        updateSettings((x) => assignChannel(x, { channelKey: r.channelKey, channel: r.name }, v || null), () => { dot.style.background = catInfo(v || (auto && auto.id) || UNCATEGORIZED).color; refresh(); });
      }, `Category for ${r.name}`)));
    row.dataset.q = (r.name + ' ' + r.key).toLowerCase();
    list.append(row);
  }
  const search = h('input', { type: 'search', placeholder: 'Search channels', 'aria-label': 'Search channels' });
  search.addEventListener('input', () => { const q = search.value.trim().toLowerCase(); for (const row of list.children) row.hidden = q && !row.dataset.q.includes(q); });
  const manualName = h('input', { type: 'text', placeholder: 'Add a channel by name or @handle', maxlength: 100, 'aria-label': 'Channel name or handle' });
  const manualCat = select(cats.map((c) => [c.id, c.name]), cats[0] ? cats[0].id : '', () => {}, 'Category');
  const addChannel = h('button', { class: 'btn', disabled: !cats.length, onclick: () => {
    const v = manualName.value.trim();
    if (!v) return;
    updateSettings((x) => assignChannel(x, v.startsWith('@') ? { channelKey: v.toLowerCase(), channel: '' } : { channelKey: '', channel: v }, manualCat.value));
    flash('Channel added. It applies to every video from it, past and future.');
  } }, 'Add');
  const chCard = el('section', 'card', el('div', 'hd', h('h2', null, 'Channels'), search),
    el('p', 'hint', 'Each channel gets a category automatically from its videos. Choose one yourself to lock it for all its videos, including past ones.'),
    rows.length ? list : el('div', 'empty', 'Channels appear here after you watch something.'),
    el('div', 'addrow', manualName, manualCat, addChannel));

  return [rangeBar({ exportable: false }), reviewHost, catsCard, autoCard, chCard, el('section', 'card', h('h2', null, 'What is in each category'), breakdownHost)];
}

// ------------------------------------------------------------------ optional lookup
let lookingUp = false;
async function lookupAll() {
  if (lookingUp) return;
  lookingUp = true;
  let total = 0, tried = 0;
  try {
    for (let round = 0; round < 200; round++) {
      const r = await ask({ type: 'lookupNow' }, 90000);
      if (!r || r.error) { flash((r && r.error) || 'Lookup failed', true); break; }
      total += r.done;
      tried += r.tried || 0;
      if (!r.remaining || !r.tried) { flash(total ? `Looked up ${total} videos` : tried ? 'YouTube did not return details for these videos' : 'Nothing new to look up', !total && tried > 0); break; }
      flash(`Looked up ${total}, ${r.remaining} to go`);
    }
  } catch (e) { flash(String((e && e.message) || e), true); }
  lookingUp = false;
  if (S.view === 'categories') render();
}

async function turnOnLookup() {
  S.settings = normalizeSettings({ ...S.settings, lookup: true });
  await saveSettings(S.settings);
  await ask({ type: 'applySettings' }).catch(() => {});
  paint();
  lookupAll();
}

function lookupBlock() {
  const st = S.settings;
  const key = h('input', { type: 'password', placeholder: st.apiKey ? 'Key saved. Paste to replace' : 'YouTube Data API key (optional)', autocomplete: 'off', 'aria-label': 'YouTube Data API key' });
  const saveKey = h('button', { class: 'btn', onclick: () => {
    const v = key.value.trim();
    if (v && !/^[A-Za-z0-9_-]{20,80}$/.test(v)) return flash('That does not look like an API key', true);
    updateSettings((x) => { x.apiKey = v; });
  } }, 'Save key');
  return el('div', null,
    el('div', 'row', el('div', 'l', h('b', null, 'Look up video details from YouTube'),
      h('span', null, 'Fetches the official category and tags for each video you watched. This is the only thing that uses the network: it sends video IDs to YouTube, without your cookies, and nothing to anyone else.')),
      el('div', 'ctl', sw(st.lookup, (v) => { if (v) turnOnLookup(); else updateSettings((x) => { x.lookup = false; }); }, 'Look up video details'))),
    st.lookup ? [el('div', 'addrow', h('button', { class: 'btn primary', onclick: lookupAll }, 'Look up my videos now')),
      el('div', 'addrow', key, saveKey),
      el('p', 'hint', 'Without a key it reads the public watch page, a few at a time. A free key from Google Cloud uses the official API, 50 videos per request.')] : null);
}

// ------------------------------------------------------------------ LOCK
async function loadLock() {
  S.lock = (await chrome.storage.local.get('lock')).lock || null;
  const now = Date.now();
  await load(addLocalDays(startOfLocalDay(now), -89), addLocalDays(startOfLocalDay(now), 1));
}

async function lockAsk(msg, done) {
  try {
    const r = await ask(msg, 30000);
    if (!r || r.error) return flash((r && r.error) || 'That did not work', true);
    flash(done);
    render();
  } catch (e) { flash(String((e && e.message) || e), true); }
}

function paintLock() {
  const lock = S.lock;
  if (isLocked(lock)) {
    const code = h('input', { type: 'password', placeholder: 'Partner code', 'aria-label': 'Partner code', autocomplete: 'off' });
    const channel = h('input', { type: 'text', placeholder: '@channelhandle', 'aria-label': 'Channel to add' });
    return [el('section', 'hero', h('h2', { class: 'headline' }, 'Locked until ', h('span', { class: 'big' }, new Date(lock.until).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }))),
      el('p', 'lede', `Only your ${lock.channels.length} approved channel${lock.channels.length === 1 ? '' : 's'}${lock.smart ? ' and clearly educational videos' : ''} can play. Nothing on this page can loosen it without the partner code.`)),
    el('section', 'card', h('h2', null, 'Approved channels'), lock.channels.length ? el('div', 'legend', ...lock.channels.map((c) => h('span', null, c.replace(/^n:|^id:/, '')))) : el('div', 'empty', 'None.')),
    lock.code ? el('section', 'card', h('h2', null, 'Trusted person only'),
      el('p', 'hint', 'For a lecture that is wrongly blocked. Whoever holds the code types it here.'),
      el('div', 'addrow', code),
      el('div', 'addrow', channel, h('button', { class: 'btn', onclick: () => lockAsk({ type: 'lockAddChannel', code: code.value, channel: channel.value }, 'Channel added') }, 'Add channel')),
      el('div', 'addrow', h('button', { class: 'btn danger', onclick: () => lockAsk({ type: 'endLock', code: code.value }, 'Lock ended') }, 'End the lock'))) : el('section', 'card', el('p', 'hint', 'No partner code was set, so the lock runs until the date above.'))];
  }

  const rows = channelRows().map((r) => {
    const auto = S.data.analysis.classifier.channel(r.key);
    const isStudy = S.settings.channelMap[r.channelKey] === 'study' || (auto && auto.id === 'study');
    return { key: r.channelKey || r.key, name: r.name, box: h('input', { type: 'checkbox', checked: !!isStudy }) };
  }).filter((r) => r.key.startsWith('@') || r.key.startsWith('id:'));
  const extra = h('textarea', { placeholder: 'More study channels, one @handle per line', 'aria-label': 'More study channels' });
  const smart = h('input', { type: 'checkbox', checked: true });
  const days = select([[1, '1 day (try this first)'], [7, '7 days'], [30, '30 days'], [90, '90 days'], [365, '1 year']], 1, () => {}, 'How long');
  const code = h('input', { type: 'password', placeholder: 'Optional', 'aria-label': 'Partner code', autocomplete: 'new-password' });
  const sure = h('input', { type: 'text', placeholder: 'Type LOCK', 'aria-label': 'Type LOCK to confirm' });
  const start = () => {
    if (sure.value.trim() !== 'LOCK') return flash('Type LOCK in capital letters to confirm', true);
    const typed = extra.value.split(/[\n,]/).map(channelKeyFrom).filter(Boolean);
    const unclear = typed.find((k) => k.startsWith('n:'));
    if (unclear) return flash(`Use the @handle, not the name: "${unclear.slice(2)}"`, true);
    const channels = [...rows.filter((r) => r.box.checked).map((r) => r.key), ...typed];
    lockAsk({ type: 'startLock', days: Number(days.value), smart: smart.checked, channels, code: code.value }, 'Study lock started');
  };
  const row = (label, hint, ctl) => el('div', 'row', el('div', 'l', h('b', null, label), hint ? h('span', null, hint) : null), el('div', 'ctl', ctl));
  return [el('section', 'hero', h('h2', { class: 'headline' }, 'Study lock'), el('p', 'lede', 'Only study videos play. Shorts, Music, the home feed and recommendations are blocked. Once started it cannot be undone until it expires.')),
    el('section', 'card', h('h2', null, 'Approved study channels'), el('p', 'hint', 'Everything from a ticked channel plays. Check this list carefully.'),
      rows.length ? el('div', 'scroll', rows.map((r) => h('label', { class: 'chrow' }, el('div', 'n', h('b', null, r.name), h('span', null, r.key)), h('span'), r.box))) : el('div', 'empty', 'No channels yet. Add handles below.'),
      el('div', 'addrow', extra)),
    el('section', 'card', h('h2', null, 'Rules'),
      row('Also allow clearly educational videos', 'From other channels, only if YouTube itself lists them as Education or Science and the title reads like a lesson.', smart),
      row('How long', null, days),
      row('Partner code', 'Lets a trusted person add a channel or end the lock. Do not set one you know yourself.', code),
      row('Confirm', 'While locked, the extension asks YouTube about each video you open (video ID only, no cookies).', sure),
      el('div', 'addrow', h('button', { class: 'btn primary', onclick: start }, 'Start study lock')))];
}

// ------------------------------------------------------------------ LOG
function paintLog() {
  const host = el('div', 'logtable');
  const paintTable = () => {
    const q = S.search.trim().toLowerCase();
    const all = S.data.sessions.slice().sort((a, b) => b.start - a.start).filter((r) => !q || (r.title + ' ' + r.channel).toLowerCase().includes(q));
    const shown = all.slice(0, S.logLimit);
    mount(host, all.length ? [
      el('div', 'tablewrap', h('table', { class: 'log' },
        h('thead', null, h('tr', null, ['When', 'Video', 'Category', 'Played', 'Paused', 'Tab'].map((t, i) => h('th', { class: i >= 3 ? 'r' : '' }, t)))),
        h('tbody', null, shown.map((r) => h('tr', null,
          h('td', { 'data-l': 'When', class: 'num' }, fmtDateLabel(r.date), h('br'), h('span', { class: 'muted' }, `${clock(r.start)} – ${clock(r.end)}`)),
          h('td', { 'data-l': 'Video' }, h('div', { class: 't' }, r.title || 'Untitled video'), h('div', { class: 'muted' }, r.channel)),
          h('td', { 'data-l': 'Category' }, el('div', 'vmeta', catPicker(r, paintTable))),
          h('td', { 'data-l': 'Played', class: 'r num' }, fmtDur(r.play), r.background >= 60 ? h('div', { class: 'muted' }, `${fmtDur(r.background)} bg`) : null),
          h('td', { 'data-l': 'Paused', class: 'r num' }, r.paused >= 1 ? fmtDur(r.paused) : '–'),
          h('td', { 'data-l': 'Tab', class: 'r num', title: `window ${r.windowId}` }, String(r.tabId))))))),
      all.length > shown.length ? h('button', { class: 'btn more', onclick: () => { S.logLimit += 80; paintTable(); } }, `Show more (${all.length - shown.length} left)`) : null
    ] : el('div', 'empty', q ? 'No matches.' : 'No sessions in this period.'));
  };
  paintTable();
  const search = h('input', { type: 'search', value: S.search, placeholder: 'Search title or channel', 'aria-label': 'Search' });
  search.addEventListener('input', debounce(() => { S.search = search.value; S.logLimit = 40; paintTable(); }, 120));
  return [rangeBar({ exportable: true }), el('section', 'card', el('div', 'hd', h('h2', null, 'Sessions'), search), host)];
}

// ------------------------------------------------------------------ SETTINGS
async function loadSettingsView() {
  const now = Date.now();
  const [counts, events, est, errs] = await Promise.all([
    db.countAll(), db.getEventsInclusive(now - 30 * 86400000, now + 1),
    (navigator.storage && navigator.storage.estimate ? navigator.storage.estimate() : Promise.resolve(null)).catch(() => null),
    chrome.storage.local.get('errors').catch(() => ({}))
  ]);
  S.info = { counts, events: events.filter((e) => e.type !== 'unresponsive').sort((a, b) => b.start - a.start).slice(0, 60), est, errors: (errs && errs.errors) || [] };
}

function paintSettings() {
  const st = S.settings, info = S.info;
  const row = (label, hint, ctl) => el('div', 'row', el('div', 'l', h('b', null, label), hint ? h('span', null, hint) : null), el('div', 'ctl', ctl));
  const num = (key, min, max) => { const i = h('input', { type: 'number', min, max, value: st[key], 'aria-label': key }); i.addEventListener('change', () => updateSettings((x) => { x[key] = Number(i.value); }, () => {})); return i; };
  const hours = Array.from({ length: 24 }, (_, i) => [i, `${String(i).padStart(2, '0')}:00`]);
  const delSel = select([['30', 'older than 30 days'], ['90', 'older than 90 days'], ['365', 'older than a year'], ['0', 'everything']], '90', () => {}, 'What to delete');
  const sizeText = info.est && info.est.usage ? `${(info.est.usage / 1048576).toFixed(1)} MB used` : '';
  return [
    el('section', 'card', h('h2', null, 'Appearance'),
      row('Theme', 'System follows your computer. You can also switch with the button at the top.', select(PREFS.map((p) => [p, PREF_LABEL[p]]), getPref(), (v) => { setPref(v); paintTools(); paint(); }, 'Theme'))),
    el('section', 'card', h('h2', null, 'Tracking'),
      row('Record what I watch', 'Turn off to stop recording. The time it was off is shown in your log.', sw(S.tracking, (v) => setTracking(v), 'Tracking')),
      row('Include YouTube Music', 'music.youtube.com', sw(st.includeMusic, (v) => updateSettings((x) => { x.includeMusic = v; }, () => {}), 'Include YouTube Music')),
      row('Show today\u2019s minutes on the toolbar icon', null, sw(st.badge, (v) => updateSettings((x) => { x.badge = v; }, () => {}), 'Toolbar badge'))),
    el('section', 'card', h('h2', null, 'Goals and habits'),
      row('Daily goal', 'Minutes of playing time per day. 0 turns the goal off.', [num('goalMinutes', 0, 1440), h('span', { class: 'muted' }, 'min')]),
      row('Bedtime starts', 'Used to count late-night viewing.', select(hours, st.bedStart, (v) => updateSettings((x) => { x.bedStart = Number(v); }, () => {}), 'Bedtime start')),
      row('Bedtime ends', null, select(hours, st.bedEnd, (v) => updateSettings((x) => { x.bedEnd = Number(v); }, () => {}), 'Bedtime end')),
      row('Week starts on', null, select([[1, 'Monday'], [0, 'Sunday'], [6, 'Saturday']], st.weekStart, (v) => updateSettings((x) => { x.weekStart = Number(v); }, () => {}), 'Week start')),
      row('Clock', null, select([['24', '24-hour'], ['12', '12-hour']], st.hour12 ? '12' : '24', (v) => updateSettings((x) => { x.hour12 = v === '12'; }), 'Clock'))),
    el('section', 'card', h('h2', null, 'Your data'),
      row('Stored on this computer only', `${info.counts.segments.toLocaleString()} time records, ${info.counts.videos.toLocaleString()} videos. ${sizeText}`.trim(), null),
      row('Backup', 'A file with everything, including your categories.', h('button', { class: 'btn', onclick: backup }, 'Download backup')),
      row('Restore', 'Add the contents of a backup file. Existing data is kept.', h('button', { class: 'btn', onclick: () => $('file').click() }, 'Choose file')),
      row('Delete data', 'This cannot be undone.', [delSel, h('button', { class: 'btn danger', onclick: () => deleteData(Number(delSel.value)) }, 'Delete')])),
    el('section', 'card', h('h2', null, 'Tracking log (last 30 days)'),
      el('p', 'hint', 'Times when tracking could not see what was happening, so you and your doctor know what the numbers cover.'),
      info.events.length ? info.events.map((e) => el('div', 'evt', h('span', null, eventLabel(e.type)), h('span', { class: 'num muted' }, `${new Date(e.start).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: S.settings.hour12 })}${e.end - e.start >= 60000 ? ` · ${fmtDur((e.end - e.start) / 1000)}` : ''}`))) : el('div', 'empty', 'Nothing to report.'),
      info.errors.length ? h('details', { class: 'dt' }, h('summary', null, 'Technical errors'), info.errors.slice().reverse().map((e) => el('div', 'evt', h('span', null, `${e.where}: ${e.msg}`), h('span', { class: 'num muted' }, new Date(e.t).toLocaleString())))) : null),
    el('p', 'hint', 'Your log stays in this browser. There are no accounts, analytics or cloud. The network is used only if you switch on video lookup under Categories.')
  ];
}

async function setTracking(want) {
  if (!want && isLocked((await chrome.storage.local.get('lock')).lock)) { paintTracking(); return flash('Tracking stays on while the study lock is running', true); }
  const prev = S.tracking;
  S.tracking = want;
  paintTracking();
  try { await ask({ type: 'setTracking', on: want }); flash(want ? 'Tracking resumed' : 'Tracking paused'); } catch { S.tracking = prev; paintTracking(); flash('Could not change tracking', true); }
}

async function backup() {
  const raw = await db.getAllRaw();
  download(`youtube-watch-log-backup_${todayKey()}.json`, JSON.stringify(buildBackup(S.settings, raw)), 'application/json', false);
  flash('Backup downloaded');
}

async function deleteData(days) {
  if (isLocked((await chrome.storage.local.get('lock')).lock)) return flash('History cannot be deleted while the study lock is running', true);
  if (!confirm(days === 0 ? 'Delete ALL recorded data? Your categories are kept.' : `Delete everything recorded more than ${days} days ago?`)) return;
  try {
    if (days === 0) await db.clearAll(); else await db.deleteRange(0, startOfLocalDay(Date.now()) - days * 86400000);
    flash('Deleted');
    render();
  } catch { flash('Could not delete', true); }
}

$('file').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  try {
    if (f.size > 300 * 1024 * 1024) throw new Error('That file is too large');
    const v = validateBackup(JSON.parse(await f.text()));
    if (!v.ok) throw new Error(v.error);
    if (!confirm(`Add ${v.segments.length.toLocaleString()} time records, ${v.videos.length.toLocaleString()} videos and ${v.events.length.toLocaleString()} log entries from this file?`)) return;
    const items = [...v.segments.map((rec) => ({ store: 'segments', rec })), ...v.events.map((rec) => ({ store: 'events', rec })), ...v.videos.map((rec) => ({ store: 'videos', rec }))];
    for (let i = 0; i < items.length; i += 3000) await db.writeBatch(items.slice(i, i + 3000));
    if (v.settings && confirm('Also restore the categories and settings from this file? This replaces your current ones.')) {
      S.settings = { ...v.settings, lookup: S.settings.lookup, apiKey: S.settings.apiKey };
      await saveSettings(S.settings);
      await ask({ type: 'applySettings' }).catch(() => {});
    }
    flash('Imported');
    render();
  } catch (err) { flash(err && err.message ? err.message : 'Import failed', true); }
});

// ------------------------------------------------------------------ chrome: nav, theme, tracking switch, routing
function paintNav() { mount($('nav'), VIEWS.map(([id, label]) => h('a', { href: `#${id}`, 'aria-current': S.view === id ? 'page' : null }, label))); }

function paintTools() {
  mount($('themeHost'), themeButton(() => { paintTools(); paint(); flash(`Theme: ${PREF_LABEL[getPref()]}`); }));
}

function paintTracking() {
  mount($('trk'), h('span', { class: 'lbl' }, S.tracking ? 'Tracking on' : 'Tracking paused'), sw(S.tracking, (v) => setTracking(v), 'Tracking on or off'));
  mount($('banner'), S.tracking ? null : el('div', 'banner', h('span', null, 'Tracking is paused. Nothing is being recorded.'), h('button', { class: 'btn primary small', onclick: () => setTracking(true) }, 'Resume')));
}

async function refreshTracking() {
  try { const st = await ask({ type: 'getStatus' }); if (st && typeof st.trackingOn === 'boolean' && st.trackingOn !== S.tracking) { S.tracking = st.trackingOn; paintTracking(); } } catch { /* ignore */ }
}

const LOADERS = { today: loadToday, trends: loadRangeView, insights: loadRangeView, categories: loadRangeView, lock: loadLock, log: loadRangeView, settings: loadSettingsView };
const PAINTERS = { today: paintToday, trends: paintTrends, insights: paintInsights, categories: paintCategories, lock: paintLock, log: paintLog, settings: paintSettings };

function paint() { mount($('view'), PAINTERS[S.view]()); }

async function render() {
  const my = ++token;
  try {
    await LOADERS[S.view]();
    if (my !== token) return;
    paint();
  } catch (e) {
    if (my === token) mount($('view'), el('div', 'card', h('h2', null, 'Something went wrong'), el('p', 'muted', String((e && e.message) || e))));
  }
}

function route() {
  const v = (location.hash || '#today').slice(1);
  S.view = VIEWS.some((x) => x[0] === v) ? v : 'today';
  S.logLimit = 40;
  paintNav();
  render();
}

/** Instant, themed tooltips for anything with data-tip (charts). Native title tooltips are slow and unstyled. */
function initTooltips() {
  const tip = h('div', { class: 'tip', role: 'tooltip' });
  tip.hidden = true;
  document.body.append(tip);
  let cur = null;
  const hide = () => { cur = null; tip.hidden = true; };
  const show = (node, x, y) => {
    const text = node.getAttribute('data-tip');
    if (!text) return hide();
    if (cur !== node) { cur = node; tip.textContent = ''; text.split('\n').forEach((ln, i) => tip.append(h('div', { class: i ? null : 'tt' }, ln))); }
    tip.hidden = false;
    const r = tip.getBoundingClientRect();
    let left = x + 14, top = y + 16;
    if (left + r.width > innerWidth - 8) left = x - r.width - 14;
    if (top + r.height > innerHeight - 8) top = y - r.height - 14;
    tip.style.left = `${Math.max(8, left)}px`;
    tip.style.top = `${Math.max(8, top)}px`;
  };
  document.addEventListener('mousemove', (e) => { const n = e.target.closest ? e.target.closest('[data-tip]') : null; if (n) show(n, e.clientX, e.clientY); else hide(); });
  document.addEventListener('mouseleave', hide);
  window.addEventListener('scroll', hide, true);
  document.addEventListener('touchstart', (e) => { const n = e.target.closest ? e.target.closest('[data-tip]') : null; if (n) { const t = e.touches[0]; show(n, t.clientX, t.clientY); } else hide(); }, { passive: true });
}

async function init() {
  applyTheme();
  initTooltips();
  onThemeChange(() => { paintTools(); if (S.data || S.info) paint(); });
  // Always print in the light theme (saves ink and is easier to read on paper)
  window.addEventListener('beforeprint', () => { applyTheme('light'); if (S.data || S.info) paint(); });
  window.addEventListener('afterprint', () => { applyTheme(); if (S.data || S.info) paint(); });
  S.settings = await loadSettings();
  paintTools();
  paintTracking();
  refreshTracking();
  window.addEventListener('hashchange', route);
  route();
  // Never rebuild the page under someone who is using a dropdown, date picker or text box.
  const editing = () => { const a = document.activeElement; return !!a && $('view').contains(a) && ['INPUT', 'SELECT', 'TEXTAREA'].includes(a.tagName); };
  // A change made in the last moments before the tab closes must still be saved.
  window.addEventListener('pagehide', () => { if (settingsDirty) saveSettings(S.settings); });
  setInterval(() => {
    if (document.hidden || editing()) return;
    refreshTracking();
    if (S.view === 'today' && S.day === todayKey()) render();
  }, 10000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { refreshTracking(); if (S.view === 'today') render(); } });
}

init();
