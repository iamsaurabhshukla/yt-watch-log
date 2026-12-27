import test from 'node:test';
import assert from 'node:assert/strict';
import { toPieces, analyze, buildSessions, unionSeconds, bucketOf, lanesForDay } from '../src/lib/aggregate.js';
import { splitByDay, toLocalISO, startOfLocalDay, addLocalDays } from '../src/lib/time.js';
import { cell, toCSV } from '../src/lib/csv.js';
import { normalizeSettings, categoryOf, assignChannel } from '../src/lib/settings.js';
import { buildCSV } from '../src/lib/exporter.js';

const day0 = startOfLocalDay(Date.parse('2026-12-19T12:00:00'));
const H = 3600000;
const seg = (o) => ({ uid: Math.random() + '', sid: 'v1', tabId: 1, windowId: 1, videoId: 'AAAAAAAAAAA', page: 'watch', play: 'playing',
  ad: false, active: true, focused: true, minimized: false, vis: true, idle: 'active', pip: false, muted: false, fs: false, mini: false,
  live: false, rate: 1, audible: true, ...o });

test('midnight split keeps every second', () => {
  const a = day0 + 23 * H, b = day0 + 25 * H;
  const parts = splitByDay(a, b);
  assert.equal(parts.length, 2);
  assert.equal(parts[0].end, parts[1].start);
  assert.equal((parts[0].end - parts[0].start) + (parts[1].end - parts[1].start), 2 * H);
});

test('union removes overlap between tabs', () => {
  assert.equal(unionSeconds([[0, 600000], [300000, 900000], [2000000, 2060000]]), 960);
});

test('buckets distinguish every front/back/focus case', () => {
  assert.equal(bucketOf(seg({})), 'play_fg');
  assert.equal(bucketOf(seg({ focused: false })), 'play_unfocused');
  assert.equal(bucketOf(seg({ vis: false })), 'play_unfocused');
  assert.equal(bucketOf(seg({ active: false })), 'play_bgtab');
  assert.equal(bucketOf(seg({ pip: true, active: false })), 'play_pip');
  assert.equal(bucketOf(seg({ play: 'paused' })), 'paused_front');
  assert.equal(bucketOf(seg({ play: 'paused', active: false })), 'paused_other');
  assert.equal(bucketOf(seg({ play: 'none', videoId: '' })), 'browse');
  assert.equal(bucketOf(seg({ play: 'none', videoId: '', active: false })), 'open_other');
});

test('analysis: totals, media time at speed, categories by channel, midnight', () => {
  const settings = normalizeSettings({ categories: [{ id: 'study', name: 'Study', color: '#2e8b57' }, { id: 'fun', name: 'Fun', color: '#d2691e' }] });
  assignChannel(settings, { channelKey: '@prof', channel: 'Prof X' }, 'study');
  assignChannel(settings, { channelKey: '', channel: 'Funny Guy' }, 'fun');
  const videos = new Map([
    ['AAAAAAAAAAA', { videoId: 'AAAAAAAAAAA', title: 'Lecture', channel: 'Prof X', channelKey: '@prof' }],
    ['BBBBBBBBBBB', { videoId: 'BBBBBBBBBBB', title: 'Joke', channel: 'Funny Guy', channelKey: 'id:UCxxxxxxxxxxxxxxxxxxxxxx' }],
    ['CCCCCCCCCCC', { videoId: 'CCCCCCCCCCC', title: 'Other', channel: 'Nobody', channelKey: '@nobody' }]
  ]);
  const segs = [
    seg({ start: day0 + 22 * H, end: day0 + 26 * H, rate: 2, videoId: 'AAAAAAAAAAA' }),       // 4h at 2x crossing midnight
    seg({ start: day0 + 10 * H, end: day0 + 11 * H, videoId: 'BBBBBBBBBBB', sid: 'v2', active: false }),
    seg({ start: day0 + 10.5 * H, end: day0 + 11.5 * H, videoId: 'CCCCCCCCCCC', sid: 'v3', tabId: 2 }),
    seg({ start: day0 + 12 * H, end: day0 + 12.5 * H, play: 'paused', videoId: 'AAAAAAAAAAA', sid: 'v4' })
  ];
  const from = day0, to = addLocalDays(day0, 2);
  const pieces = toPieces(segs, from, to);
  const a = analyze(pieces, videos, settings, { from, to });
  assert.equal(a.days.length, 2);
  assert.equal(a.totals.play, (4 + 1 + 1) * 3600);
  assert.equal(a.totals.media, 4 * 3600 * 2 + 3600 + 3600);
  assert.equal(a.totals.paused, 1800);
  assert.equal(a.days[0].play, (2 + 1 + 1) * 3600);
  assert.equal(a.days[1].play, 2 * 3600);
  assert.equal(a.totals.union, (4 + 1.5) * 3600, 'B and C overlap for 30 min');
  const byCat = Object.fromEntries(a.cats.map((c) => [c.id, c.play]));
  assert.equal(byCat.study, 4 * 3600);
  assert.equal(byCat.fun, 3600);
  assert.equal(byCat.uncat, 3600);
  assert.equal(a.totals.watching, (4 + 1) * 3600);
  assert.equal(a.totals.background, 3600);
  assert.equal(a.videoCount, 3);
  const cStudy = a.cats.find((c) => c.id === 'study');
  assert.equal([...cStudy.channels.values()][0].name, 'Prof X');
  const ss = buildSessions(pieces, videos, settings);
  assert.ok(ss.find((s) => s.videoId === 'AAAAAAAAAAA' && s.date === '2026-12-20'));
  assert.equal(lanesForDay(pieces, '2026-12-19').length, 2, 'tab 1 and tab 2');
});

