// Service worker: connects the browser's events to the Tracker and saves everything locally.
//
// Rules this file follows (Manifest V3 service workers can be stopped at any moment):
//  * all listeners are registered synchronously at load;
//  * no state lives only in memory: the tracker state is saved to chrome.storage.local on every
//    structural change (and every ~10 s otherwise), finished segments sit in an "outbox" that is
//    saved FIRST and only removed after IndexedDB confirms the write;
//  * every handler runs through ONE ordered queue, so events can never race each other;
//  * a 30-second alarm keeps liveness, polls quiet tabs, and detects sleep/suspend gaps.

import { Tracker } from './core/tracker.js';
import * as db from './lib/db.js';
import { loadSettings } from './lib/settings.js';
import { startOfLocalDay, pad } from './lib/time.js';
import { playSecondsInRange } from './lib/aggregate.js';
import { lookupVideos, needsLookup, parseWatchPage } from './lib/lookup.js';
import { isLocked, makeLock, verdict, hashCode, checkCode, channelKeyFrom } from './lib/lock.js';

const YT_PATTERNS = ['https://www.youtube.com/*', 'https://m.youtube.com/*', 'https://music.youtube.com/*'];
const YT_HOSTS = new Set(['www.youtube.com', 'm.youtube.com', 'music.youtube.com']);
const PERSIST_EVERY_MS = 10_000;

let tracker = null;
let settings = null;
let lastPersist = 0;
let chain = Promise.resolve();
const injectTried = new Set();

const isYT = (url) => {
  try { const u = new URL(url); return u.protocol === 'https:' && YT_HOSTS.has(u.hostname); } catch { return false; }
};
const infoOf = (tab) => ({
  tabId: tab.id, windowId: tab.windowId, active: !!tab.active, audible: !!tab.audible,
  incognito: !!tab.incognito, discarded: !!tab.discarded, url: tab.url || ''
});

async function logError(e, where) {
  try {
    console.error('[YouTube Watch Log]', where || '', e);
    const { errors = [] } = await chrome.storage.local.get('errors');
    errors.push({ t: Date.now(), where: where || '', msg: String((e && e.message) || e).slice(0, 300) });
    await chrome.storage.local.set({ errors: errors.slice(-30) });
  } catch { /* nothing more we can do */ }
}

// ------------------------------------------------------------------ persistence
async function save() {
  lastPersist = Date.now();
  tracker.struct = false;
  tracker.dirty = false;
  try { await chrome.storage.local.set({ live: tracker.serialize() }); } catch (e) { tracker.struct = true; await logError(e, 'save'); }
}

async function flushOutbox() {
  const batch = tracker.peekOutbox();
  if (!batch.length) return;
  try {
    await db.writeBatch(batch);
    tracker.ackOutbox(batch.length);
    await save();
  } catch (e) { await logError(e, 'database'); }
}

async function after() {
  if (tracker.struct) await save();
  else if (tracker.dirty && Date.now() - lastPersist > PERSIST_EVERY_MS) await save();
  await flushOutbox();
}

// ------------------------------------------------------------------ queue
const ready = (async () => {
  try { settings = await loadSettings(); } catch { settings = await loadSettings(); }
  let live;
  try { ({ live } = await chrome.storage.local.get('live')); } catch { /* start fresh */ }
  tracker = new Tracker(live);
  tracker.setOptions({ includeMusic: settings.includeMusic });
  // NOTE: nothing here may advance the tracker's clock. After a browser restart this code runs before
  // the startup handler, and a "touch" would log a false "computer slept" gap. Window focus and idle
  // state are refreshed by their own events and by the first sync.
  try { chrome.idle.setDetectionInterval(60); } catch { /* idle API unavailable */ }
  await flushOutbox();
})();

function enqueue(fn, label) {
  chain = chain.then(async () => { await ready; await fn(); await after(); }).catch((e) => logError(e, label));
  return chain;
}

function run(fn) {
  const p = chain.then(async () => { await ready; const r = await fn(); await after(); return r; });
  chain = p.catch((e) => logError(e, 'request'));
  return p;
}

/** Event time, never earlier than the last thing the tracker already processed. */
const at = (t0) => Math.max(t0, tracker.s.lastAlive);

