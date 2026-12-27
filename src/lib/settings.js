// Settings live in chrome.storage.local under the key "settings".
// Categories: the user creates categories and assigns CHANNELS to them.
//   channelMap:     { "<channelKey>": "<categoryId>" }   (channelKey = "@handle" | "id:UC…" | "n:lowercase name")
//   videoOverrides: { "<videoId>":   "<categoryId>" }   (optional per-video exception)

export const UNCATEGORIZED = 'uncat';
export const UNCAT_COLOR = '#8793a0';

// Starter categories. Keywords are matched (whole words, any language) against a video's title and
// channel name when you have not chosen a category yourself. Everything here is editable.
export const TEMPLATES = [
  { id: 'study', name: 'Study', color: '#2e8b57', keywords: [
    'lecture', 'tutorial', 'course', 'full course', 'crash course', 'chapter', 'revision', 'one shot', 'syllabus', 'exam', 'board exam',
    'jee', 'neet', 'upsc', 'gate', 'cbse', 'icse', 'ncert', 'class 9', 'class 10', 'class 11', 'class 12', 'physics', 'chemistry', 'maths',
    'math', 'mathematics', 'calculus', 'algebra', 'geometry', 'trigonometry', 'biology', 'science', 'lesson', 'problem solving',
    'numericals', 'previous year', 'pyq', 'mock test', 'doubt', 'study with me', 'pomodoro', 'programming', 'python', 'java',
    'javascript', 'data structures', 'algorithm', 'dsa', 'machine learning', 'opencourseware', 'khan academy', 'nptel', 'unacademy',
    'vedantu', 'physics wallah', 'physicswallah', 'byju', '3blue1brown', 'university', 'व्याकरण', 'अध्याय', 'पाठ', 'गणित', 'विज्ञान',
    'भौतिकी', 'रसायन', 'परीक्षा', 'कक्षा', 'संधि', 'समास', 'sample paper', 'important questions', 'organic chemistry',
    'thermodynamics', 'electrostatics', 'derivation', 'theorem', 'integration', 'differentiation', 'rotational motion', 'kinematics',
    'mechanics', 'optics', 'stoichiometry', 'periodic table', 'genetics', 'polity', 'grammar', 'vocabulary', 'reasoning', 'aptitude',
    'statistics', 'probability', 'linear algebra', 'differential equations', 'operating system', 'dbms', 'computer networks', 'sql',
    'c++', 'economics'] },
  { id: 'entertainment', name: 'Entertainment', color: '#d2691e', keywords: [
    'comedy', 'funny', 'prank', 'vlog', 'reaction', 'roast', 'trailer', 'teaser', 'movie', 'full movie', 'web series', 'episode',
    'stand up', 'standup', 'stand-up', 'meme', 'bloopers', 'challenge', 'podcast', 'reels', 'bollywood', 'anime', 'cartoon', 'sitcom'] },
  { id: 'music', name: 'Music', color: '#c2417e', keywords: [
    'song', 'lyrics', 'official video', 'music video', 'audio', 'remix', 'lofi', 'lo-fi', 'jukebox', 'playlist', 'unplugged', 'concert',
    'bhajan', 'ghazal', 'karaoke', 'instrumental', 'cover song', 'dj', 'mashup', 't-series', 'vevo', 'piano cover', 'guitar cover'] },
  { id: 'gaming', name: 'Gaming', color: '#7c5cd6', keywords: [
    'gameplay', 'walkthrough', "let's play", 'lets play', 'minecraft', 'gta', 'pubg', 'bgmi', 'valorant', 'free fire', 'fortnite',
    'speedrun', 'gaming', 'esports', 'roblox', 'clash of clans', 'call of duty'] },
  { id: 'news', name: 'News', color: '#c0392b', keywords: [
    'news', 'breaking', 'headlines', 'debate', 'election', 'parliament', 'budget', 'politics', 'press conference', 'live updates',
    'lok sabha', 'rajya sabha'] },
  { id: 'sports', name: 'Sports', color: '#0f8f8f', keywords: [
    'cricket', 'ipl', 'match highlights', 'football', 'fifa', 'nba', 'wwe', 'kabaddi', 'olympics', 'world cup', 't20', 'test match',
    'premier league', 'tennis', 'formula 1', 'f1', 'badminton', 'hockey', 'ufc', 'csk', 'rcb', 'mumbai indians',
    'chennai super kings', 'dhoni', 'virat kohli', 'rohit sharma', 'messi', 'ronaldo'] },
  { id: 'tech', name: 'Tech', color: '#2f7fd1', keywords: [
    'tech', 'smartphone', 'iphone', 'android', 'laptop', 'gadget', 'gadgets', 'unboxing', 'phone review', 'laptop review', 'ai',
    'chatgpt', 'openai', 'pc build', 'tech news', 'software'] },
  { id: 'health', name: 'Health & Fitness', color: '#4c9a2a', keywords: [
    'workout', 'yoga', 'fitness', 'diet', 'gym', 'meditation', 'exercise', 'weight loss', 'health tips', 'stretching', 'calisthenics',
    'mental health'] },
  { id: 'food', name: 'Food', color: '#e0902a', keywords: [
    'recipe', 'cooking', 'street food', 'food vlog', 'baking', 'chef', 'kitchen', 'biryani', 'paneer'] }
];

