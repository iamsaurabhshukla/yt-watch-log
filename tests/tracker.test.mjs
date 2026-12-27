import test from 'node:test';
import assert from 'node:assert/strict';
import { sim, T0 } from './helpers.mjs';
import { Tracker, GAP_MS, sanitizeSnap } from '../src/core/tracker.js';

const playing = (s) => s.play === 'playing';
const paused = (s) => s.play === 'paused';

test('1. playing in the front tab of the focused window, then paused while staying on the tab', () => {
  const s = sim();
  s.snapshot(10); s.adv(60);
  s.snapshot(10, { play: 'paused' }); s.adv(30);
  s.snapshot(10, { play: 'playing' }); s.adv(20);
  s.tr.onTabRemoved(10, s.now());
  assert.equal(s.secs((x) => playing(x) && x.active && x.focused), 80);
  assert.equal(s.secs((x) => paused(x) && x.active && x.focused), 30);
  assert.equal(new Set(s.segs().map((x) => x.sid)).size, 1, 'one session');
});

test('2. video keeps playing but another tab comes to the front (background-tab playing)', () => {
  const s = sim();
  s.snapshot(10); s.adv(40);
  s.tr.onTabs([s.info(10, { active: false }), s.info(11, { active: true })], s.now()); s.adv(100);
  s.tr.onTabRemoved(10, s.now());
  assert.equal(s.secs((x) => playing(x) && x.active), 40);
  assert.equal(s.secs((x) => playing(x) && !x.active), 100);
});

test('3. video paused, then another tab is opened in front (paused in a background tab)', () => {
  const s = sim();
  s.snapshot(10, { play: 'paused' }); s.adv(15);
  s.tr.onTabs([s.info(10, { active: false })], s.now()); s.awake(3600);
  s.tr.onTabRemoved(10, s.now());
  assert.equal(s.secs((x) => paused(x) && x.active), 15);
  assert.equal(s.secs((x) => paused(x) && !x.active), 3600);
  assert.equal(s.secs(playing), 0);
});

test('4. window loses focus (other app in front) while the video plays', () => {
  const s = sim();
  s.snapshot(10); s.adv(30);
  s.focusWin(null); s.adv(50);
  s.focusWin(1); s.adv(10);
  s.tr.onTabRemoved(10, s.now());
  assert.equal(s.secs((x) => playing(x) && x.focused), 40);
  assert.equal(s.secs((x) => playing(x) && !x.focused && x.active), 50);
});

test('5. window minimized while playing', () => {
  const s = sim();
  s.snapshot(10); s.adv(10);
  s.setWindows([{ id: 1, focused: false, state: 'minimized' }]); s.adv(25);
  s.tr.onTabRemoved(10, s.now());
  assert.equal(s.secs((x) => playing(x) && x.minimized), 25);
});

test('6. closing the tab ends the segment exactly then', () => {
  const s = sim();
  s.snapshot(10); s.adv(77);
  s.tr.onTabRemoved(10, s.now()); s.adv(500);
  assert.equal(s.secs(playing), 77);
  assert.equal(s.tr.openView(s.now()).length, 0);
});

test('7. a new video in the same tab (autoplay/navigation) starts a new session', () => {
  const s = sim();
  s.snapshot(10, { videoId: 'AAAAAAAAAAA' }); s.adv(60);
  s.snapshot(10, { videoId: 'BBBBBBBBBBB' }); s.adv(60);
  s.tr.onTabRemoved(10, s.now());
  const sids = [...new Set(s.segs().map((x) => x.sid))];
  assert.equal(sids.length, 2);
});

test('8. ad playback is flagged separately', () => {
  const s = sim();
  s.snapshot(10, { ad: true }); s.adv(15);
  s.snapshot(10, { ad: false }); s.adv(100);
  s.tr.onTabRemoved(10, s.now());
  assert.equal(s.secs((x) => playing(x) && x.ad), 15);
  assert.equal(s.secs((x) => playing(x) && !x.ad), 100);
});

test('9. picture-in-picture while another tab is in front', () => {
  const s = sim();
  s.snapshot(10, { pip: true }, { active: false }); s.adv(90);
  s.tr.onTabRemoved(10, s.now());
  assert.equal(s.secs((x) => playing(x) && x.pip && !x.active), 90);
});

