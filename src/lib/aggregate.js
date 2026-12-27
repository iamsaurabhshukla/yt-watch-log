// Turns raw segments into numbers. Pure functions, no browser APIs.
//
// Definitions (kept deliberately few):
//   Playing time  = wall-clock seconds a video was actually playing (ads included, buffering excluded).
//   Media time    = playing time x playback speed (1 h at 2x = 2 h of lecture), ads excluded.
//   All-tabs time = playing time with overlaps removed (two tabs playing together count once).
//   Watching      = playing in the front tab of the focused, visible window.
//   Background    = playing while another tab/window is in front, minimised, covered or in picture-in-picture.
//   Paused open   = a video is loaded but paused.

import { splitByDay, forEachHourSlice, startOfLocalDay, addLocalDays, localDateKey } from './time.js';
import { UNCATEGORIZED, nameKey } from './settings.js';
import { buildClassifier } from './classifier.js';

export const BUCKETS = [
  'play_fg', 'play_unfocused', 'play_bgtab', 'play_pip',
  'paused_front', 'paused_other', 'buffering', 'ended', 'unknown', 'browse', 'open_other'
];

export const BUCKET_LABEL = {
  play_fg: 'Playing, watching',
  play_unfocused: 'Playing, window not in focus',
  play_bgtab: 'Playing, another tab in front',
  play_pip: 'Playing, picture-in-picture',
  paused_front: 'Paused, tab in front',
  paused_other: 'Paused, another tab in front',
  buffering: 'Buffering',
  ended: 'Ended',
  unknown: 'Player not detected',
  browse: 'Browsing YouTube (no video)',
  open_other: 'YouTube open in background (no video)'
};

export const GROUPS = ['watching', 'background', 'paused', 'other'];
export const GROUP_LABEL = { watching: 'Watching', background: 'Playing in background', paused: 'Paused (still open)', other: 'Other' };
export const GROUP_OF = {
  play_fg: 'watching',
  play_unfocused: 'background', play_bgtab: 'background', play_pip: 'background',
  paused_front: 'paused', paused_other: 'paused',
  buffering: 'other', ended: 'other', unknown: 'other', browse: 'other', open_other: 'other'
};

export function bucketOf(s) {
  const front = s.active && !s.minimized;
  switch (s.play) {
    case 'playing':
      if (s.pip) return 'play_pip';
      if (!s.active) return 'play_bgtab';
      if (s.focused && s.vis !== false && !s.minimized) return 'play_fg';
      return 'play_unfocused';
    case 'paused': return front ? 'paused_front' : 'paused_other';
    case 'buffering': return 'buffering';
    case 'ended': return 'ended';
    case 'unknown': return 'unknown';
    default: return s.active && s.focused && !s.minimized && s.vis !== false ? 'browse' : 'open_other';
  }
}

/** Clip to [from,to) and split at local midnight. Each piece gets {date,dur(sec),bucket}. */
export function toPieces(segs, from, to) {
  const out = [];
  for (const s of segs) {
    const a = Math.max(s.start, from);
    const b = Math.min(s.end, to);
    if (!(b > a)) continue;
    for (const p of splitByDay(a, b)) {
      out.push({ ...s, start: p.start, end: p.end, date: p.date, dur: (p.end - p.start) / 1000, bucket: bucketOf(s) });
    }
  }
  return out;
}

export function unionSeconds(intervals) {
  if (!intervals.length) return 0;
  const a = intervals.slice().sort((x, y) => x[0] - y[0]);
  let total = 0;
  let [cs, ce] = a[0];
  for (let i = 1; i < a.length; i++) {
    const [s, e] = a[i];
    if (s <= ce) ce = Math.max(ce, e);
    else { total += ce - cs; cs = s; ce = e; }
  }
  return (total + (ce - cs)) / 1000;
}

const isLate = (h, s, e) => (s === e ? false : s > e ? h >= s || h < e : h >= s && h < e);

function blank() {
  return {
    play: 0, media: 0, ad: 0, away: 0, late: 0, open: 0, union: 0,
    watching: 0, background: 0, paused: 0, other: 0,
    buckets: Object.fromEntries(BUCKETS.map((b) => [b, 0]))
  };
}