// ------------------------------------------------------------------ browser <-> tracker
async function syncWindows() {
  const wins = await chrome.windows.getAll();
  tracker.onWindows(wins.map((w) => ({ id: w.id, focused: !!w.focused, state: w.state })), Date.now());
}

async function syncTabs() {
  const tabs = await chrome.tabs.query({ url: YT_PATTERNS });
  tracker.onTabs(tabs.map(infoOf), Date.now());
  return tabs;
}

async function pollOne(id) {
  let tab;
  try { tab = await chrome.tabs.get(id); } catch { tracker.onTabRemoved(id, Date.now()); return; }
  if (!isYT(tab.url) || tab.discarded) return;
  try {
    const r = await chrome.tabs.sendMessage(id, { type: 'poll' }, { frameId: 0 });
    if (!r || !r.snap) throw new Error('no snapshot');
    injectTried.delete(id);
    tracker.onSnapshot(infoOf(tab), r.snap, Date.now());
  } catch {
    if (tab.status !== 'complete') return; // still loading: the page will report by itself
    if (!injectTried.has(id)) {
      injectTried.add(id);
      try { await chrome.scripting.executeScript({ target: { tabId: id }, files: ['src/content.js'] }); return; } catch { /* fall through */ }
    }
    tracker.onPollFail(id, Date.now());
  }
}

async function pollNeeded() {
  for (const id of tracker.needsPoll(Date.now())) await pollOne(id);
}

async function injectAll() {
  const tabs = await chrome.tabs.query({ url: YT_PATTERNS });
  for (const tab of tabs) {
    if (tab.discarded) continue;
    injectTried.add(tab.id);
    try { await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['src/content.js'] }); } catch { /* restricted page */ }
  }
}

async function fullResync() {
  await syncWindows();
  await syncTabs();
  await pollNeeded();
}

let syncQueued = false;
function scheduleSync(label) {
  if (syncQueued) return;
  syncQueued = true;
  enqueue(async () => { syncQueued = false; await syncWindows(); await syncTabs(); }, label);
}

// ------------------------------------------------------------------ badge
async function todaySeconds() {
  const now = Date.now();
  const byUid = new Map();
  for (const s of await db.getSegments(startOfLocalDay(now), now + 1)) byUid.set(s.uid, s);
  for (const o of tracker.peekOutbox()) if (o.store === 'segments') byUid.set(o.rec.uid, o.rec);
  for (const s of tracker.openView(now)) byUid.set(s.uid, s);
  return playSecondsInRange([...byUid.values()], startOfLocalDay(now), now);
}

function badgeText(sec) {
  const m = Math.floor(sec / 60);
  if (m < 1) return '';
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h >= 10 ? `${h}h` : `${h}h${pad(m % 60)}`;
}

async function updateBadge() {
  try {
    if (!tracker.s.trackingOn) {
      await chrome.action.setBadgeBackgroundColor({ color: '#7b8794' });
      await chrome.action.setBadgeText({ text: 'OFF' });
      return;
    }
    if (!settings.badge) { await chrome.action.setBadgeText({ text: '' }); return; }
    await chrome.action.setBadgeBackgroundColor({ color: '#2457a6' });
    await chrome.action.setBadgeText({ text: badgeText(await todaySeconds()) });
  } catch (e) { await logError(e, 'badge'); }
}

// ------------------------------------------------------------------ optional lookup (off by default)
let looking = null;
let lookPausedUntil = 0;
function enrich(limit, manual = false) {
  if (looking) return looking;
  looking = (async () => {
    await ready;
    if (!settings.lookup || (!manual && Date.now() < lookPausedUntil)) return { done: 0, remaining: 0 };
    const all = [...(await db.getAllVideos()).values()];
    try {
      const patches = await lookupVideos(all, { apiKey: settings.apiKey, limit });
      await db.patchVideos(patches);
      const left = all.filter(needsLookup).length - [...patches.values()].filter((p) => p.lookedAt || p.lookTries >= 3).length;
      return { done: [...patches.values()].filter((p) => p.lookedAt).length, tried: patches.size, remaining: Math.max(0, left) };
    } catch (e) {
      lookPausedUntil = Date.now() + 30 * 60 * 1000;
      await logError(e, 'lookup');
      return { done: 0, remaining: all.filter(needsLookup).length, error: String((e && e.message) || e) };
    }
  })().finally(() => { looking = null; });
  return looking;
}