const DEFAULT_CATEGORY_IDS = ['study', 'entertainment', 'music', 'gaming', 'news', 'sports'];

export const DEFAULT_SETTINGS = {
  v: 1,
  includeMusic: true,
  badge: true,
  autoSort: true,
  lookup: false,
  apiKey: '',
  autoLevel: 'careful',
  goalMinutes: 0,
  bedStart: 23,
  bedEnd: 5,
  weekStart: 1,
  hour12: false,
  categories: DEFAULT_CATEGORY_IDS.map((id) => {
    const t = TEMPLATES.find((x) => x.id === id);
    return { id: t.id, name: t.name, color: t.color, keywords: t.keywords.slice() };
  }),
  channelMap: {},
  videoOverrides: {}
};

const HEX = /^#[0-9a-fA-F]{6}$/;
const int = (v, lo, hi, d) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= lo && n <= hi ? n : d; };
const str = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '');

function cleanKeywords(list) {
  const out = [];
  const seen = new Set();
  for (const k of Array.isArray(list) ? list : []) {
    const w = str(k, 40).toLowerCase().normalize('NFKC');
    if (!w || seen.has(w)) continue;
    seen.add(w);
    out.push(w);
    if (out.length >= 200) break;
  }
  return out;
}

/** Validates anything read from storage or imported from a file. Never throws. */
export function normalizeSettings(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const d = DEFAULT_SETTINGS;
  const cats = [];
  const seen = new Set();
  const src = Array.isArray(r.categories) ? r.categories : d.categories;
  for (const c of src.slice(0, 40)) {
    if (!c || typeof c !== 'object') continue;
    const id = str(c.id, 40).replace(/[^A-Za-z0-9_-]/g, '');
    const name = str(c.name, 40);
    if (!id || !name || id === UNCATEGORIZED || seen.has(id)) continue;
    seen.add(id);
    // Settings saved by the first version have no keywords at all: give starter categories theirs.
    // (A category whose keywords you cleared on purpose has an empty list and stays empty.)
    const tpl = TEMPLATES.find((t) => t.id === id);
    const keywords = Array.isArray(c.keywords) ? cleanKeywords(c.keywords) : cleanKeywords(tpl ? tpl.keywords : []);
    cats.push({ id, name, color: HEX.test(c.color) ? c.color : '#5b7fa6', keywords });
  }
  const map = {};
  if (r.channelMap && typeof r.channelMap === 'object') {
    for (const [k, v] of Object.entries(r.channelMap).slice(0, 5000)) {
      if (typeof v === 'string' && seen.has(v) && k.length <= 200) map[k] = v;
    }
  }
  const ovr = {};
  if (r.videoOverrides && typeof r.videoOverrides === 'object') {
    for (const [k, v] of Object.entries(r.videoOverrides).slice(0, 20000)) {
      if (typeof v === 'string' && (seen.has(v) || v === UNCATEGORIZED) && /^[A-Za-z0-9_-]{5,32}$/.test(k)) ovr[k] = v;
    }
  }
  return {
    v: 1,
    includeMusic: r.includeMusic !== false,
    badge: r.badge !== false,
    autoSort: r.autoSort !== false,
    lookup: r.lookup === true,
    apiKey: /^[A-Za-z0-9_-]{20,80}$/.test(r.apiKey) ? r.apiKey : '',
    autoLevel: ['careful', 'balanced', 'eager'].includes(r.autoLevel) ? r.autoLevel : 'careful',
    goalMinutes: int(r.goalMinutes, 0, 1440, d.goalMinutes),
    bedStart: int(r.bedStart, 0, 23, d.bedStart),
    bedEnd: int(r.bedEnd, 0, 23, d.bedEnd),
    weekStart: int(r.weekStart, 0, 6, d.weekStart),
    hour12: r.hour12 === true,
    categories: cats,
    channelMap: map,
    videoOverrides: ovr
  };
}

