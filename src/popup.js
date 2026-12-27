import { h, mount } from './lib/dom.js';
import { loadRange, ask } from './lib/loader.js';
import { loadSettings, categoryInfo } from './lib/settings.js';
import { startOfLocalDay, addLocalDays, fmtDur } from './lib/time.js';
import { toPieces, analyze, GROUP_LABEL } from './lib/aggregate.js';
import { stackedRow, GROUP_COLOR } from './lib/charts.js';
import { statusLine } from './lib/status.js';
import { applyTheme, onThemeChange, displayColor } from './lib/theme.js';
import { themeButton } from './lib/themeui.js';
import { previousDay, deltaText } from './lib/compare.js';

applyTheme();

const app = document.getElementById('app');
let busy = false;
let settings = null;
let state = null; // last loaded numbers: repainting (theme change) never has to wait for the database

async function refresh() {
  if (busy) return;
  busy = true;
  try {
    settings = settings || (await loadSettings());
    const now = Date.now();
    const from = startOfLocalDay(now), to = addLocalDays(from, 1);
    const [data, st] = await Promise.all([loadRange(from, to), ask({ type: 'getStatus' }).catch(() => null)]);
    const analysis = analyze(toPieces(data.segs, from, to), data.videos, settings, { from, to });
    const prev = await previousDay(from, now).catch(() => null);
    const { lock } = await chrome.storage.local.get('lock');
    state = { lock, data, analysis, prev, trackingOn: st ? st.trackingOn : true };
    paint();
  } catch (e) {
    mount(app, h('p', { class: 'muted' }, 'Could not load data: ' + (e && e.message ? e.message : e)));
  } finally { busy = false; }
}

function paint() {
  if (!state) return;
  const { data, analysis: a, prev, trackingOn } = state;
  const T = a.totals;
  const line = statusLine(data.live ? data.live.open : [], trackingOn, data.videos);
  const delta = deltaText(T.play, prev, fmtDur, true);

  const toggle = h('input', { type: 'checkbox', checked: trackingOn, 'aria-label': 'Tracking on or off' });
  toggle.addEventListener('change', async () => {
    const want = toggle.checked;
    toggle.blur();
    state.trackingOn = want;
    paint();
    try { await ask({ type: 'setTracking', on: want }); } catch { state.trackingOn = !want; paint(); }
    refresh();
  });

  const goal = settings.goalMinutes * 60;
  const cats = a.cats.slice(0, 4).map((c) => ({ value: c.play, name: categoryInfo(settings, c.id).name, color: displayColor(categoryInfo(settings, c.id).color) }));
  mount(app,
    h('div', { class: 'top' },
      h('h1', null, 'YouTube Watch Log'),
      h('div', { class: 'r' }, themeButton(paint),
        h('label', { class: 'tog' }, trackingOn ? 'Tracking' : 'Paused', h('span', { class: 'switch' }, toggle, h('span'))))),
    h('div', { class: 'now' + (line.off ? ' off' : '') }, h('i', { class: 'dot', style: { background: line.color } }), h('span', { class: 't' }, line.text)),
    h('div', { class: 'big' }, h('strong', { class: 'num' }, fmtDur(T.play)), h('span', { class: 'muted' }, 'playing today')),
    state.lock && Date.now() < state.lock.until ? h('div', { class: 'delta' }, `Study lock on until ${new Date(state.lock.until).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`) : null,
    delta ? h('div', { class: 'delta' }, delta.text) : null,
    goal ? h('div', { class: 'goal' + (T.play > goal ? ' over' : ''), title: `Goal: ${settings.goalMinutes} min` }, h('i', { style: { width: `${Math.min(100, (T.play / goal) * 100)}%` } })) : null,
    h('div', { class: 'g3 num' },
      ...[['watching', 'Watching'], ['background', 'Background'], ['paused', 'Paused']].map(([g, label]) => h('div', { title: GROUP_LABEL[g] },
        h('div', { class: 'k' }, h('i', { class: 'dot', style: { background: GROUP_COLOR[g] } }), label),
        h('b', null, fmtDur(T[g]))))),
    cats.length ? h('div', { class: 'cats' },
      stackedRow(cats.map((c) => ({ value: c.value, color: c.color, label: c.name }))),
      h('div', { class: 'legend' }, ...cats.map((c) => h('span', null, h('i', { class: 'dot', style: { background: c.color } }), `${c.name} ${fmtDur(c.value)}`)))) : null,
    h('div', { class: 'foot' }, h('button', { class: 'btn primary', onclick: () => { chrome.runtime.openOptionsPage(); window.close(); } }, 'Open dashboard'))
  );
}

onThemeChange(paint);
refresh();
setInterval(() => { if (!app.contains(document.activeElement)) refresh(); }, 3000);