// ------------------------------------------------------------------ study lock
const getLock = async () => (await chrome.storage.local.get('lock')).lock || null;
const pageCache = new Map(); // videoId -> details from YouTube itself

async function officialInfo(id) {
  if (pageCache.has(id)) return pageCache.get(id);
  try {
    const r = await fetch(`https://www.youtube.com/watch?v=${id}&hl=en`, { credentials: 'omit', referrerPolicy: 'no-referrer' });
    const info = r.ok ? parseWatchPage(await r.text(), id) : null;
    if (info) { if (pageCache.size > 300) pageCache.clear(); pageCache.set(id, info); }
    return info;
  } catch { return null; }
}

async function judge(msg) {
  const lock = await getLock();
  if (!isLocked(lock)) return { allow: true, final: false, why: '' };
  const id = typeof msg.videoId === 'string' && /^[A-Za-z0-9_-]{11}$/.test(msg.videoId) ? msg.videoId : '';
  if (!id) return { allow: false, final: false, why: 'Unknown video.' };
  const official = await officialInfo(id);
  const dom = msg.dom || {};
  const handle = /\/(@[^/?#]+)/.exec(String(dom.href || ''));
  const info = official
    ? { ...official, videoId: id, page: msg.page, channelKeys: [...official.channelKeys, official.channel ? channelKeyFrom('n:' + official.channel) : ''] }
    : { videoId: id, page: msg.page, title: String(dom.title || ''), channel: String(dom.channel || ''), genre: '', tags: [],
      channelKeys: [handle ? handle[1].toLowerCase() : '', dom.channel ? channelKeyFrom('n:' + dom.channel) : ''] };
  const v = verdict(lock, info);
  // without YouTube's own data and without page text yet, the answer may still change
  return { ...v, final: !!official };
}

/** Lock changes: it can start, get longer, and (only with the partner code) be changed or ended. */
async function lockCommand(msg) {
  const lock = await getLock();
  const locked = isLocked(lock);
  if (msg.type === 'startLock') {
    if (locked) throw new Error('A lock is already running');
    const code = String(msg.code || '');
    if (code && code.length < 6) throw new Error('The partner code needs at least 6 characters');
    const next = makeLock({ days: msg.days, smart: msg.smart, channels: msg.channels, codeHash: code ? await hashCode(code) : null });
    if (!next.channels.length && !next.smart) throw new Error('Choose at least one study channel');
    await chrome.storage.local.set({ lock: next });
    tracker.setTracking(true, Date.now());
  } else {
    if (!locked) throw new Error('There is no lock running');
    if (!(await checkCode(lock, msg.code))) { await new Promise((r) => setTimeout(r, 2000)); throw new Error('That code is not right'); }
    if (msg.type === 'lockAddChannel') {
      const key = channelKeyFrom(msg.channel);
      if (!key || key.startsWith('n:')) throw new Error('Type the channel @handle');
      await chrome.storage.local.set({ lock: { ...lock, channels: [...new Set([...lock.channels, key])] } });
    } else await chrome.storage.local.remove('lock');
  }
  pageCache.clear();
  return { ok: true };
}

// ------------------------------------------------------------------ listeners (registered synchronously)
chrome.alarms.get('tick', (a) => { if (!a) chrome.alarms.create('tick', { periodInMinutes: 0.5 }); });
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name !== 'tick') return;
  const t0 = Date.now();
  enqueue(async () => {
    tracker.tick(Math.max(t0, tracker.s.lastAlive));
    await fullResync();
    await updateBadge();
  }, 'tick');
  enrich(2).catch((e) => logError(e, 'lookup'));
});

chrome.runtime.onStartup.addListener(() => {
  const t0 = Date.now();
  enqueue(async () => { tracker.recover(at(t0), 'startup'); await fullResync(); await updateBadge(); }, 'startup');
});

chrome.runtime.onInstalled.addListener((details) => {
  const t0 = Date.now();
  chrome.alarms.create('tick', { periodInMinutes: 0.5 });
  if (details.reason !== 'install' && details.reason !== 'update') return;
  enqueue(async () => {
    tracker.recover(at(t0), details.reason === 'update' ? 'update' : 'install');
    await injectAll();
    await fullResync();
    await updateBadge();
  }, 'installed');
});