export async function loadSettings() {
  try {
    const { settings } = await chrome.storage.local.get('settings');
    return normalizeSettings(settings || DEFAULT_SETTINGS);
  } catch {
    return normalizeSettings(DEFAULT_SETTINGS);
  }
}

export async function saveSettings(settings) {
  const clean = normalizeSettings(settings);
  await chrome.storage.local.set({ settings: clean });
  return clean;
}

export const nameKey = (name) => 'n:' + String(name || '').trim().toLowerCase();

/** Stable key for a channel given what we know about it. */
export function channelKeyOf(v) {
  if (!v) return '';
  if (v.channelKey) return v.channelKey;
  return v.channel ? nameKey(v.channel) : '';
}

/**
 * What YOU decided, if anything: the video you set, else its channel's category.
 * Returns {id, source:'video'|'channel'} or null. (Automatic sorting lives in classifier.js.)
 */
export function userCategory(videoId, video, settings) {
  const ids = new Set(settings.categories.map((c) => c.id));
  const o = settings.videoOverrides[videoId];
  if (o === UNCATEGORIZED) return { id: UNCATEGORIZED, source: 'video' };
  if (o && ids.has(o)) return { id: o, source: 'video' };
  if (video) {
    const byKey = video.channelKey && settings.channelMap[video.channelKey];
    if (byKey && ids.has(byKey)) return { id: byKey, source: 'channel' };
    const byName = video.channel && settings.channelMap[nameKey(video.channel)];
    if (byName && ids.has(byName)) return { id: byName, source: 'channel' };
  }
  return null;
}

/** Category from your own choices only (used where automatic sorting does not apply). */
export const categoryOf = (videoId, video, settings) => (userCategory(videoId, video, settings) || { id: UNCATEGORIZED }).id;

/** Assign a channel to a category (or clear it with categoryId=null). Sets both key forms. */
export function assignChannel(settings, { channelKey, channel }, categoryId) {
  const keys = [channelKey, channel ? nameKey(channel) : ''].filter(Boolean);
  for (const k of keys) {
    if (categoryId) settings.channelMap[k] = categoryId;
    else delete settings.channelMap[k];
  }
  return settings;
}

export function categoryInfo(settings, id) {
  if (id === UNCATEGORIZED) return { id, name: 'Uncategorized', color: UNCAT_COLOR };
  return settings.categories.find((c) => c.id === id) || { id, name: 'Uncategorized', color: UNCAT_COLOR };
}
