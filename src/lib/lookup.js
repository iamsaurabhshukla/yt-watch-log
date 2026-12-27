// Optional, OFF by default: ask YouTube itself for a video's official category and the uploader's tags.
// Two routes: (1) read the public watch page, no key, no cookies; (2) the official Data API with your own key.
// Only video ids are sent, only to youtube.com / googleapis.com.

export const API_CATEGORY = {
  1: 'Film & Animation', 2: 'Autos & Vehicles', 10: 'Music', 15: 'Pets & Animals', 17: 'Sports', 19: 'Travel & Events', 20: 'Gaming',
  22: 'People & Blogs', 23: 'Comedy', 24: 'Entertainment', 25: 'News & Politics', 26: 'Howto & Style', 27: 'Education',
  28: 'Science & Technology', 29: 'Nonprofits & Activism'
};
const ID = /^[A-Za-z0-9_-]{11}$/;
const clip = (v, n) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');
const cleanTags = (t) => (Array.isArray(t) ? t.map((x) => clip(x, 60)).filter(Boolean).slice(0, 30) : []);

/** The JSON object that starts at the first "{" after `marker`, found by matching braces (string-aware). */
export function extractJson(html, marker) {
  let from = 0;
  for (let tries = 0; tries < 5; tries++) {
    const at = html.indexOf(marker, from);
    if (at < 0) return null;
    from = at + marker.length;
    const m = /^["'\]]*\s*=\s*\{/.exec(html.slice(from, from + 20));
    if (!m) continue;
    const start = from + m[0].length - 1;
    let depth = 0, inStr = false;
    for (let i = start; i < html.length; i++) {
      const c = html[i];
      if (inStr) { if (c === '\\') i++; else if (c === '"') inStr = false; }
      else if (c === '"') inStr = true;
      else if (c === '{') depth++;
      else if (c === '}' && --depth === 0) {
        try { return JSON.parse(html.slice(start, i + 1)); } catch { return null; }
      }
    }
  }
  return null;
}

/** Details from a watch page, or null. Data about any OTHER video is rejected. */
export function parseWatchPage(html, videoId) {
  const pr = extractJson(String(html), 'ytInitialPlayerResponse');
  const d = pr && pr.videoDetails;
  if (!d || d.videoId !== videoId) return null;
  const mf = (pr.microformat && pr.microformat.playerMicroformatRenderer) || {};
  const handle = /\/(@[^/?#]+)/.exec(String(mf.ownerProfileUrl || ''));
  return { channelKeys: [handle ? handle[1].toLowerCase() : '', d.channelId ? 'id:' + d.channelId : ''].filter(Boolean), genre: clip(mf.category, 40), tags: cleanTags(d.keywords), desc: clip(d.shortDescription, 500), title: clip(d.title, 300), channel: clip(d.author, 200) };
}

export function parseApi(json) {
  const out = new Map();
  for (const item of (json && json.items) || []) {
    const sn = item && item.snippet;
    if (!sn || !ID.test(item.id)) continue;
    out.set(item.id, { genre: API_CATEGORY[sn.categoryId] || '', tags: cleanTags(sn.tags), desc: clip(sn.description, 500), title: clip(sn.title, 300), channel: clip(sn.channelTitle, 200) });
  }
  return out;
}

async function get(url, fetchFn) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 15000);
  try {
    const r = await fetchFn(url, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: ctl.signal });
    if (!r.ok) throw new Error(r.status === 429 ? 'YouTube asked to slow down' : r.status === 400 || r.status === 403 ? `Request refused (${r.status}): check the API key` : `HTTP ${r.status}`);
    return r;
  } finally { clearTimeout(timer); }
}

export const needsLookup = (v) => ID.test(v.videoId) && !v.lookedAt && (v.lookTries || 0) < 3;

/**
 * Looks up some videos. Returns Map videoId -> patch to store. With a key: up to 50 in one call.
 * Without: a few watch pages, one at a time with a pause between them.
 */
export async function lookupVideos(videos, { apiKey = '', limit = 3, fetchFn = fetch, pause = 1500, now = Date.now() } = {}) {
  const todo = videos.filter(needsLookup).sort((a, b) => (b.lastSeen || 0) - (a.lastSeen || 0)).slice(0, apiKey ? 50 : limit);
  const patches = new Map();
  if (!todo.length) return patches;
  const done = (v, info) => {
    if (!info) { patches.set(v.videoId, { lookTries: (v.lookTries || 0) + 1 }); return; }
    const p = { lookedAt: now };
    if (info.genre) p.genre = info.genre;
    if (info.tags.length) p.tags = info.tags;
    if (info.desc) p.desc = info.desc;
    if (!v.title && info.title) p.title = info.title;
    if (!v.channel && info.channel) p.channel = info.channel;
    patches.set(v.videoId, p);
  };
  if (apiKey) {
    const url = `https://www.googleapis.com/youtube/v3/videos?part=snippet&maxResults=50&id=${todo.map((v) => v.videoId).join(',')}&key=${encodeURIComponent(apiKey)}`;
    const found = parseApi(await (await get(url, fetchFn)).json());
    for (const v of todo) done(v, found.get(v.videoId) || null);
  } else {
    for (let i = 0; i < todo.length; i++) {
      if (i && pause) await new Promise((r) => setTimeout(r, pause));
      const r = await get(`https://www.youtube.com/watch?v=${todo[i].videoId}&hl=en`, fetchFn);
      done(todo[i], parseWatchPage(await r.text(), todo[i].videoId));
    }
  }
  return patches;
}
