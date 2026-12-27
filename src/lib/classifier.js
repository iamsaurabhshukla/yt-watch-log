// Automatic categories for videos, fully offline. Designed to be RIGHT when it answers and to say
// "not sure" otherwise (those videos wait in the review list instead of being sorted wrongly).
//
// Order of authority:   the video you set  >  its channel's category  >  automatic  >  uncategorized
//
// Automatic = several kinds of evidence added up, then turned into a probability:
//   1. Weighted keywords in the title (full weight), channel name (0.75) and description (0.35).
//      Ambiguous words ("science", "ai", "gate") carry little weight; precise ones ("lecture", "jee") a lot.
//   2. YouTube's own category (Education, Music, Gaming ...) when the page exposes it.
//   3. A small learner (Naive Bayes) trained ONLY on videos and channels YOU sorted yourself, so it picks up
//      your own vocabulary. Weaker than 1 and 2 at first, stronger as you teach it.
//   4. Corrections: a keyword that keeps leading to categories you then change loses weight.
// A video is sorted only if the combined probability reaches the confidence level (Careful 72%,
// Balanced 60%, Eager 45%) AND the winner clearly beats the runner-up.

import { UNCATEGORIZED, nameKey, userCategory } from './settings.js';

export const LEVELS = { careful: 0.72, balanced: 0.6, eager: 0.45 };
export const LEVEL_LABEL = { careful: 'Careful (fewest mistakes)', balanced: 'Balanced', eager: 'Eager (sorts more)' };
const NONE_BASE = 1.6; // evidence needed before "unknown" stops being the most likely answer
const KEYWORD_CAP = 9;
const MARGIN = 1.0;

// ---- YouTube's own category -> evidence for the starter categories (by category id)
export const GENRE_EVIDENCE = {
  'education': { study: 3.6, tech: 0.4 },
  'science & technology': { tech: 2.4, study: 1.4 },
  'music': { music: 3.8 },
  'gaming': { gaming: 3.8 },
  'news & politics': { news: 3.8 },
  'sports': { sports: 3.8 },
  'entertainment': { entertainment: 2.6 },
  'comedy': { entertainment: 3.2 },
  'film & animation': { entertainment: 2.6 },
  'people & blogs': { entertainment: 1.0 },
  'howto & style': { health: 0.9, food: 0.9, study: 0.7 }
};

