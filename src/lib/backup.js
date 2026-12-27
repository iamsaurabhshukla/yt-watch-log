// JSON backup / restore. An imported file is untrusted input: every field is validated and
// copied into a fresh object; unknown fields are dropped.

import { normalizeSettings } from './settings.js';

export const FORMAT = 'yt-watch-log';
const PLAY = ['playing', 'paused', 'buffering', 'ended', 'unknown', 'none'];
const PAGES = ['watch', 'short', 'music', 'browse'];
const IDLE = ['active', 'idle', 'locked'];
const ID = /^[A-Za-z0-9_-]{5,32}$/;
const MIN_T = Date.parse('2005-01-01'), MAX_T = Date.parse('2100-01-01');

export function buildBackup(settings, raw) {
  return { format: FORMAT, version: 1, exportedAt: Date.now(), settings: { ...settings, apiKey: '' }, segments: raw.segments, videos: raw.videos, events: raw.events };
}

const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
const bool = (v) => v === true;
const int = (v, d = -1) => (Number.isInteger(v) ? v : d);
const time = (v) => (Number.isFinite(v) && v >= MIN_T && v <= MAX_T ? Math.round(v) : null);

export function cleanSegment(r) {
  if (!r || typeof r !== 'object') return null;
  const start = time(r.start), end = time(r.end);
  if (start === null || end === null || end <= start || end - start > 31 * 86400000) return null;
  if (!PLAY.includes(r.play) || !PAGES.includes(r.page)) return null;
  const uid = str(r.uid, 80);
  if (!uid) return null;
  const rate = Number(r.rate);
  return {
    uid, sid: str(r.sid, 80), tabId: int(r.tabId), windowId: int(r.windowId), start, end,
    videoId: ID.test(r.videoId) ? r.videoId : '', page: r.page, play: r.play, ad: bool(r.ad),
    active: bool(r.active), focused: bool(r.focused), minimized: bool(r.minimized), vis: r.vis !== false,
    idle: IDLE.includes(r.idle) ? r.idle : 'active', pip: bool(r.pip), muted: bool(r.muted), fs: bool(r.fs),
    mini: bool(r.mini), live: bool(r.live), rate: Number.isFinite(rate) ? Math.min(16, Math.max(0.0625, rate)) : 1,
    audible: bool(r.audible), endReason: str(r.endReason, 20), recovered: bool(r.recovered)
  };
}

export function cleanEvent(r) {
  if (!r || typeof r !== 'object') return null;
  const start = time(r.start), end = time(r.end);
  const uid = str(r.uid, 80), type = str(r.type, 40);
  if (start === null || end === null || end < start || !uid || !type) return null;
  const out = { uid, type, start, end };
  if (Number.isInteger(r.tabId)) out.tabId = r.tabId;
  if (typeof r.reason === 'string') out.reason = r.reason.slice(0, 200);
  return out;
}

export function cleanVideo(r) {
  if (!r || typeof r !== 'object' || !ID.test(r.videoId)) return null;
  const seen = time(r.lastSeen) ?? time(r.firstSeen) ?? Date.now();
  return {
    videoId: r.videoId, title: str(r.title, 300), channel: str(r.channel, 200), channelKey: str(r.channelKey, 200),
    genre: str(r.genre, 40), desc: str(r.desc, 500),
    tags: Array.isArray(r.tags) ? r.tags.slice(0, 30).map((t) => str(t, 60)).filter(Boolean) : [],
    page: PAGES.includes(r.page) ? r.page : 'watch', live: bool(r.live),
    dur: Number.isFinite(r.dur) && r.dur >= 0 ? Math.round(r.dur) : 0, seen
  };
}

/** Returns {ok:true, segments, videos, events, settings|null} or {ok:false, error}. */
export function validateBackup(obj) {
  if (!obj || typeof obj !== 'object' || obj.format !== FORMAT) return { ok: false, error: 'This is not a YouTube Watch Log backup file.' };
  if (obj.version !== 1) return { ok: false, error: 'This backup was made by a newer version.' };
  const list = (x) => (Array.isArray(x) ? x : []);
  const segments = list(obj.segments).slice(0, 2_000_000).map(cleanSegment).filter(Boolean);
  const events = list(obj.events).slice(0, 200_000).map(cleanEvent).filter(Boolean);
  const videos = list(obj.videos).slice(0, 500_000).map(cleanVideo).filter(Boolean);
  // a file can never switch on network use or bring a key with it
  const settings = obj.settings ? { ...normalizeSettings(obj.settings), lookup: false, apiKey: '' } : null;
  return { ok: true, segments, videos, events, settings, skipped: list(obj.segments).length - segments.length };
}