test('10. two tabs playing at once are two overlapping segments', () => {
  const s = sim();
  s.snapshot(10); s.snapshot(11, { videoId: 'CCCCCCCCCCC' }, { active: false }); s.adv(60);
  s.tr.onTabRemoved(10, s.now()); s.tr.onTabRemoved(11, s.now());
  assert.equal(s.secs(playing), 120);
});

test('11. sleep / suspend: no activity for a long time closes segments at the last sign of life', () => {
  const s = sim();
  s.snapshot(10); s.adv(30);
  s.tr.tick(s.now()); const alive = s.now();
  s.adv(3 * 3600);
  s.tr.tick(s.now());
  assert.equal(s.secs(playing), 30, 'time during the gap is NOT counted');
  const g = s.events().find((e) => e.type === 'gap');
  assert.ok(g && g.start === alive && g.end === s.now());
  s.snapshot(10); s.adv(10); s.tr.onTabRemoved(10, s.now());
  assert.equal(s.secs(playing), 40);
});

test('12. browser crash/restart: open segment closed at last persisted heartbeat, tab ids cleared', () => {
  const s = sim();
  s.snapshot(10); s.adv(45); s.snapshot(10); // heartbeat at +45s
  const crashState = JSON.parse(JSON.stringify(s.tr.serialize()));
  const tr2 = new Tracker(crashState);
  const later = s.now() + 4 * 3600 * 1000;
  tr2.recover(later, 'startup');
  const segs = tr2.s.outbox.filter((o) => o.store === 'segments').map((o) => o.rec);
  assert.equal(segs.length, 1);
  assert.equal(segs[0].end, s.now());
  assert.equal(segs[0].recovered, true);
  assert.deepEqual(tr2.s.tabs, {});
  assert.ok(tr2.s.outbox.some((o) => o.rec.type === 'browser_closed'));
});

test('13. service-worker restart in the middle of tracking loses nothing', () => {
  const s = sim();
  s.snapshot(10); s.adv(30);
  const tr2 = new Tracker(JSON.parse(JSON.stringify(s.tr.serialize())));
  s.adv(30);
  tr2.onSnapshot(s.info(10), s.snap(), s.now());
  s.adv(30);
  tr2.onTabRemoved(10, s.now());
  const total = tr2.s.outbox.filter((o) => o.store === 'segments').reduce((a, o) => a + (o.rec.end - o.rec.start) / 1000, 0);
  assert.equal(total, 90);
});

test('14. a tab that stops answering is closed at its last confirmed moment', () => {
  const s = sim();
  s.snapshot(10); s.adv(20);
  s.snapshot(10); s.adv(30); // last confirm at +20, then silence until +50
  s.tr.onPollFail(10, s.now());
  assert.equal(s.secs(playing), 20);
  assert.ok(s.events().some((e) => e.type === 'unresponsive'));
  s.snapshot(10); s.adv(5); s.tr.onTabRemoved(10, s.now());
  assert.ok(s.events().some((e) => e.type === 'tab_gap'));
  assert.equal(s.secs(playing), 25);
});

test('15. playback speed change splits the segment and records the rate', () => {
  const s = sim();
  s.snapshot(10, { rate: 1 }); s.adv(60);
  s.snapshot(10, { rate: 2 }); s.adv(60);
  s.tr.onTabRemoved(10, s.now());
  const rates = s.segs().map((x) => x.rate);
  assert.deepEqual(rates, [1, 2]);
});

test('16. incognito tabs are ignored', () => {
  const s = sim();
  s.snapshot(10, {}, { incognito: true }); s.adv(60);
  assert.equal(s.all().length, 0);
});

test('17. pausing tracking from the popup, then resuming, logs the off period', () => {
  const s = sim();
  s.snapshot(10); s.adv(20);
  s.tr.setTracking(false, s.now()); s.adv(600);
  s.snapshot(10);
  assert.equal(s.all().filter((x) => x.end > x.start).length, 1, 'nothing recorded while off');
  s.tr.setTracking(true, s.now());
  const off = s.events().find((e) => e.type === 'tracking_off');
  assert.equal(off.end - off.start, 600000);
  s.snapshot(10); s.adv(10); s.tr.onTabRemoved(10, s.now());
  assert.equal(s.secs(playing), 30);
});