// ---- keyword weights. Unlisted: 2.0 for a word, 2.6 for a phrase (phrases are more specific).
export const KW_WEIGHT = {
  // study: precise
  'lecture': 3, 'full course': 3, 'crash course': 3, 'one shot': 3, 'jee': 3, 'neet': 3, 'upsc': 3, 'syllabus': 2.6, 'revision': 2.6,
  'ncert': 3, 'cbse': 2.8, 'icse': 2.8, 'pyq': 3, 'previous year': 2.6, 'mock test': 2.8, 'study with me': 3.2, 'opencourseware': 3,
  'khan academy': 3, 'nptel': 3, 'physics wallah': 3, 'physicswallah': 3, 'unacademy': 2.8, 'vedantu': 2.8, '3blue1brown': 3,
  'chapter': 2.3, 'tutorial': 2.3, 'physics': 2.6, 'chemistry': 2.6, 'biology': 2.4, 'maths': 2.4, 'mathematics': 2.6, 'calculus': 2.8,
  'algebra': 2.8, 'trigonometry': 2.8, 'geometry': 2.4, 'numericals': 2.8, 'derivation': 2.6, 'theorem': 2.6, 'integration': 2.2,
  'differentiation': 2.4, 'organic chemistry': 3, 'thermodynamics': 2.8, 'electrostatics': 3, 'data structures': 3, 'algorithm': 2.4,
  'algorithms': 2.4, 'dsa': 2.8, 'machine learning': 2.6, 'class 9': 2.6, 'class 10': 2.6, 'class 11': 2.6, 'class 12': 2.6,
  'board exam': 2.8, 'sample paper': 2.8, 'important questions': 2.4,
  // study: ambiguous
  'math': 1.8, 'science': 1.1, 'course': 1.6, 'exam': 1.7, 'gate': 1.0, 'java': 1.5, 'python': 1.7, 'javascript': 1.7, 'programming': 1.9,
  'doubt': 1.0, 'university': 1.4, 'lesson': 1.8, 'pomodoro': 1.4, 'problem solving': 2.0,
  // entertainment
  'trailer': 2.5, 'teaser': 2.2, 'full movie': 3, 'web series': 3, 'stand up': 2.6, 'standup': 2.6, 'stand-up': 2.6, 'prank': 2.8,
  'comedy': 2.6, 'funny': 2.0, 'roast': 2.4, 'sitcom': 2.8, 'bloopers': 2.8, 'bollywood': 1.8, 'anime': 2.2, 'cartoon': 2.2,
  'vlog': 1.4, 'reaction': 1.4, 'movie': 1.6, 'episode': 1.5, 'podcast': 1.2, 'challenge': 1.0, 'meme': 2.0, 'reels': 1.5,
  // music
  'song': 2.4, 'lyrics': 2.8, 'official video': 2.8, 'music video': 3, 'official audio': 3, 'lofi': 3, 'lo-fi': 3, 'jukebox': 3,
  'unplugged': 2.8, 'concert': 2.2, 'bhajan': 3, 'ghazal': 3, 'karaoke': 3, 'instrumental': 2.6, 'cover song': 3, 'mashup': 2.6,
  'remix': 2.6, 'playlist': 1.4, 'audio': 0.8, 'dj': 1.2, 't-series': 3, 'vevo': 3, 'music': 1.6,
  // gaming
  'gameplay': 3, 'walkthrough': 2.8, "let's play": 3, 'lets play': 3, 'minecraft': 3, 'gta': 2.8, 'pubg': 3, 'bgmi': 3, 'valorant': 3,
  'free fire': 3, 'fortnite': 3, 'speedrun': 3, 'gaming': 2.6, 'esports': 2.6, 'roblox': 3, 'clash of clans': 3, 'call of duty': 3,
  // news
  'news': 2.4, 'breaking': 1.6, 'headlines': 2.6, 'debate': 1.8, 'election': 2.4, 'parliament': 2.4, 'budget': 1.0, 'politics': 2.2,
  'press conference': 2.8, 'live updates': 2.8, 'lok sabha': 3, 'rajya sabha': 3,
  // sports
  'cricket': 2.6, 'ipl': 3, 'match highlights': 3, 'football': 2.4, 'fifa': 2.8, 'nba': 3, 'wwe': 3, 'kabaddi': 3, 'olympics': 2.6,
  'world cup': 1.8, 't20': 2.6, 'test match': 2.8, 'premier league': 3, 'tennis': 2.4, 'formula 1': 3, 'f1': 1.8, 'badminton': 2.6,
  'hockey': 2.4, 'ufc': 3,
  // tech
  'tech': 1.0, 'smartphone': 2.4, 'iphone': 2.2, 'android': 1.8, 'laptop': 2.0, 'gadget': 2.2, 'gadgets': 2.2, 'unboxing': 2.8,
  'phone review': 3, 'laptop review': 3, 'ai': 0.9, 'chatgpt': 1.5, 'openai': 1.8, 'pc build': 3, 'tech news': 3, 'software': 1.0,
  // health & food
  'workout': 2.8, 'yoga': 2.8, 'fitness': 2.4, 'diet': 1.8, 'gym': 2.2, 'meditation': 2.6, 'exercise': 2.0, 'weight loss': 2.8,
  'health tips': 2.8, 'stretching': 2.6, 'calisthenics': 3, 'mental health': 2.6,
  'recipe': 3, 'cooking': 2.8, 'street food': 3, 'food vlog': 3, 'baking': 2.8, 'chef': 2.2, 'kitchen': 1.6, 'biryani': 2.6, 'paneer': 2.6
};
const kwWeight = (k) => (Object.hasOwn(KW_WEIGHT, k) ? KW_WEIGHT[k] : k.includes(' ') ? 2.6 : 2.0);

// ---- text
const STOP = new Set(('the a an of and or to in on for with is are was be this that it its at by from as how what why who you your i we my our me about ' +
  'into up out all new vs not no do does can will just so if then than more most very full part video videos official channel hd 4k ' +
  'का की के और में से को पर है हैं यह एक ही भी तो').split(' '));
const norm = (t) => String(t || '').toLowerCase().normalize('NFKC').replace(/[\u2018\u2019]/g, "'");

