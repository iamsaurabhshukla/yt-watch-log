// Builds CSV exports from already-analysed data. Pure functions (the page does the download).

import { toCSV } from './csv.js';
import { toLocalISO, fmtHMS, localDateKey } from './time.js';
import { BUCKET_LABEL, GROUP_OF } from './aggregate.js';
import { categoryInfo, UNCATEGORIZED } from './settings.js';

export const DATASETS = [
  { id: 'sessions', label: 'Sessions', hint: 'One row per video per day: when it started and stopped, tab, time playing and paused' },
  { id: 'categories', label: 'Categories, channels and videos', hint: 'Time per category, channel and video' },
  { id: 'daily', label: 'Daily summary', hint: 'One row per day, with a column per category' },
  { id: 'category_daily', label: 'Category by day', hint: 'Date, category, playing time' },
  { id: 'segments', label: 'Raw segments', hint: 'Every state change, split at midnight (most detailed)' },
  { id: 'events', label: 'Integrity log', hint: 'Gaps, pauses, restarts: where tracking was not running' }
];

export const urlOf = (id, page) =>
  !id ? '' : page === 'short' ? `https://www.youtube.com/shorts/${id}` : page === 'music' ? `https://music.youtube.com/watch?v=${id}` : `https://www.youtube.com/watch?v=${id}`;

const EVENT_LABEL = {
  gap: 'Tracking gap (computer slept or browser frozen)',
  tracking_off: 'Tracking paused by you',
  browser_closed: 'Browser was closed',
  extension_started: 'Extension started',
  extension_updated: 'Extension updated',
  clock_backward: 'Clock moved backwards',
  unresponsive: 'A YouTube tab stopped responding',
  tab_gap: 'A tab could not be observed for a while'
};
export const eventLabel = (t) => EVENT_LABEL[t] || t;

const sec = (n) => Math.round(n * 10) / 10;
export const SOURCE_LABEL = { video: 'you (this video)', channel: 'you (its channel)', auto: 'automatic', none: 'not sorted' };