test('18. music.youtube.com can be switched off', () => {
  const s = sim();
  s.tr.setOptions({ includeMusic: false });
  s.snapshot(10, { page: 'music' }); s.adv(60);
  assert.equal(s.all().length, 0);
});

test('19. system idle / locked is recorded but playing time still counts', () => {
  const s = sim();
  s.snapshot(10); s.adv(30);
  s.tr.onIdle('idle', s.now()); s.awake(120);
  s.tr.onIdle('locked', s.now()); s.awake(60);
  s.tr.onTabRemoved(10, s.now());
  assert.equal(s.secs((x) => playing(x) && x.idle === 'idle'), 120);
  assert.equal(s.secs((x) => playing(x) && x.idle === 'locked'), 60);
  assert.equal(s.secs(playing), 210);
});

test('20. buffering, ended and "player not detected" are separate states', () => {
  const s = sim();
  s.snapshot(10, { play: 'buffering' }); s.adv(5);
  s.snapshot(10, { play: 'playing' }); s.adv(10);
  s.snapshot(10, { play: 'ended' }); s.adv(7);
  s.snapshot(10, { play: 'unknown' }); s.adv(3);
  s.tr.onTabRemoved(10, s.now());
  assert.equal(s.secs((x) => x.play === 'buffering'), 5);
  assert.equal(s.secs(playing), 10);
  assert.equal(s.secs((x) => x.play === 'ended'), 7);
  assert.equal(s.secs((x) => x.play === 'unknown'), 3);
});

test('21. leaving YouTube (browsing, no video) then returning is a new session', () => {
  const s = sim();
  s.snapshot(10); s.adv(30);
  s.snapshot(10, { videoId: '', play: 'none', page: 'browse' }); s.adv(20);
  s.snapshot(10); s.adv(10);
  s.tr.onTabRemoved(10, s.now());
  const sids = s.segs().filter((x) => x.videoId).map((x) => x.sid);
  assert.equal(new Set(sids).size, 2);
  assert.equal(s.secs((x) => x.play === 'none'), 20);
});

test('22. miniplayer: video continues on a browse page under the same session', () => {
  const s = sim();
  s.snapshot(10); s.adv(30);
  s.snapshot(10, { mini: true }); s.adv(30);
  s.tr.onTabRemoved(10, s.now());
  const sids = new Set(s.segs().map((x) => x.sid));
  assert.equal(sids.size, 1);
  assert.equal(s.secs((x) => playing(x) && x.mini), 30);
});

test('23. tab dragged to another window (window id changes)', () => {
  const s = sim();
  s.setWindows([{ id: 1, focused: true, state: 'normal' }, { id: 2, focused: false, state: 'normal' }]);
  s.snapshot(10); s.adv(30);
  s.tr.onTabs([s.info(10, { windowId: 2 })], s.now()); s.adv(30);
  s.tr.onTabRemoved(10, s.now());
  assert.equal(s.secs((x) => playing(x) && x.windowId === 1 && x.focused), 30);
  assert.equal(s.secs((x) => playing(x) && x.windowId === 2 && !x.focused), 30);
});

test('24. tab id replaced by the browser keeps the same state', () => {
  const s = sim();
  s.snapshot(10); s.adv(30);
  s.tr.onTabReplaced(99, 10, s.now());
  assert.ok(s.tr.has(99) && !s.tr.has(10));
  s.snapshot(99); s.adv(30);
  s.tr.onTabRemoved(99, s.now());
  assert.equal(s.secs(playing), 60);
});

test('25. discarded (sleeping) tab stops counting', () => {
  const s = sim();
  s.snapshot(10, {}, { active: false }); s.adv(30);
  s.tr.onTabs([s.info(10, { active: false, discarded: true })], s.now()); s.adv(500);
  assert.equal(s.secs(playing), 30);
});

