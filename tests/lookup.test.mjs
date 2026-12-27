import test from 'node:test';
import assert from 'node:assert/strict';
import { parseWatchPage, parseApi, lookupVideos, extractJson } from '../src/lib/lookup.js';
import { buildClassifier } from '../src/lib/classifier.js';
import { normalizeSettings, DEFAULT_SETTINGS } from '../src/lib/settings.js';
import { buildBackup, validateBackup } from '../src/lib/backup.js';

const page = (id, category, tags) => `<html><script>var ytInitialPlayerResponse = ${JSON.stringify({ videoDetails: { videoId: id, title: 'A {tricky} "title"', author: 'Chan', keywords: tags, shortDescription: 'x };</script> y' }, microformat: { playerMicroformatRenderer: { category } } })};var meta = 1;</script></html>`;

test('watch page parsing: braces and quotes inside strings, wrong video rejected', () => {
  const r = parseWatchPage(page('abcdefghijk', 'Education', ['jee', 'physics']), 'abcdefghijk');
  assert.equal(r.genre, 'Education'); assert.deepEqual(r.tags, ['jee', 'physics']); assert.equal(r.title, 'A {tricky} "title"');
  assert.equal(parseWatchPage(page('OTHERVIDEO1', 'Music', []), 'abcdefghijk'), null);
  assert.equal(parseWatchPage('<html>consent page</html>', 'abcdefghijk'), null);
  assert.equal(extractJson('ytInitialPlayerResponse = {broken', 'ytInitialPlayerResponse'), null);
});

test('API response mapping', () => {
  const m = parseApi({ items: [{ id: 'abcdefghijk', snippet: { categoryId: '17', tags: ['ipl'], title: 'T', channelTitle: 'C', description: 'd' } }, { id: 'bad' }] });
  assert.equal(m.size, 1); assert.equal(m.get('abcdefghijk').genre, 'Sports');
});

test('lookup: only unlooked videos, no cookies, only YouTube hosts, retries are limited', async () => {
  const calls = [];
  const fetchFn = async (url, o) => { calls.push([url, o]); const id = new URL(url).searchParams.get('v'); return { ok: true, text: async () => (id === 'BBBBBBBBBBB' ? 'no data' : page(id, 'Education', ['x'])) }; };
  const vids = [{ videoId: 'AAAAAAAAAAA', title: 'Kept' }, { videoId: 'BBBBBBBBBBB' }, { videoId: 'CCCCCCCCCCC', lookedAt: 1 }, { videoId: 'DDDDDDDDDDD', lookTries: 3 }];
  const p = await lookupVideos(vids, { fetchFn, pause: 0, limit: 10, now: 5 });
  assert.equal(calls.length, 2);
  for (const [url, o] of calls) { assert.ok(url.startsWith('https://www.youtube.com/watch?v=')); assert.equal(o.credentials, 'omit'); }
  assert.equal(p.get('AAAAAAAAAAA').genre, 'Education'); assert.equal(p.get('AAAAAAAAAAA').title, undefined, 'existing title is not overwritten');
  assert.deepEqual(p.get('BBBBBBBBBBB'), { lookTries: 1 });
  await assert.rejects(lookupVideos([{ videoId: 'AAAAAAAAAAA' }], { fetchFn: async () => ({ ok: false, status: 429 }) }), /slow down/);
});

const mk = () => normalizeSettings(DEFAULT_SETTINGS);
const v = (title, channel, extra = {}) => ({ title, channel, channelKey: '@' + channel.toLowerCase(), ...extra });

test('channel consensus: an unclear video follows its channel, a clear one keeps its own category', () => {
  const videos = new Map([['A1', v('Physics lecture on calculus', 'Sir')], ['A2', v('Chemistry revision one shot', 'Sir')], ['A3', v('Part 7', 'Sir')], ['A5', v('JEE physics lecture', 'Sir')], ['A4', v('Official music video song', 'Sir')], ['B1', v('Part 7', 'Other')]]);
  const clf = buildClassifier(videos, mk());
  const r = clf.classify('A3', videos.get('A3'));
  assert.equal(r.id, 'study', JSON.stringify(r)); assert.match(r.reasons.join(), /other videos from this channel/);
  assert.equal(clf.classify('A4', videos.get('A4')).id, 'music');
  assert.equal(clf.classify('B1', videos.get('B1')).source, 'none', 'no channel history, no guess');
  assert.equal(clf.channel('@sir').id, 'study'); assert.equal(clf.channel('@other'), null);
});

test('looked-up category and tags sort what titles cannot', () => {
  const videos = new Map([['A1', v('Rare moments', 'Q', { genre: 'Sports', tags: ['cricket', 'ipl'] })]]);
  assert.equal(buildClassifier(videos, mk()).classify('A1', videos.get('A1')).id, 'sports');
});

test('backups never carry an API key, and restoring never switches the network on', () => {
  const s = normalizeSettings({ lookup: true, apiKey: 'A'.repeat(39) });
  assert.equal(s.apiKey.length, 39);
  const b = buildBackup(s, { segments: [], videos: [], events: [] });
  assert.equal(b.settings.apiKey, '');
  const back = validateBackup({ ...b, settings: { lookup: true, apiKey: 'B'.repeat(39) } });
  assert.equal(back.settings.lookup, false); assert.equal(back.settings.apiKey, '');
});