export function tokens(text) {
  return norm(text).split(/[^\p{L}\p{N}\p{M}']+/u).map((t) => t.replace(/^'+|'+$/g, '')).filter((t) => t.length >= 2 && !/^\d+$/.test(t) && !STOP.has(t));
}

const escapeRe = (k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export function makeRe(k) {
  const plural = /^[a-z]{4,}$/.test(k) ? '(?:s|es)?' : '';
  return new RegExp('(?<![\\p{L}\\p{N}\\p{M}])' + escapeRe(k) + plural + '(?![\\p{L}\\p{N}\\p{M}])', 'u');
}

const matcherCache = new Map(); // category id + keyword list -> compiled
function compiled(settings) {
  return settings.categories.map((c) => {
    const key = c.id + '\u0001' + c.keywords.join('\u0002');
    let m = matcherCache.get(key);
    if (!m) {
      m = { id: c.id, list: c.keywords.map((k) => ({ k, re: makeRe(k), w: kwWeight(k) })) };
      if (matcherCache.size > 400) matcherCache.clear();
      matcherCache.set(key, m);
    }
    return m;
  });
}

// ---- rule evidence
function ruleScores(video, matchers, pen) {
  const t = norm(video.title), ch = norm(video.channel), d = norm(video.desc), tg = norm(Array.isArray(video.tags) ? video.tags.join(' | ') : '');
  const out = Object.create(null); // category ids and keywords are data: never look them up on a prototype
  for (const m of matchers) {
    let s = 0, descHits = 0, tagHits = 0;
    const hits = [];
    for (const { k, re, w } of m.list) {
      let mult = 0;
      if (t && re.test(t)) mult = 1;
      else if (ch && re.test(ch)) mult = 0.75;
      else if (tg && tagHits < 4 && re.test(tg)) { mult = 0.6; tagHits++; }
      else if (d && descHits < 3 && re.test(d)) { mult = 0.35; descHits++; }
      if (!mult) continue;
      s += (w / (1 + ((pen && pen[k]) || 0))) * mult;
      hits.push(k);
    }
    out[m.id] = { score: Math.min(KEYWORD_CAP, s), hits, genre: '' };
  }
  const g = norm(video.genre);
  const ev = g && Object.hasOwn(GENRE_EVIDENCE, g) ? GENRE_EVIDENCE[g] : null;
  if (ev) for (const [cid, val] of Object.entries(ev)) if (out[cid]) { out[cid].score += val; out[cid].genre = video.genre; }
  return out;
}

// ---- Naive Bayes over words (+ the channel identity) from videos YOU sorted
function featuresOf(video) {
  const f = new Map();
  const put = (k, w) => { if ((f.get(k) || 0) < w) f.set(k, w); };
  for (const t of tokens(video.title)) put('w:' + t, 1);
  for (const t of tokens(video.channel)) put('w:' + t, 1);
  for (const t of tokens(video.desc).slice(0, 40)) put('w:' + t, 0.4);
  for (const t of tokens(Array.isArray(video.tags) ? video.tags.join(' ') : '').slice(0, 40)) put('w:' + t, 0.6);
  const ck = video.channelKey || (video.channel ? nameKey(video.channel) : '');
  if (ck) put('c:' + ck, 2);
  return f;
}

function adjust(model, cat, feats, w) {
  model.total += w;
  model.catW.set(cat, (model.catW.get(cat) || 0) + w);
  let ct = model.catTok.get(cat) || 0;
  for (const [f, fw] of feats) {
    let m = model.tokW.get(f);
    if (!m) { m = new Map(); model.tokW.set(f, m); }
    m.set(cat, (m.get(cat) || 0) + w * fw);
    ct += w * fw;
    model.vocab.add(f);
  }
  model.catTok.set(cat, ct);
}

/**
 * Class-conditional word evidence with UNIFORM priors (a category you use a lot must not win by default).
 * Returns null if the video shares nothing with what you sorted; otherwise an "informative" score per
 * category in 0..1 (0 = no better than a coin flip among your categories, 1 = certain).
 */
function posterior(model, feats, cats) {
  const V = Math.max(1, model.vocab.size);
  let seen = 0;
  const lps = cats.map(() => 0);
  for (const [f, fw] of feats) {
    const m = model.tokW.get(f);
    if (!m) continue;
    seen++;
    cats.forEach((c, i) => {
      const ct = Math.max(0, model.catTok.get(c) || 0);
      lps[i] += fw * Math.log((Math.max(0, m.get(c) || 0) + 0.3) / (ct + 0.3 * V));
    });
  }
  if (!seen) return null;
  const mx = Math.max(...lps);
  const ex = lps.map((x) => Math.exp(x - mx));
  const sum = ex.reduce((a, b) => a + b, 0);
  const n = cats.length;
  const out = {};
  cats.forEach((c, i) => { out[c] = Math.max(0, (ex[i] / sum - 1 / n) / (1 - 1 / n)); });
  return out;
}

// ---- decision
function decide(rule, nbp, beta, threshold) {
  const ranked = Object.keys(rule)
    .map((id) => ({ id, s: rule[id].score + (nbp ? 5 * beta * (nbp[id] || 0) : 0) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s);
  if (!ranked.length) return { assign: false, best: null };
  // probability among "unknown" and the categories that have any evidence at all
  const denom = Math.exp(NONE_BASE) + ranked.reduce((a, x) => a + Math.exp(x.s), 0);
  for (const x of ranked) x.p = Math.exp(x.s) / denom;
  const best = ranked[0], second = ranked[1];
  const clear = !second || best.s - second.s >= MARGIN;
  return { assign: best.p >= threshold && clear, best, second, nb: nbp ? nbp[best.id] || 0 : 0 };
}

function reasonsFor(rule, d, beta) {
  const r = rule[d.best.id];
  const out = [];
  if (r.hits.length) out.push(`words: ${r.hits.slice(0, 4).join(', ')}`);
  if (r.genre) out.push(`YouTube category: ${r.genre}`);
  if (beta > 0 && d.nb >= 0.6) out.push('similar to videos you sorted');
  return out;
}

const modelCache = new WeakMap();

/**
 * Builds the classifier for the current videos + settings. Cheap (milliseconds); cached per videos Map.
 * classify(videoId, video) -> {id, source:'video'|'channel'|'auto'|'none', confidence, reasons, suggestion}
 */
export function buildClassifier(videos, settings) {
  const cached = modelCache.get(videos);
  if (cached && cached.settings === settings) return cached.clf;

  const matchers = compiled(settings);
  const level = LEVELS[settings.autoLevel] || LEVELS.careful;
  const catIds = settings.categories.map((c) => c.id);

  // training set = only what the user decided
  const items = [];
  const perChannel = new Map();
  for (const [id, v] of videos) {
    const u = userCategory(id, v, settings);
    if (!u || u.id === UNCATEGORIZED) continue;
    const ck = v.channelKey || (v.channel ? nameKey(v.channel) : '');
    if (u.source === 'channel') perChannel.set(ck, (perChannel.get(ck) || 0) + 1);
    items.push({ id, v, cat: u.id, src: u.source, ck });
  }
  const model = { total: 0, catW: new Map(), catTok: new Map(), tokW: new Map(), vocab: new Set() };
  for (const it of items) {
    it.w = it.src === 'video' ? 3 : Math.min(1, 6 / (perChannel.get(it.ck) || 1));
    it.feats = featuresOf(it.v);
    adjust(model, it.cat, it.feats, it.w);
  }
  const nbCats = catIds.filter((c) => (model.catW.get(c) || 0) >= 2.5);
  const nbActive = model.total >= 8 && nbCats.length >= 2;
  const beta = nbActive ? 0.85 * Math.min(1, model.total / 80) : 0;

  // corrections: keywords that led to a category you then changed lose weight
  const wrong = Object.create(null), right = Object.create(null);
  for (const it of items) {
    if (it.src !== 'video') continue;
    const rs = ruleScores(it.v, matchers, null);
    const top = Object.entries(rs).sort((a, b) => b[1].score - a[1].score)[0];
    if (!top || top[1].score < 2.5) continue;
    const bucket = top[0] === it.cat ? right : wrong;
    for (const k of top[1].hits) bucket[k] = (bucket[k] || 0) + 1;
  }
  const pen = Object.create(null);
  for (const k of new Set([...Object.keys(wrong), ...Object.keys(right)])) {
    const p = (wrong[k] || 0) - 0.5 * (right[k] || 0);
    if (p > 0) pen[k] = p;
  }

  const run = (video, nb, bonus) => {
    const rule = ruleScores(video, matchers, pen);
    if (bonus && rule[bonus.id]) rule[bonus.id].score += bonus.score;
    const nbp = nb ? posterior(model, featuresOf(video), nbCats) : null;
    return { rule, d: decide(rule, nbp, beta, level) };
  };

  // ---- channel consensus: what have this channel's OTHER videos turned out to be?
  const keyOf = (v) => (v && (v.channelKey || (v.channel ? nameKey(v.channel) : ''))) || '';
  let groups = null;
  const byChannel = () => {
    if (groups) return groups;
    groups = new Map();
    for (const [id, v] of videos) {
      const ck = keyOf(v);
      if (!ck) continue;
      let g = groups.get(ck);
      if (!g) groups.set(ck, (g = []));
      g.push([id, v]);
    }
    return groups;
  };
  const tallies = new Map();
  const votesFor = (ck) => {
    let t = tallies.get(ck);
    if (t) return t;
    tallies.set(ck, (t = new Map()));
    for (const [id, v] of byChannel().get(ck) || []) {
      let vote = null;
      const u = userCategory(id, v, settings);
      if (u) { if (u.id !== UNCATEGORIZED) vote = { id: u.id, w: 1 }; }
      else {
        const { d } = run(v, nbActive);
        if (d.best && d.best.p >= 0.45 && (!d.second || d.best.s - d.second.s >= MARGIN)) vote = { id: d.best.id, w: d.best.p };
      }
      if (vote) t.set(id, vote);
    }
    return t;
  };
  const consensus = (videoId, video) => {
    const ck = keyOf(video);
    if (!ck) return null;
    const t = votesFor(ck);
    const by = new Map();
    let total = 0, n = 0;
    for (const [id, vote] of t) {
      if (id === videoId) continue; // never let a video vote for itself
      by.set(vote.id, (by.get(vote.id) || 0) + vote.w);
      total += vote.w; n++;
    }
    if (n < 2) return null;
    const [best, w] = [...by].sort((a, b) => b[1] - a[1])[0];
    const share = w / total;
    return share >= 0.7 ? { id: best, score: 3.6 * share, n } : null; // 3 of 4 reaches the Careful level; 2 of 3 does not count
  };

  const clf = {
    level, nbActive, trained: Math.round(model.total * 10) / 10, penalties: pen,
    classify(videoId, video) {
      const u = userCategory(videoId, video, settings);
      if (u) return { id: u.id, source: u.source, confidence: 1, reasons: [], suggestion: null };
      if (!settings.autoSort || !video || !(video.title || video.channel || video.genre)) return { id: UNCATEGORIZED, source: 'none', confidence: 0, reasons: [], suggestion: null };
      let { rule, d } = run(video, nbActive);
      let fromChannel = 0;
      if (!d.assign) {
        const c = consensus(videoId, video);
        if (c) { const again = run(video, nbActive, c); if (again.d.assign) { ({ rule, d } = again); fromChannel = c.n; } }
      }
      if (!d.best) return { id: UNCATEGORIZED, source: 'none', confidence: 0, reasons: [], suggestion: null };
      const reasons = reasonsFor(rule, d, beta);
      if (fromChannel) reasons.push(`${fromChannel} other videos from this channel`);
      if (d.assign) return { id: d.best.id, source: 'auto', confidence: d.best.p, reasons, suggestion: null, runnerUp: d.second ? { id: d.second.id, confidence: d.second.p } : null };
      const suggestion = d.best.p >= 0.25 && d.best.s > 0 ? { id: d.best.id, confidence: d.best.p, reasons } : null;
      return { id: UNCATEGORIZED, source: 'none', confidence: 0, reasons: [], suggestion };
    },
    /** The automatic category of a whole channel, from its videos: {id, n} or null. */
    channel(channelKey) {
      const by = new Map();
      let total = 0, n = 0;
      for (const [id, v] of byChannel().get(channelKey) || []) {
        const r = clf.classify(id, v);
        if (r.id === UNCATEGORIZED) continue;
        by.set(r.id, (by.get(r.id) || 0) + 1);
        total++; n++;
      }
      if (!total) return null;
      const [best, w] = [...by].sort((a, b) => b[1] - a[1])[0];
      return w / total >= 0.6 ? { id: best, n } : null;
    },
    /** Honest self-test: for videos you sorted, what would automatic sorting have done without that label? */
    stats() {
      if (clf._stats) return clf._stats;
      const sample = items.slice(-400);
      let covered = 0, correct = 0;
      for (const it of sample) {
        let result;
        if (nbActive) {
          adjust(model, it.cat, it.feats, -it.w);
          try { result = run(it.v, true); } finally { adjust(model, it.cat, it.feats, it.w); }
        } else result = run(it.v, false);
        if (result.d.assign) { covered++; if (result.d.best.id === it.cat) correct++; }
      }
      clf._stats = { n: sample.length, covered, correct };
      return clf._stats;
    }
  };
  modelCache.set(videos, { settings, clf });
  return clf;
}

/** One-off convenience (rules only, no learning) for a single video. */
export function categorize(videoId, video, settings, clf) {
  return (clf || buildClassifier(new Map(video ? [[videoId, video]] : []), settings)).classify(videoId, video);
}
