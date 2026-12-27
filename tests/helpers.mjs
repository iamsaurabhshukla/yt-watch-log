import { Tracker } from '../src/core/tracker.js';

export const T0 = Date.parse('2026-12-19T10:00:00+05:30');

export function sim() {
  const tr = new Tracker();
  let t = T0;
  const api = {
    tr,
    now: () => t,
    adv: (sec) => { t += sec * 1000; },
    // time passes while the browser is awake: the 30s alarm keeps ticking
    awake: (sec) => { let left = sec; while (left > 0) { const d = Math.min(30, left); t += d * 1000; left -= d; tr.tick(t); } },
    wins: [{ id: 1, focused: true, state: 'normal' }],
    info(tabId, o = {}) {
      return { tabId, windowId: o.windowId ?? 1, active: o.active ?? true, audible: o.audible ?? false,
        incognito: o.incognito ?? false, discarded: o.discarded ?? false, url: o.url ?? 'https://www.youtube.com/watch?v=abcdefghijk' };
    },
    snap(o = {}) {
      return { page: 'watch', videoId: 'abcdefghijk', play: 'playing', metaReady: true, title: 'Lecture 1', channel: 'Prof X',
        channelKey: '@profx', ad: false, rate: 1, muted: false, fs: false, pip: false, mini: false, live: false, dur: 3600, ...o };
    },
    snapshot(tabId, snapO = {}, infoO = {}) { tr.onSnapshot(api.info(tabId, infoO), api.snap(snapO), t); },
    setWindows(list) { api.wins = list; tr.onWindows(list, t); },
    focusWin(id) { api.setWindows(api.wins.map((w) => ({ ...w, focused: w.id === id }))); },
    segs: () => tr.s.outbox.filter((o) => o.store === 'segments').map((o) => o.rec),
    events: () => tr.s.outbox.filter((o) => o.store === 'events').map((o) => o.rec),
    all: () => [...api.segs(), ...tr.openView(t)],
    secs: (pred) => api.all().filter(pred).reduce((a, s) => a + (s.end - s.start) / 1000, 0)
  };
  tr.onWindows(api.wins, t);
  return api;
}