/** Local dates (YYYY-MM-DD) from `from` up to but excluding `to`. */
export function daysBetween(from, to) {
  const out = [];
  let d = startOfLocalDay(from);
  let g = 0;
  while (d < to && g++ < 4000) { out.push(localDateKey(d)); d = addLocalDays(d, 1); }
  return out;
}

export function analyze(pieces, videos, settings, range) {
  const clf = buildClassifier(videos, settings);
  const T = blank();
  const days = new Map();
  for (const key of daysBetween(range.from, range.to)) days.set(key, { date: key, ...blank(), cats: {}, videoCount: 0 });
  const dayVideos = new Map();
  const unionByDay = new Map();
  const heat = Array.from({ length: 7 }, () => Array(24).fill(0));
  const hours = Array.from({ length: 24 }, () => ({}));
  const cats = new Map();
  const vAgg = new Map();
  const playedIds = new Set();
  const shortIds = new Set();
  const getDay = (k) => { let d = days.get(k); if (!d) { d = { date: k, ...blank(), cats: {}, videoCount: 0 }; days.set(k, d); } return d; };

  for (const p of pieces) {
    const d = p.dur;
    const day = getDay(p.date);
    const g = GROUP_OF[p.bucket];
    T.buckets[p.bucket] += d; day.buckets[p.bucket] += d;
    T.open += d; day.open += d;
    T[g] += d; day[g] += d;

    if (p.videoId && (p.play === 'playing' || p.play === 'paused')) {
      let v = vAgg.get(p.videoId);
      if (!v) {
        const meta = videos.get(p.videoId);
        const c = clf.classify(p.videoId, meta);
        v = {
          videoId: p.videoId, title: meta?.title || '', channel: meta?.channel || '',
          channelKey: meta?.channelKey || (meta?.channel ? nameKey(meta.channel) : ''),
          page: p.page, cat: c.id, catSource: c.source, catConf: c.confidence, catReasons: c.reasons, suggestion: c.suggestion,
          play: 0, media: 0, paused: 0, ad: 0, sessions: new Set(), first: p.start, last: p.end
        };
        vAgg.set(p.videoId, v);
      }
      v.first = Math.min(v.first, p.start); v.last = Math.max(v.last, p.end);
      if (p.sid) v.sessions.add(p.sid);
      if (p.play === 'paused') v.paused += d;
    }

    if (p.play !== 'playing') continue;

    T.play += d; day.play += d;
    if (p.ad) { T.ad += d; day.ad += d; } else { const m = d * p.rate; T.media += m; day.media += m; }
    if (p.idle !== 'active') { T.away += d; day.away += d; }
    if (!unionByDay.has(p.date)) unionByDay.set(p.date, []);
    unionByDay.get(p.date).push([p.start, p.end]);

    const hourCat = p.videoId && vAgg.get(p.videoId) ? vAgg.get(p.videoId).cat : UNCATEGORIZED;
    forEachHourSlice(p.start, p.end, (a, b, hour, wd) => {
      const sec = (b - a) / 1000;
      heat[wd][hour] += sec;
      hours[hour][hourCat] = (hours[hour][hourCat] || 0) + sec;
      if (isLate(hour, settings.bedStart, settings.bedEnd)) { T.late += sec; day.late += sec; }
    });

    if (p.videoId) {
      playedIds.add(p.videoId);
      if (p.page === 'short') shortIds.add(p.videoId);
      if (!dayVideos.has(p.date)) dayVideos.set(p.date, new Set());
      dayVideos.get(p.date).add(p.videoId);
      const v = vAgg.get(p.videoId);
      v.play += d;
      if (p.ad) v.ad += d; else v.media += d * p.rate;
      day.cats[v.cat] = (day.cats[v.cat] || 0) + d;
      let c = cats.get(v.cat);
      if (!c) { c = { id: v.cat, play: 0, media: 0, videos: new Set(), channels: new Map() }; cats.set(v.cat, c); }
      c.play += d; c.media += p.ad ? 0 : d * p.rate; c.videos.add(p.videoId);
      const chKey = v.channelKey || 'unknown';
      let ch = c.channels.get(chKey);
      if (!ch) { ch = { key: chKey, name: v.channel || 'Unknown channel', play: 0, videos: new Map() }; c.channels.set(chKey, ch); }
      ch.play += d;
      ch.videos.set(p.videoId, v);
    } else {
      // Playing but the video could not be identified (should be rare)
      day.cats[UNCATEGORIZED] = (day.cats[UNCATEGORIZED] || 0) + d;
      let c = cats.get(UNCATEGORIZED);
      if (!c) { c = { id: UNCATEGORIZED, play: 0, media: 0, videos: new Set(), channels: new Map() }; cats.set(UNCATEGORIZED, c); }
      c.play += d;
    }
  }

  for (const [k, iv] of unionByDay) { const u = unionSeconds(iv); getDay(k).union = u; T.union += u; }
  for (const [k, set] of dayVideos) getDay(k).videoCount = set.size;
  const dayList = [...days.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
  const videoList = [...vAgg.values()].map((v) => ({ ...v, sessions: v.sessions.size })).sort((a, b) => b.play - a.play);
  const catList = [...cats.values()].sort((a, b) => b.play - a.play);
  return { totals: T, days: dayList, cats: catList, videos: videoList, heat, hours, classifier: clf, videoCount: playedIds.size, shortCount: shortIds.size };
}

/** One row per (session, day): which video, in which tab, how long it played / sat paused. */
export function buildSessions(pieces, videos, settings) {
  const clf = buildClassifier(videos, settings);
  const map = new Map();
  for (const p of pieces) {
    if (!p.sid || !p.videoId) continue;
    const key = `${p.sid}|${p.date}`;
    let r = map.get(key);
    if (!r) {
      const meta = videos.get(p.videoId);
      const c = clf.classify(p.videoId, meta);
      r = {
        key, sid: p.sid, date: p.date, videoId: p.videoId, tabId: p.tabId, windowId: p.windowId, page: p.page,
        title: meta?.title || '', channel: meta?.channel || '', channelKey: meta?.channelKey || '',
        cat: c.id, catSource: c.source, catConf: c.confidence, catReasons: c.reasons,
        start: p.start, end: p.end, firstPlay: null, lastPlay: null,
        play: 0, media: 0, ad: 0, paused: 0, watching: 0, background: 0, buffering: 0, segments: 0, open: false
      };
      map.set(key, r);
    }
    r.start = Math.min(r.start, p.start); r.end = Math.max(r.end, p.end);
    r.segments++; r.windowId = p.windowId; r.open = r.open || !!p.open;
    if (p.play === 'playing') {
      r.play += p.dur;
      if (p.ad) r.ad += p.dur; else r.media += p.dur * p.rate;
      if (GROUP_OF[p.bucket] === 'watching') r.watching += p.dur; else r.background += p.dur;
      if (r.firstPlay == null || p.start < r.firstPlay) r.firstPlay = p.start;
      if (r.lastPlay == null || p.end > r.lastPlay) r.lastPlay = p.end;
    } else if (p.play === 'paused') r.paused += p.dur;
    else if (p.play === 'buffering') r.buffering += p.dur;
  }
  return [...map.values()].sort((a, b) => a.start - b.start);
}

/** Per-tab lanes for the timeline of one local day. */
export function lanesForDay(pieces, dateKey) {
  const lanes = new Map();
  for (const p of pieces) {
    if (p.date !== dateKey) continue;
    if (p.play === 'none' && p.bucket === 'open_other') continue; // idle background tabs add only noise
    let l = lanes.get(p.tabId);
    if (!l) { l = { tabId: p.tabId, windowId: p.windowId, first: p.start, items: [] }; lanes.set(p.tabId, l); }
    l.first = Math.min(l.first, p.start);
    l.items.push(p);
  }
  return [...lanes.values()].sort((a, b) => a.first - b.first);
}

/** Playing seconds inside [from,to) - used by the toolbar badge and the popup. */
export function playSecondsInRange(segs, from, to) {
  let t = 0;
  for (const s of segs) {
    if (s.play !== 'playing') continue;
    const a = Math.max(s.start, from);
    const b = Math.min(s.end, to);
    if (b > a) t += (b - a) / 1000;
  }
  return t;
}

/** Days from the first day that has any tracked time up to today. Days before the extension existed are not "zero days". */
export function activeDays(analysis, todayKey) {
  const days = analysis.days.filter((d) => d.date <= todayKey);
  const first = days.findIndex((d) => d.open > 0);
  return first < 0 ? [] : days.slice(first);
}
