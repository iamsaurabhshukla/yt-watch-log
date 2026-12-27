import { GROUP_COLOR } from './charts.js';

/** One-line description of what YouTube is doing right now, from the currently-open segments. */
export function statusLine(open, trackingOn, videos) {
  if (!trackingOn) return { text: 'Tracking is paused', color: '#dc2626', off: true };
  const rank = (s) => (s.play === 'playing' ? (s.active && s.focused && s.vis !== false ? 0 : 1) : s.play === 'paused' ? 2 : 3);
  const best = open.filter((s) => s.videoId).sort((a, b) => rank(a) - rank(b))[0];
  if (!best) return { text: open.length ? 'YouTube is open, no video' : 'No YouTube tab open', color: GROUP_COLOR.other };
  const title = (videos.get(best.videoId) || {}).title || 'a video';
  if (best.play === 'playing') {
    return best.active && best.focused && best.vis !== false
      ? { text: `Watching: ${title}`, color: GROUP_COLOR.watching }
      : { text: `Playing in background: ${title}`, color: GROUP_COLOR.background };
  }
  if (best.play === 'paused') return { text: `Paused: ${title}`, color: GROUP_COLOR.paused };
  return { text: `${best.play === 'buffering' ? 'Buffering' : 'Open'}: ${title}`, color: GROUP_COLOR.other };
}
