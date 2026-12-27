import test from 'node:test';
import assert from 'node:assert/strict';
import { Tracker, GAP_MS } from '../src/core/tracker.js';

// Deterministic PRNG so any failure can be replayed from its seed.
function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

const VIDEOS = ['AAAAAAAAAAA', 'BBBBBBBBBBB', 'CCCCCCCCCCC', ''];
const PLAYS = ['playing', 'playing', 'playing', 'paused', 'paused', 'buffering', 'ended', 'unknown', 'none'];
const T0 = Date.parse('2026-12-20T00:00:00Z');

function runSequence(seed, steps, { roundTrip, clockJumps = false }) {
  const r = rng(seed), pick = (a) => a[Math.floor(r() * a.length)];
  let tr = new Tracker();
  let now = T0;
  let maxNow = T0;
  const log = [];
  const tabInfo = (id, o = {}) => ({ tabId: id, windowId: pick([1, 1, 2]), active: r() < 0.5, audible: r() < 0.3, incognito: r() < 0.03, discarded: r() < 0.03, url: 'https://www.youtube.com/watch?v=AAAAAAAAAAA', ...o });
  const snap = () => { const v = pick(VIDEOS); return { page: v ? pick(['watch', 'watch', 'short', 'music']) : 'browse', videoId: v, play: v ? pick(PLAYS) : 'none', metaReady: r() < 0.8, title: 'T' + Math.floor(r() * 5), channel: 'C' + Math.floor(r() * 3), channelKey: '@c' + Math.floor(r() * 3),
    ad: r() < 0.1, rate: pick([1, 1, 1.5, 2]), muted: r() < 0.2, fs: r() < 0.1, pip: r() < 0.1, vis: r() < 0.8, mini: r() < 0.1, live: r() < 0.05, dur: 100, genre: r() < 0.2 ? 'Education' : '', desc: '' }; };
  const roundtrip = () => { if (roundTrip) tr = new Tracker(JSON.parse(JSON.stringify(tr.serialize()))); };
  tr.onWindows([{ id: 1, focused: true, state: 'normal' }, { id: 2, focused: false, state: 'normal' }], now);
  let lastAliveSeen = now;
  for (let i = 0; i < steps; i++) {
    const big = r() < 0.04;
    now += big ? Math.floor(130000 + r() * 7_200_000) : Math.floor(r() * 45000);
    if (clockJumps && r() < 0.02) now -= Math.floor(r() * 4_000_000);
    maxNow = Math.max(maxNow, now);
    const id = 1 + Math.floor(r() * 4);
    const k = r();
    if (k < 0.34) tr.onSnapshot(tabInfo(id), snap(), now);
    else if (k < 0.42) tr.onWindows([{ id: 1, focused: r() < 0.6, state: r() < 0.1 ? 'minimized' : 'normal' }, { id: 2, focused: r() < 0.2, state: 'normal' }], now);
    else if (k < 0.48) tr.onIdle(pick(['active', 'idle', 'locked']), now);
    else if (k < 0.58) tr.tick(now);
    else if (k < 0.68) tr.onTabs([1, 2, 3, 4].filter(() => r() < 0.6).map((t) => tabInfo(t)), now);
    else if (k < 0.74) tr.onTabRemoved(id, now);
    else if (k < 0.77) tr.onTabReplaced(10 + Math.floor(r() * 5), id, now);
    else if (k < 0.81) tr.onBye(id, now);
    else if (k < 0.86) tr.onPollFail(id, now);
    else if (k < 0.89) tr.setTracking(r() < 0.5, now);
    else if (k < 0.91) tr.recover(now, pick(['startup', 'install', 'update']));
    else tr.onTabs([tabInfo(id)], now);
    log.push(k.toFixed(3));
    roundtrip();
    lastAliveSeen = Math.max(lastAliveSeen, now);
  }
  // finish: close everything the way a tab-close storm would
  for (const id of Object.keys(tr.s.tabs)) tr.onTabRemoved(Number(id), now);
  return { tr, now, maxNow, T0 };
}

const segsOf = (tr) => tr.s.outbox.filter((o) => o.store === 'segments').map((o) => o.rec);
const evsOf = (tr) => tr.s.outbox.filter((o) => o.store === 'events').map((o) => o.rec);

