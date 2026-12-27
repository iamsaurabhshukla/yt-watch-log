// Loads everything a page needs for a time range, merging three sources WITHOUT double counting:
//   1. finished segments in IndexedDB,
//   2. finished segments still waiting in the background's outbox,
//   3. the segments that are open right now (end = now).

import * as db from './db.js';

export function ask(msg, timeoutMs = 4000) {
  return Promise.race([
    chrome.runtime.sendMessage(msg),
    new Promise((_, rej) => setTimeout(() => rej(new Error('The tracker did not answer')), timeoutMs))
  ]);
}

export async function loadRange(from, to) {
  let live = null;
  try { live = await ask({ type: 'getOpen' }); } catch { /* background asleep or reloading: show saved data */ }
  const [segs, videos, events] = await Promise.all([db.getSegments(from, to), db.getAllVideos(), db.getEventsInclusive(from, to)]);
  const uids = new Set(segs.map((s) => s.uid));
  const starts = new Set(segs.map((s) => `${s.tabId}:${s.start}`));
  const extra = [];
  for (const s of (live && live.pending) || []) {
    if (uids.has(s.uid)) continue;
    uids.add(s.uid); starts.add(`${s.tabId}:${s.start}`); extra.push(s);
  }
  for (const s of (live && live.open) || []) if (!starts.has(`${s.tabId}:${s.start}`)) extra.push(s);
  return { segs: segs.concat(extra), videos, events, live, now: (live && live.now) || Date.now() };
}
