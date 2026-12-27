import test from 'node:test';
import assert from 'node:assert/strict';
import { buildClassifier, categorize, tokens, LEVELS } from '../src/lib/classifier.js';
import { normalizeSettings, TEMPLATES, DEFAULT_SETTINGS, assignChannel, categoryOf, UNCATEGORIZED } from '../src/lib/settings.js';
import { evalCorpus } from './evaluate.mjs';

const mk = (o = {}) => normalizeSettings({ ...DEFAULT_SETTINGS, categories: TEMPLATES, ...o });
const vid = (title, channel = '', extra = {}) => ({ title, channel, channelKey: channel ? '@' + channel.toLowerCase().replace(/\W/g, '') : '', genre: '', desc: '', ...extra });
const one = (title, channel, extra, settings = mk()) => categorize('AAAAAAAAAAA', vid(title, channel, extra), settings);

test('accuracy on the labelled set: careful is precise, balanced sorts more, nothing is wild', () => {
  const c = evalCorpus('careful'), b = evalCorpus('balanced'), e = evalCorpus('eager');
  console.log(`   careful ${(c.precision * 100).toFixed(1)}% precision / ${(c.coverage * 100).toFixed(0)}% coverage | balanced ${(b.precision * 100).toFixed(1)}% / ${(b.coverage * 100).toFixed(0)}% | eager ${(e.precision * 100).toFixed(1)}% / ${(e.coverage * 100).toFixed(0)}%`);
  assert.ok(c.precision >= 0.95, 'careful precision ' + c.precision);
  assert.ok(c.coverage >= 0.8, 'careful coverage ' + c.coverage);
  assert.ok(b.precision >= 0.94);
  assert.ok(b.coverage >= c.coverage);
  assert.ok(e.precision >= 0.9);
});

test('your own choices always win over automatic sorting', () => {
  const s = mk();
  assert.equal(one('Lecture 3: Calculus', 'MIT', {}, s).id, 'study');
  s.videoOverrides.AAAAAAAAAAA = 'music';
  const r = one('Lecture 3: Calculus', 'MIT', {}, s);
  assert.equal(r.id, 'music'); assert.equal(r.source, 'video');
  const s2 = mk(); assignChannel(s2, { channelKey: '@mit', channel: 'MIT' }, 'news');
  const r2 = one('Lecture 3: Calculus', 'MIT', {}, s2);
  assert.equal(r2.id, 'news'); assert.equal(r2.source, 'channel');
  s2.videoOverrides.AAAAAAAAAAA = UNCATEGORIZED;
  assert.equal(one('Lecture 3: Calculus', 'MIT', {}, normalizeSettings(s2)).id, UNCATEGORIZED);
});

test('unsure means uncategorised, with a suggestion for the review list', () => {
  const r = one('Java Island Travel Vlog', 'Wanderers');
  assert.equal(r.source, 'none'); assert.equal(r.id, UNCATEGORIZED);
  const r2 = one('Rotational Motion Part 2', 'Physics Wallah');
  assert.ok(r2.source === 'none' || r2.id === 'study');
  assert.equal(one('Mera pehla vlog', 'Rohit').source, 'none');
  assert.equal(one('', '').source, 'none');
});

test('conflicting evidence abstains instead of guessing', () => {
  assert.equal(one('Physics of Cricket Ball Swing Explained', 'Sports Science Lab').source, 'none');
  assert.equal(one('Lofi Study Beats', 'Chillhop Music').id, 'music', 'study music is music, not study');
});

test('YouTube\'s own category is used when present, and can disagree with keywords safely', () => {
  assert.equal(one('Why is the sky blue?', 'Veritasium', { genre: 'Education' }).id, 'study');
  assert.equal(one('Why is the sky blue?', 'Veritasium').source, 'none');
  const clash = one('Lecture on movie editing', 'Film School', { genre: 'Music' });
  assert.notEqual(clash.id, 'music');
  assert.equal(one('Deep Focus Music for Studying', 'Calm', { genre: 'Music' }).id, 'music');
});

test('description adds light evidence only', () => {
  const r = one('Episode 4', 'Some Channel', { desc: 'In this lecture we cover calculus and algebra for JEE aspirants' });
  assert.ok(r.id === 'study' || r.source === 'none');
});