chrome.tabs.onActivated.addListener(() => scheduleSync('activated'));
chrome.tabs.onAttached.addListener(() => scheduleSync('attached'));
chrome.tabs.onDetached.addListener(() => scheduleSync('detached'));
chrome.windows.onFocusChanged.addListener(() => scheduleSync('focus'));
chrome.windows.onRemoved.addListener(() => scheduleSync('window removed'));
if (chrome.windows.onBoundsChanged) chrome.windows.onBoundsChanged.addListener(() => scheduleSync('bounds'));

chrome.tabs.onRemoved.addListener((tabId) => {
  const t0 = Date.now();
  injectTried.delete(tabId);
  enqueue(() => tracker.onTabRemoved(tabId, at(t0)), 'tab removed');
});

chrome.tabs.onReplaced.addListener((addedId, removedId) => {
  const t0 = Date.now();
  enqueue(() => tracker.onTabReplaced(addedId, removedId, at(t0)), 'tab replaced');
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (!('url' in changeInfo || 'audible' in changeInfo || 'discarded' in changeInfo || changeInfo.status)) return;
  enqueue(async () => {
    if (!tracker.has(tabId) && !isYT(tab && tab.url)) return;
    await syncTabs();
    if ((changeInfo.url || changeInfo.status === 'complete') && tracker.has(tabId)) await pollOne(tabId);
  }, 'tab updated');
});

chrome.idle.onStateChanged.addListener((state) => {
  const t0 = Date.now();
  enqueue(() => tracker.onIdle(state, at(t0)), 'idle');
});

chrome.runtime.onSuspend.addListener(() => {
  if (tracker) chrome.storage.local.set({ live: tracker.serialize() });
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id || !msg || typeof msg.type !== 'string') return;
  const t0 = Date.now();

  // Our own pages (popup, dashboard) first: the dashboard opens in a TAB, so it has sender.tab too.
  const ownPage = !!sender.url && sender.url.startsWith(chrome.runtime.getURL(''));

  // --- from the YouTube page (content script) ---
  if (!ownPage && sender.tab) {
    if (msg.type === 'verdict') {
      judge(msg).then(sendResponse, () => sendResponse({ allow: false, why: 'Could not check this video.' }));
      return true;
    }
    if (sender.frameId !== 0 || !isYT(sender.url)) return;
    if (msg.type === 'snap') enqueue(() => tracker.onSnapshot(infoOf(sender.tab), msg.snap, at(t0)), 'snapshot');
    else if (msg.type === 'bye') enqueue(() => tracker.onBye(sender.tab.id, at(t0)), 'bye');
    return;
  }

  // --- from this extension's own pages (popup, dashboard) ---
  if (!ownPage) return;
  const reply = (fn) => { run(fn).then(sendResponse, (e) => sendResponse({ error: String((e && e.message) || e) })); return true; };

  if (['startLock', 'lockAddChannel', 'endLock'].includes(msg.type)) return reply(() => lockCommand(msg));

  if (msg.type === 'lookupNow') { enrich(8, true).then(sendResponse, (e) => sendResponse({ error: String((e && e.message) || e) })); return true; }

  switch (msg.type) {
    case 'getStatus':
      return reply(async () => ({
        trackingOn: tracker.s.trackingOn, idle: tracker.s.idle, now: Date.now(),
        tabs: tracker.statusTabs(Date.now()), open: tracker.openView(Date.now()),
        pending: tracker.peekOutbox().filter((o) => o.store === 'segments').map((o) => o.rec)
      }));
    case 'getOpen':
      return reply(async () => ({
        now: Date.now(), open: tracker.openView(Date.now()),
        pending: tracker.peekOutbox().filter((o) => o.store === 'segments').map((o) => o.rec)
      }));
    case 'setTracking':
      return reply(async () => {
        if (msg.on !== true && isLocked(await getLock())) return { trackingOn: tracker.s.trackingOn, locked: true };
        tracker.setTracking(msg.on === true, Date.now());
        if (msg.on === true) await fullResync();
        await updateBadge();
        return { trackingOn: tracker.s.trackingOn };
      });
    case 'applySettings':
      return reply(async () => {
        settings = await loadSettings();
        tracker.setOptions({ includeMusic: settings.includeMusic });
        tracker.struct = true;
        await fullResync();
        await updateBadge();
        return { ok: true };
      });
    default:
  }
});