export function buildCSV(kind, ctx) {
  const { pieces, analysis, sessions, videos, events, settings, from, to } = ctx;
  const lastDay = localDateKey(Math.max(from, to - 1));
  const range = `${localDateKey(from)}_to_${lastDay}`;
  const catName = (id) => categoryInfo(settings, id).name;
  let columns, rows;

  if (kind === 'sessions') {
    columns = [
      { key: 'date' },
      { key: 'start', label: 'start_local', get: (r) => toLocalISO(r.start) },
      { key: 'end', label: 'end_local', get: (r) => toLocalISO(r.end) },
      { key: 'title' }, { key: 'channel' },
      { key: 'cat', label: 'category', get: (r) => catName(r.cat) },
      { key: 'catSource', label: 'category_chosen_by', get: (r) => SOURCE_LABEL[r.catSource] || '' },
      { key: 'videoId', label: 'video_id' },
      { key: 'url', get: (r) => urlOf(r.videoId, r.page) },
      { key: 'page', label: 'type' },
      { key: 'tabId', label: 'tab_id' }, { key: 'windowId', label: 'window_id' },
      { key: 'play', label: 'playing_s', get: (r) => sec(r.play) },
      { key: 'play_hms', label: 'playing_hms', get: (r) => fmtHMS(r.play) },
      { key: 'media', label: 'lecture_time_s_at_speed', get: (r) => sec(r.media) },
      { key: 'watching', label: 'watching_s', get: (r) => sec(r.watching) },
      { key: 'background', label: 'playing_in_background_s', get: (r) => sec(r.background) },
      { key: 'paused', label: 'paused_open_s', get: (r) => sec(r.paused) },
      { key: 'ad', label: 'ads_s', get: (r) => sec(r.ad) },
      { key: 'buffering', label: 'buffering_s', get: (r) => sec(r.buffering) },
      { key: 'firstPlay', label: 'first_play_local', get: (r) => (r.firstPlay ? toLocalISO(r.firstPlay) : '') },
      { key: 'lastPlay', label: 'last_play_local', get: (r) => (r.lastPlay ? toLocalISO(r.lastPlay) : '') }
    ];
    rows = sessions;
  } else if (kind === 'segments') {
    columns = [
      { key: 'date' },
      { key: 'start', label: 'start_local', get: (r) => toLocalISO(r.start) },
      { key: 'end', label: 'end_local', get: (r) => toLocalISO(r.end) },
      { key: 'dur', label: 'duration_s', get: (r) => sec(r.dur) },
      { key: 'state', get: (r) => r.play },
      { key: 'bucket', get: (r) => BUCKET_LABEL[r.bucket] },
      { key: 'group', get: (r) => GROUP_OF[r.bucket] },
      { key: 'rate', label: 'speed', get: (r) => (r.play === 'playing' ? r.rate : '') },
      { key: 'videoId', label: 'video_id' },
      { key: 'title', get: (r) => videos.get(r.videoId)?.title || '' },
      { key: 'channel', get: (r) => videos.get(r.videoId)?.channel || '' },
      { key: 'type', get: (r) => r.page },
      { key: 'ad', label: 'is_ad' },
      { key: 'active', label: 'tab_in_front' }, { key: 'focused', label: 'window_focused' },
      { key: 'minimized', label: 'window_minimized' }, { key: 'vis', label: 'page_visible' },
      { key: 'pip', label: 'picture_in_picture' }, { key: 'mini', label: 'miniplayer' },
      { key: 'fs', label: 'fullscreen' }, { key: 'muted' }, { key: 'audible' }, { key: 'live', label: 'is_live' },
      { key: 'idle', label: 'system_state' },
      { key: 'tabId', label: 'tab_id' }, { key: 'windowId', label: 'window_id' }, { key: 'sid', label: 'session_id' },
      { key: 'endReason', label: 'ended_because' }, { key: 'recovered', label: 'estimated_end' }
    ];
    rows = pieces.slice().sort((a, b) => a.start - b.start);
  } else if (kind === 'daily') {
    const catIds = [...settings.categories.map((c) => c.id), UNCATEGORIZED];
    columns = [
      { key: 'date' },
      { key: 'play', label: 'playing_s', get: (d) => sec(d.play) },
      { key: 'hms', label: 'playing_hms', get: (d) => fmtHMS(d.play) },
      { key: 'union', label: 'all_tabs_playing_s', get: (d) => sec(d.union) },
      { key: 'media', label: 'lecture_time_s_at_speed', get: (d) => sec(d.media) },
      { key: 'watching', label: 'watching_s', get: (d) => sec(d.watching) },
      { key: 'background', label: 'playing_in_background_s', get: (d) => sec(d.background) },
      { key: 'paused', label: 'paused_open_s', get: (d) => sec(d.paused) },
      { key: 'ad', label: 'ads_s', get: (d) => sec(d.ad) },
      { key: 'away', label: 'playing_while_away_s', get: (d) => sec(d.away) },
      { key: 'late', label: 'late_night_playing_s', get: (d) => sec(d.late) },
      { key: 'videoCount', label: 'videos_played' },
      { key: 'goal', label: 'goal_minutes', get: () => settings.goalMinutes || '' },
      ...catIds.map((id) => ({ key: id, label: `category_${catName(id)}_s`, get: (d) => sec(d.cats[id] || 0) }))
    ];
    rows = analysis.days;
  } else if (kind === 'category_daily') {
    columns = [{ key: 'date' }, { key: 'category', get: (r) => catName(r.cat) }, { key: 'play', label: 'playing_s', get: (r) => sec(r.play) }, { key: 'hms', label: 'playing_hms', get: (r) => fmtHMS(r.play) }];
    rows = [];
    for (const d of analysis.days) for (const [cat, play] of Object.entries(d.cats)) rows.push({ date: d.date, cat, play });
  } else if (kind === 'categories') {
    columns = [
      { key: 'category', get: (r) => catName(r.cat) },
      { key: 'catSource', label: 'category_chosen_by', get: (r) => SOURCE_LABEL[r.catSource] || '' },
      { key: 'catConf', label: 'auto_confidence_pct', get: (r) => (r.catSource === 'auto' ? Math.round(r.catConf * 100) : '') },
      { key: 'catReasons', label: 'auto_reason', get: (r) => (r.catSource === 'auto' ? (r.catReasons || []).join('; ') : '') },
      { key: 'channel' }, { key: 'channelKey', label: 'channel_handle_or_id', get: (r) => String(r.channelKey || '').replace(/^@/, '') },
      { key: 'title' }, { key: 'videoId', label: 'video_id' },
      { key: 'url', get: (r) => urlOf(r.videoId, r.page) },
      { key: 'play', label: 'playing_s', get: (r) => sec(r.play) },
      { key: 'hms', label: 'playing_hms', get: (r) => fmtHMS(r.play) },
      { key: 'media', label: 'lecture_time_s_at_speed', get: (r) => sec(r.media) },
      { key: 'paused', label: 'paused_open_s', get: (r) => sec(r.paused) },
      { key: 'sessions' },
      { key: 'first', label: 'first_seen_local', get: (r) => toLocalISO(r.first) },
      { key: 'last', label: 'last_seen_local', get: (r) => toLocalISO(r.last) }
    ];
    const order = new Map(analysis.cats.map((c, i) => [c.id, i]));
    rows = analysis.videos.filter((v) => v.play > 0)
      .sort((a, b) => (order.get(a.cat) ?? 99) - (order.get(b.cat) ?? 99) || a.channel.localeCompare(b.channel) || b.play - a.play);
  } else if (kind === 'events') {
    columns = [
      { key: 'start', label: 'start_local', get: (r) => toLocalISO(r.start) },
      { key: 'end', label: 'end_local', get: (r) => toLocalISO(r.end) },
      { key: 'minutes', get: (r) => sec((r.end - r.start) / 60000) },
      { key: 'type' }, { key: 'what', get: (r) => eventLabel(r.type) }, { key: 'tabId', label: 'tab_id' }
    ];
    rows = events.slice().sort((a, b) => a.start - b.start);
  } else {
    throw new Error('Unknown dataset ' + kind);
  }
  return { filename: `youtube-${kind}_${range}.csv`, text: toCSV(columns, rows), count: rows.length };
}