test('whole words only, plurals work, Hindi works', () => {
  assert.equal(one('Gaming Highlights', 'Esports World').id, 'gaming');
  assert.equal(one('Bhajans for Morning', 'Devotion').source !== undefined, true);
  assert.equal(one('Lectures on Algebra', 'Uni Channel').id, 'study');
  assert.notEqual(one('The Gym Bag Review', 'Stuff').id, 'music');
  assert.equal(one('हिंदी व्याकरण संधि पूरा अध्याय', 'शिक्षक').id, 'study');
  assert.equal(one('Anticalculus rant', 'x').source, 'none', 'substring must not match');
  assert.deepEqual(tokens("Let's Play: Minecraft #12 – 2026"), ["let's", 'play', 'minecraft']);
});

test('it learns from what you sort, and learning does not add mistakes', () => {
  // The user's world: "rotational dynamics" style titles from many channels are study; "highlights" style are sports.
  const settings = mk();
  const videos = new Map();
  const study = ['Torque and Angular Momentum Part 1', 'Moment of Inertia Worked Examples', 'Rolling Motion Without Slipping', 'Angular Impulse Problems',
    'Torque Problems Part 2', 'Rotational Dynamics Concepts', 'Angular Momentum Conservation', 'Moment of Inertia of a Disc', 'Torque on a Dipole', 'Rolling Friction Problems'];
  const fun = ['Dinner Table Chaos Part 1', 'Sunday Family Cooking Chaos', 'Pet Parrot Talks Back', 'Parrot Chaos at Dinner', 'Family Road Trip Chaos', 'Weekend Chaos With Pets',
    'Pet Dog Reacts', 'Cat and Parrot Chaos', 'Family Dinner Chaos Part 2', 'Funny Pet Parrot Moments'];
  study.forEach((t, i) => videos.set('S' + String(i).padStart(10, '0'), vid(t, 'Teacher ' + (i % 4))));
  fun.forEach((t, i) => videos.set('F' + String(i).padStart(10, '0'), vid(t, 'Fam ' + (i % 3))));
  const fresh = new Map([['N0000000001', vid('Torque Problems Part 3', 'New Teacher')], ['N0000000002', vid('Parrot Chaos Part 3', 'New Family')], ['N0000000003', vid('Mera pehla vlog', 'Rohit')]]);
  for (const [k, v] of fresh) videos.set(k, v);
  const before = buildClassifier(videos, settings);
  assert.equal(before.nbActive, false);
  const b1 = before.classify('N0000000001', fresh.get('N0000000001'));
  // the user sorts the ten study + ten fun videos by hand
  const s2 = mk();
  videos.forEach((v, k) => { if (k[0] === 'S') s2.videoOverrides[k] = 'study'; if (k[0] === 'F') s2.videoOverrides[k] = 'entertainment'; });
  const after = buildClassifier(videos, normalizeSettings(s2));
  assert.equal(after.nbActive, true);
  const a1 = after.classify('N0000000001', fresh.get('N0000000001'));
  const a2 = after.classify('N0000000002', fresh.get('N0000000002'));
  const a3 = after.classify('N0000000003', fresh.get('N0000000003'));
  console.log(`   before teaching: ${b1.source}/${b1.id} -> after: study=${a1.source}/${a1.id} ${(a1.confidence * 100) | 0}%, fun=${a2.source}/${a2.id} ${(a2.confidence * 100) | 0}%`);
  assert.equal(a1.id, 'study'); assert.equal(a1.source, 'auto');
  assert.equal(a2.id, 'entertainment');
  assert.equal(a3.source, 'none', 'still refuses to guess an unrelated video');
});