test('26. clock moved backwards is logged and never produces negative time', () => {
  const s = sim();
  s.snapshot(10); s.adv(60);
  s.tr.touch(s.now() - 3600 * 1000);
  assert.ok(s.events().some((e) => e.type === 'clock_backward'));
  assert.ok(s.segs().every((x) => x.end > x.start));
});

test('27. page unload (bye) closes the segment', () => {
  const s = sim();
  s.snapshot(10); s.adv(12);
  s.tr.onBye(10, s.now()); s.adv(100);
  assert.equal(s.secs(playing), 12);
});

test('28. invalid / hostile snapshots are rejected', () => {
  assert.equal(sanitizeSnap(null), null);
  assert.equal(sanitizeSnap({ page: 'x', play: 'playing' }), null);
  assert.equal(sanitizeSnap({ page: 'watch', play: 'rm -rf' }), null);
  const ok = sanitizeSnap({ page: 'watch', play: 'playing', videoId: '<script>', rate: 9999, title: 'a'.repeat(5000) });
  assert.equal(ok.videoId, '');
  assert.equal(ok.rate, 16);
  assert.equal(ok.title.length, 300);
  const s = sim();
  s.tr.onSnapshot({ tabId: -5 }, s.snap(), s.now());
  s.tr.onSnapshot(s.info(10), { nonsense: true }, s.now());
  assert.equal(s.all().length, 0);
});

test('29. muted and fullscreen changes are recorded', () => {
  const s = sim();
  s.snapshot(10); s.adv(10);
  s.snapshot(10, { muted: true, fs: true }); s.adv(10);
  s.tr.onTabRemoved(10, s.now());
  assert.equal(s.secs((x) => x.muted && x.fs), 10);
});

test('30. heartbeats with unchanged state do not fragment segments', () => {
  const s = sim();
  for (let i = 0; i < 60; i++) { s.snapshot(10); s.adv(5); }
  s.tr.onTabRemoved(10, s.now());
  assert.equal(s.segs().length, 1);
  assert.equal(s.secs(playing), 300);
});

test('31. video metadata is queued once per change, not once per heartbeat', () => {
  const s = sim();
  for (let i = 0; i < 10; i++) { s.snapshot(10); s.adv(5); }
  const vids = s.tr.s.outbox.filter((o) => o.store === 'videos');
  assert.equal(vids.length, 1);
  s.snapshot(10, { title: 'Lecture 1 (updated)' });
  assert.equal(s.tr.s.outbox.filter((o) => o.store === 'videos').length, 2);
});

test('32. extension reload: open segments closed at last life sign, tabs re-synced', () => {
  const s = sim();
  s.snapshot(10); s.adv(20); s.snapshot(10);
  s.adv(5);
  s.tr.recover(s.now(), 'install');
  assert.equal(s.secs(playing), 20);
  assert.ok(s.tr.has(10), 'tab kept for re-poll');
  assert.deepEqual(s.tr.needsPoll(s.now()), [10]);
  s.snapshot(10); s.adv(10); s.tr.onTabRemoved(10, s.now());
  assert.equal(s.secs(playing), 30);
});

test('33. needsPoll asks quiet tabs only', () => {
  const s = sim();
  s.snapshot(10); s.adv(5);
  assert.deepEqual(s.tr.needsPoll(s.now()), []);
  s.adv(20);
  assert.deepEqual(s.tr.needsPoll(s.now()), [10]);
});

test('34. only the gap threshold triggers a gap (normal 30s alarm gaps do not)', () => {
  const s = sim();
  s.snapshot(10);
  for (let i = 0; i < 10; i++) { s.adv(30); s.tr.tick(s.now()); s.snapshot(10); }
  assert.equal(s.events().filter((e) => e.type === 'gap').length, 0);
  assert.equal(GAP_MS, 120000);
});

test('35. tab in front but completely covered by another window is distinguished', () => {
  const s = sim();
  s.snapshot(10, { vis: true }); s.adv(20);
  s.snapshot(10, { vis: false }); s.adv(40);
  s.tr.onTabRemoved(10, s.now());
  assert.equal(s.secs((x) => playing(x) && x.active && !x.vis), 40);
  assert.equal(s.secs((x) => playing(x) && x.vis), 20);
});