test('fuzz: invariants hold across 600 random 150-step histories (sleep, crashes, tab swaps, pauses)', () => {
  for (let seed = 1; seed <= 600; seed++) {
    const { tr, maxNow } = runSequence(seed, 150, { roundTrip: false });
    const segs = segsOf(tr), evs = evsOf(tr);
    const where = `seed ${seed}`;
    const uids = new Set();
    for (const s of tr.s.outbox) { assert.ok(!uids.has(s.rec.uid) || s.store === 'videos', `${where}: duplicate uid ${s.rec.uid}`); if (s.store !== 'videos') uids.add(s.rec.uid); }
    const byTab = new Map();
    for (const s of segs) {
      assert.ok(Number.isFinite(s.start) && Number.isFinite(s.end) && s.end > s.start, `${where}: bad interval`);
      assert.ok(s.start >= T0 && s.end <= maxNow, `${where}: segment outside observed time`);
      assert.ok(['playing', 'paused', 'buffering', 'ended', 'unknown', 'none'].includes(s.play), `${where}: bad state`);
      if (!byTab.has(s.tabId)) byTab.set(s.tabId, []);
      byTab.get(s.tabId).push(s);
    }
    for (const [tab, list] of byTab) {
      list.sort((a, b) => a.start - b.start);
      for (let i = 1; i < list.length; i++) assert.ok(list[i].start >= list[i - 1].end, `${where}: tab ${tab} segments overlap`);
      const playing = list.filter((s) => s.play === 'playing').reduce((a, s) => a + s.end - s.start, 0);
      assert.ok(playing <= maxNow - T0, `${where}: more playing time than wall time`);
    }
    for (const g of evs.filter((e) => e.type === 'gap')) {
      assert.ok(g.end >= g.start, `${where}: gap reversed`);
      for (const s of segs) assert.ok(s.start >= g.end || s.end <= g.start, `${where}: segment counted across a sleep gap [${g.start}, ${g.end}] seg [${s.start}, ${s.end}]`);
    }
    assert.doesNotThrow(() => JSON.stringify(tr.serialize()), where);
  }
});

test('fuzz: saving and restoring state after EVERY step changes nothing (service-worker restarts are harmless)', () => {
  for (let seed = 1; seed <= 250; seed++) {
    const a = runSequence(seed, 120, { roundTrip: false });
    const b = runSequence(seed, 120, { roundTrip: true });
    assert.deepEqual(b.tr.s.outbox, a.tr.s.outbox, `seed ${seed}: outbox differs after restarts`);
    assert.deepEqual(b.tr.s.tabs, a.tr.s.tabs, `seed ${seed}: tabs differ after restarts`);
  }
});

test('fuzz: a jumping system clock never produces negative or reversed time', () => {
  for (let seed = 1; seed <= 300; seed++) {
    const { tr } = runSequence(seed, 150, { roundTrip: true, clockJumps: true });
    for (const s of segsOf(tr)) assert.ok(s.end > s.start, `seed ${seed}: reversed segment`);
    for (const e of evsOf(tr)) assert.ok(e.end >= e.start, `seed ${seed}: reversed event ${e.type}`);
  }
});

test('fuzz: tracking turned off records nothing and logs exactly the off period', () => {
  const tr = new Tracker();
  let now = T0;
  tr.onWindows([{ id: 1, focused: true, state: 'normal' }], now);
  tr.onSnapshot({ tabId: 1, windowId: 1, active: true, audible: false, incognito: false, discarded: false, url: 'https://www.youtube.com/' }, { page: 'watch', videoId: 'AAAAAAAAAAA', play: 'playing' }, now);
  now += 30000; tr.setTracking(false, now); const offAt = now;
  for (let i = 0; i < 20; i++) { now += 20000; tr.onSnapshot({ tabId: 1, windowId: 1, active: true, url: 'https://www.youtube.com/' }, { page: 'watch', videoId: 'AAAAAAAAAAA', play: 'playing' }, now); tr.tick(now); }
  tr.setTracking(true, now);
  const off = evsOf(tr).find((e) => e.type === 'tracking_off');
  assert.equal(off.start, offAt); assert.equal(off.end, now);
  assert.equal(segsOf(tr).reduce((a, s) => a + s.end - s.start, 0), 30000);
  assert.ok(GAP_MS > 0);
});