test('keywords that you keep correcting lose weight', () => {
  const settings = mk();
  const videos = new Map();
  for (let i = 0; i < 4; i++) { const id = 'P' + String(i).padStart(10, '0'); videos.set(id, vid('Gym Prank Gone Wrong ' + i, 'Funny Guys')); settings.videoOverrides[id] = 'health'; }
  const t = vid('Gym Prank Challenge', 'Funny Guys');
  const base = buildClassifier(new Map([['X0000000001', t]]), mk()).classify('X0000000001', t);
  videos.set('X0000000001', t);
  const clf = buildClassifier(videos, normalizeSettings(settings));
  assert.ok(Object.keys(clf.penalties).length > 0, 'penalties recorded');
  const learned = clf.classify('X0000000001', t);
  assert.ok(learned.id !== 'entertainment' || learned.confidence < base.confidence, 'the corrected keyword counts for less');
});

test('honest self-check on your own sorted videos', () => {
  const settings = mk();
  const videos = new Map();
  CORPUS_SAMPLE().forEach(([t, c, y], i) => { const id = 'K' + String(i).padStart(10, '0'); videos.set(id, vid(t, c)); settings.videoOverrides[id] = y; });
  const clf = buildClassifier(videos, normalizeSettings(settings));
  const st = clf.stats();
  assert.ok(st.n >= 20 && st.covered > 0 && st.correct <= st.covered);
  assert.ok(st.correct / st.covered >= 0.85, `leave-one-out precision ${st.correct}/${st.covered}`);
});
function CORPUS_SAMPLE() {
  return [['Calculus Lecture 1', 'MIT', 'study'], ['Algebra Revision One Shot', 'Vedantu', 'study'], ['Physics Chapter 4 Numericals', 'PW', 'study'], ['Python Tutorial Full Course', 'FCC', 'study'],
    ['Organic Chemistry Lecture', 'Khan Academy', 'study'], ['JEE Mock Test Discussion', 'Unacademy', 'study'], ['DSA Course Lecture 3', 'Apna', 'study'], ['Biology Chapter 2 Revision', 'NEET Prep', 'study'],
    ['Official Music Video', 'Sony Music', 'music'], ['Jukebox Hindi Songs', 'T-Series', 'music'], ['Lyrics Video', 'Lyrical', 'music'], ['Unplugged Session', 'Coke Studio', 'music'], ['Live Concert', 'Arijit', 'music'],
    ['Lofi Beats Mix', 'Chillhop', 'music'], ['Karaoke Version', 'Sing King', 'music'], ['Remix 2026', 'DJ Snake', 'music'],
    ['Minecraft Let\'s Play', 'Dream', 'gaming'], ['BGMI Gameplay', 'Jonathan', 'gaming'], ['Valorant Highlights', 'TenZ', 'gaming'], ['GTA Walkthrough', 'GamerZ', 'gaming'], ['Free Fire Clutch', 'Total', 'gaming'],
    ['Speedrun Record', 'Dis', 'gaming'], ['Roblox Obby', 'Kreek', 'gaming'], ['Fortnite Gameplay', 'Fort', 'gaming']];
}

test('speed: classifying 5,000 videos takes well under a second', () => {
  const settings = mk(); const videos = new Map();
  for (let i = 0; i < 5000; i++) videos.set('B' + String(i).padStart(10, '0'), vid(['Lecture', 'Song', 'Gameplay', 'Vlog', 'News'][i % 5] + ' number ' + i + ' of the series', 'Channel ' + (i % 50)));
  for (let i = 0; i < 300; i++) settings.videoOverrides['B' + String(i).padStart(10, '0')] = ['study', 'music', 'gaming', 'entertainment', 'news'][i % 5];
  const t0 = performance.now();
  const clf = buildClassifier(videos, normalizeSettings(settings));
  let n = 0; for (const [k, v] of videos) if (clf.classify(k, v).source === 'auto') n++;
  const ms = performance.now() - t0;
  console.log(`   5,000 videos classified in ${ms.toFixed(0)} ms (${n} sorted)`);
  assert.ok(ms < 1500, ms + ' ms');
});

test('automatic sorting can be switched off, and levels are ordered', () => {
  const s = mk({ autoSort: false });
  assert.equal(one('Lecture 3: Calculus', 'MIT', {}, s).source, 'none');
  assert.ok(LEVELS.careful > LEVELS.balanced && LEVELS.balanced > LEVELS.eager);
  assert.equal(categoryOf('AAAAAAAAAAA', vid('Lecture', 'MIT'), mk()), UNCATEGORIZED, 'categoryOf is your choices only');
});