test('late-night hours and heatmap', () => {
  const settings = normalizeSettings({ bedStart: 23, bedEnd: 5 });
  const segs = [seg({ start: day0 + 22.5 * H, end: day0 + 24.5 * H })];
  const from = day0, to = addLocalDays(day0, 2);
  const a = analyze(toPieces(segs, from, to), new Map(), settings, { from, to });
  assert.equal(a.totals.late, 1.5 * 3600);
});

test('category assignment: override > channel key > channel name', () => {
  const s = normalizeSettings({ categories: [{ id: 'a', name: 'A', color: '#111111' }, { id: 'b', name: 'B', color: '#222222' }] });
  assignChannel(s, { channelKey: '@x', channel: 'X Channel' }, 'a');
  const v = { channelKey: '@renamed', channel: 'X Channel' };
  assert.equal(categoryOf('AAAAAAAAAAA', v, s), 'a');
  s.videoOverrides.AAAAAAAAAAA = 'b';
  assert.equal(categoryOf('AAAAAAAAAAA', v, s), 'b');
  assert.equal(categoryOf('ZZZZZZZZZZZ', { channelKey: '@none', channel: 'None' }, s), 'uncat');
});

test('settings normalisation rejects junk', () => {
  const s = normalizeSettings({ categories: [{ id: '<b>', name: '' }, { id: 'ok', name: 'OK', color: 'red' }], channelMap: { '@x': 'missing', '@y': 'ok' }, goalMinutes: -4 });
  assert.equal(s.categories.length, 1);
  assert.equal(s.categories[0].color, '#5b7fa6');
  assert.deepEqual(s.channelMap, { '@y': 'ok' });
  assert.equal(s.goalMinutes, 0);
});

test('CSV: quoting, unicode and formula-injection protection', () => {
  assert.equal(cell('a,b'), '"a,b"');
  assert.equal(cell('say "hi"'), '"say ""hi"""');
  assert.equal(cell('=HYPERLINK("x")'), '"\'=HYPERLINK(""x"")"');
  assert.equal(cell('+1'), "'+1");
  assert.equal(cell(-5), '-5');
  assert.equal(cell(true), '1');
  assert.equal(cell('हिंदी व्याख्यान'), 'हिंदी व्याख्यान');
  assert.equal(toCSV([{ key: 'a' }], [{ a: 'x\ny' }]), 'a\r\n"x\ny"\r\n');
});

test('all CSV datasets build and have the right row counts', () => {
  const settings = normalizeSettings({});
  const videos = new Map([['AAAAAAAAAAA', { title: 'T, "q"', channel: 'C', channelKey: '@c' }]]);
  const from = day0, to = addLocalDays(day0, 1);
  const pieces = toPieces([seg({ start: day0 + 9 * H, end: day0 + 10 * H })], from, to);
  const analysis = analyze(pieces, videos, settings, { from, to });
  const sessions = buildSessions(pieces, videos, settings);
  const ctx = { pieces, analysis, sessions, videos, events: [{ type: 'gap', start: day0, end: day0 + 1000 }], settings, from, to };
  for (const k of ['sessions', 'segments', 'daily', 'category_daily', 'categories', 'events']) {
    const r = buildCSV(k, ctx);
    assert.ok(r.text.endsWith('\r\n'));
    assert.match(r.filename, /^youtube-.*\.csv$/);
    assert.equal(r.text.split('\r\n').length - 2, r.count, k + ' row count');
  }
  assert.equal(buildCSV('sessions', ctx).count, 1);
  assert.equal(buildCSV('categories', ctx).count, 1);
  assert.match(toLocalISO(day0), /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d[+-]\d\d:\d\d$/);
});

import { validateBackup, buildBackup } from '../src/lib/backup.js';
test('backup import validates and drops hostile records', () => {
  const good = { uid: 's1', sid: 'v1', tabId: 1, windowId: 1, start: day0, end: day0 + 5000, videoId: 'AAAAAAAAAAA', page: 'watch', play: 'playing', rate: 1 };
  const bad = [{ uid: 'x', start: 5, end: 1 }, { uid: 'y', start: day0, end: day0 + 1, play: 'evil', page: 'watch' }, null, 'str', { ...good, uid: 'z', end: day0 + 99 * 86400000 }];
  const r = validateBackup({ format: 'yt-watch-log', version: 1, segments: [good, ...bad], videos: [{ videoId: 'AAAAAAAAAAA', title: 'T' }, { videoId: '<x>' }], events: [{ uid: 'e', type: 'gap', start: day0, end: day0 + 10 }] });
  assert.equal(r.ok, true);
  assert.equal(r.segments.length, 1);
  assert.equal(r.videos.length, 1);
  assert.equal(r.events.length, 1);
  assert.equal(validateBackup({ format: 'other' }).ok, false);
  assert.equal(validateBackup(null).ok, false);
  assert.ok(buildBackup({}, { segments: [], videos: [], events: [] }).format);
});

import { activeDays } from '../src/lib/aggregate.js';
test('days before tracking began are not counted as zero-use days', () => {
  const from = day0 - 5 * 24 * H, to = addLocalDays(day0, 1);
  const pieces = toPieces([seg({ start: day0 - 1 * 24 * H + 9 * H, end: day0 - 1 * 24 * H + 10 * H }), seg({ start: day0 + 9 * H, end: day0 + 10 * H })], from, to);
  const A = analyze(pieces, new Map(), normalizeSettings({}), { from, to });
  assert.equal(A.days.length, 6);
  const act = activeDays(A, '2026-12-19');
  assert.equal(act.length, 2, 'only yesterday and today');
  assert.equal(activeDays({ days: [{ date: '2026-12-19', open: 0 }] }, '2026-12-19').length, 0);
});
