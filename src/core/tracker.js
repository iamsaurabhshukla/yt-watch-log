// Tracker: a PURE state machine (no chrome.* calls) that turns browser/page events into
// time segments. It never counts timer ticks. Instead it records the exact moments the
// situation changes, so background-tab throttling and service-worker restarts cannot
// make the numbers drift.
//
// One "segment" is a stretch of time during which ALL of these stayed the same, for one tab:
//   which video · page type · play state · ad · tab-in-front · window-focused ·
//   window-minimized · page-visible (not covered) · system idle · picture-in-picture · muted · fullscreen ·
//   miniplayer · live · playback rate · window id
// Whenever any of them changes, the current segment is closed and a new one starts.

export const GAP_MS = 120_000; // no sign of life for this long => machine slept / browser frozen
export const POLL_AFTER_MS = 20_000; // re-ask a tab for its state if it has been quiet this long
export const MAX_OUTBOX = 20_000;

const PLAY = new Set(['playing', 'paused', 'buffering', 'ended', 'unknown', 'none']);
const PAGES = new Set(['watch', 'short', 'music', 'browse']);
const IDLE = new Set(['active', 'idle', 'locked']);
const VIDEO_ID = /^[A-Za-z0-9_-]{5,32}$/;

const clip = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');

/** Validates and normalises a snapshot coming from a content script. Returns null if invalid. */
export function sanitizeSnap(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (!PAGES.has(raw.page) || !PLAY.has(raw.play)) return null;
  const videoId = typeof raw.videoId === 'string' && VIDEO_ID.test(raw.videoId) ? raw.videoId : '';
  let rate = Number(raw.rate);
  if (!Number.isFinite(rate) || rate <= 0) rate = 1;
  rate = Math.min(16, Math.max(0.0625, Math.round(rate * 100) / 100));
  const dur = Number(raw.dur);
  return {
    page: raw.page,
    videoId,
    play: raw.play,
    metaReady: raw.metaReady === true,
    title: clip(raw.title, 300),
    channel: clip(raw.channel, 200),
    channelKey: clip(raw.channelKey, 200),
    genre: clip(raw.genre, 40),
    desc: clip(raw.desc, 500),
    ad: raw.ad === true,
    rate,
    muted: raw.muted === true,
    fs: raw.fs === true,
    pip: raw.pip === true,
    vis: raw.vis !== false, // page visible (false when covered/minimized/other tab)
    mini: raw.mini === true,
    live: raw.live === true,
    dur: Number.isFinite(dur) && dur >= 0 && dur < 1e7 ? Math.round(dur) : 0
  };
}

/** Validates tab info assembled by the background script. */
export function sanitizeTabInfo(info) {
  if (!info || typeof info !== 'object') return null;
  const tabId = Number(info.tabId);
  if (!Number.isInteger(tabId) || tabId < 0) return null;
  const windowId = Number(info.windowId);
  let host = '';
  try { host = new URL(String(info.url || '')).hostname; } catch { /* no url */ }
  return {
    tabId,
    windowId: Number.isInteger(windowId) ? windowId : -1,
    active: info.active === true,
    audible: info.audible === true,
    incognito: info.incognito === true,
    discarded: info.discarded === true,
    host
  };
}

export class Tracker {
  static blank() {
    return {
      v: 1,
      tabs: {},
      focusedWindowId: null,
      minimized: {},
      idle: 'active',
      lastAlive: 0,
      trackingOn: true,
      pausedAt: 0,
      seq: 1,
      outbox: [],
      opts: { includeMusic: true }
    };
  }

  constructor(state) {
    const ok = state && state.v === 1 && state.tabs && typeof state.tabs === 'object' && Array.isArray(state.outbox);
    this.s = ok ? state : Tracker.blank();
    if (!this.s.opts) this.s.opts = { includeMusic: true };
    if (!this.s.minimized) this.s.minimized = {};
    this.struct = false; // something structural changed (needs immediate persist)
    this.dirty = false; // anything changed (persist, throttled)
  }

  setOptions(o) { Object.assign(this.s.opts, o); this.dirty = true; }
  has(tabId) { return !!this.s.tabs[tabId]; }

  // ---------------------------------------------------------------- liveness / gaps
  /** Called first by every public method. Detects sleep/suspend gaps and clock jumps. */
  touch(now) {
    const s = this.s;
    this.dirty = true;
    if (s.lastAlive && now < s.lastAlive - 5000) {
      // The system clock went backwards. Close everything at the last confirmed moment.
      this._event('clock_backward', now, now, { from: s.lastAlive });
      this._closeAll(null, 'clock');
      this._staleAll(null);
      s.lastAlive = now;
    } else if (s.lastAlive && now - s.lastAlive > GAP_MS) {
      // Nothing happened for too long: the computer slept, or the browser was frozen.
      const from = s.lastAlive;
      this._closeAll(from, 'gap');
      this._event('gap', from, now, { reason: 'no activity (sleep, suspend or browser frozen)' });
      this._staleAll(null);
    }
    s.lastAlive = Math.max(s.lastAlive, now);
  }

  tick(now) { this.touch(now); }

  /** Browser started / extension (re)installed: close whatever the last run left open. */
  recover(now, why) {
    const s = this.s;
    const at = Math.min(s.lastAlive || now, now);
    // If a sleep-gap was logged a moment ago for this very silence, the restart explains it better.
    for (let i = s.outbox.length - 1; i >= 0 && i >= s.outbox.length - 6; i--) {
      const o = s.outbox[i];
      if (o.store === 'events' && o.rec.type === 'gap' && o.rec.start === s.lastAlive && now - o.rec.end < 5000) { s.outbox.splice(i, 1); break; }
    }
    this._closeAll(at, 'recovered');
    if (s.lastAlive) {
      this._event(why === 'startup' ? 'browser_closed' : why === 'update' ? 'extension_updated' : 'extension_started', at, now, {});
    }
    if (why === 'startup') s.tabs = {}; // tab ids do not survive a browser restart
    else this._staleAll(null);
    s.focusedWindowId = null;
    s.minimized = {};
    s.lastAlive = now;
    this.struct = true;
    this.dirty = true;
  }

  // ---------------------------------------------------------------- inputs
  onSnapshot(tabInfo, rawSnap, now) {
    this.touch(now);
    const info = sanitizeTabInfo(tabInfo);
    const snap = sanitizeSnap(rawSnap);
    if (!info || !snap || !this.s.trackingOn) return;
    const t = this._ensureTab(info);
    if (t.stale && t.lostAt && now > t.lostAt) this._event('tab_gap', t.lostAt, now, { tabId: t.id });
    t.snap = snap;
    t.stale = false;
    t.lostAt = null;
    t.unresponsive = false;
    t.lastConfirm = now;
    this._videoMeta(t, snap, now);
    this._reconcile(t, now);
  }

  /** Full sync of every YouTube tab the browser reports. Tabs not in the list are gone. */
  onTabs(list, now) {
    this.touch(now);
    const seen = new Set();
    for (const raw of list || []) {
      const info = sanitizeTabInfo(raw);
      if (!info) continue;
      seen.add(info.tabId);
      const t = this._ensureTab(info);
      this._reconcile(t, now);
    }
    for (const id of Object.keys(this.s.tabs)) {
      if (!seen.has(Number(id))) this._drop(this.s.tabs[id], now);
    }
  }

  onTabRemoved(tabId, now) {
    this.touch(now);
    const t = this.s.tabs[tabId];
    if (t) this._drop(t, now);
  }

  /** Brave/Chrome swapped a tab id (prerender, discard-restore). Keep state under the new id. */
  onTabReplaced(addedId, removedId, now) {
    this.touch(now);
    const t = this.s.tabs[removedId];
    if (!t) return;
    delete this.s.tabs[removedId];
    t.id = addedId;
    this.s.tabs[addedId] = t;
    this.struct = true;
  }

  /** The page told us it is being unloaded. */
  onBye(tabId, now) {
    this.touch(now);
    const t = this.s.tabs[tabId];
    if (!t) return;
    this._close(t, now, 'transition');
    t.stale = true;
    t.lostAt = now;
  }

  /** The tab did not answer a poll (no content script, frozen, crashed). */
  onPollFail(tabId, now) {
    this.touch(now);
    const t = this.s.tabs[tabId];
    if (!t) return;
    if (t.open) {
      this._close(t, t.lastConfirm || now, 'lost');
    }
    if (!t.stale) t.lostAt = t.lastConfirm || now;
    t.stale = true;
    if (!t.unresponsive) {
      t.unresponsive = true;
      this._event('unresponsive', now, now, { tabId });
    }
  }

  /** windows: [{id, focused, state}] straight from chrome.windows.getAll(). */
  onWindows(list, now) {
    this.touch(now);
    const s = this.s;
    let focused = null;
    const min = {};
    for (const w of list || []) {
      if (!w || !Number.isInteger(w.id)) continue;
      if (w.focused) focused = w.id;
      if (w.state === 'minimized') min[w.id] = true;
    }
    s.focusedWindowId = focused;
    s.minimized = min;
    this._reconcileAll(now);
  }

  onIdle(state, now) {
    this.touch(now);
    this.s.idle = IDLE.has(state) ? state : 'active';
    this._reconcileAll(now);
  }

  setTracking(on, now) {
    this.touch(now);
    const s = this.s;
    if (on === s.trackingOn) return;
    if (!on) {
      this._closeAll(now, 'paused');
      s.trackingOn = false;
      s.pausedAt = now;
    } else {
      s.trackingOn = true;
      this._event('tracking_off', s.pausedAt || now, now, { reason: 'paused by you' });
      s.pausedAt = 0;
      this._staleAll(null);
    }
    this.struct = true;
  }

  // ---------------------------------------------------------------- queries
  /** Tab ids that should be asked for a fresh snapshot. */
  needsPoll(now) {
    const s = this.s;
    if (!s.trackingOn) return [];
    const out = [];
    for (const t of Object.values(s.tabs)) {
      if (t.incognito || t.discarded) continue;
      if (t.host === 'music.youtube.com' && !s.opts.includeMusic) continue;
      if (!t.snap || t.stale || now - t.lastConfirm >= POLL_AFTER_MS) out.push(t.id);
    }
    return out;
  }

  /** Currently-open segments as records (end = now), for live display. */
  openView(now) {
    const out = [];
    for (const t of Object.values(this.s.tabs)) {
      const o = t.open;
      if (!o) continue;
      out.push({
        ...o.fields, audible: !!o.audible, uid: `open-${t.id}-${o.start}`, sid: o.sid, tabId: t.id,
        start: o.start, end: Math.max(o.start, now), open: true
      });
    }
    return out;
  }

  statusTabs(now) {
    const s = this.s;
    return Object.values(s.tabs).map((t) => ({
      tabId: t.id,
      windowId: t.windowId,
      active: !!t.active,
      focused: s.focusedWindowId != null && t.windowId === s.focusedWindowId,
      minimized: !!s.minimized[t.windowId],
      videoId: t.snap ? t.snap.videoId : '',
      page: t.snap ? t.snap.page : 'browse',
      play: t.open ? t.open.fields.play : t.snap ? 'untracked' : 'unknown',
      ad: !!(t.open && t.open.fields.ad),
      pip: !!(t.open && t.open.fields.pip),
      title: t.snap ? t.snap.title : '',
      since: t.open ? t.open.start : null,
      stale: !!t.stale,
      unresponsive: !!t.unresponsive,
      incognito: !!t.incognito,
      now
    }));
  }

  serialize() { return this.s; }
  peekOutbox() { return this.s.outbox.slice(); }
  ackOutbox(n) { this.s.outbox.splice(0, n); this.dirty = true; }

  // ---------------------------------------------------------------- internals
  _ensureTab(info) {
    const s = this.s;
    let t = s.tabs[info.tabId];
    if (!t) {
      t = s.tabs[info.tabId] = {
        id: info.tabId, windowId: info.windowId, active: info.active, audible: info.audible,
        incognito: info.incognito, discarded: info.discarded, host: info.host,
        snap: null, stale: true, lastConfirm: 0, lostAt: null, sid: '', sidVideo: '',
        open: null, metaSig: '', unresponsive: false
      };
    } else {
      t.windowId = info.windowId;
      t.active = info.active;
      t.audible = info.audible;
      t.incognito = info.incognito;
      t.discarded = info.discarded;
      if (info.host) t.host = info.host;
    }
    return t;
  }

  _drop(t, now) {
    this._close(t, now, 'transition');
    delete this.s.tabs[t.id];
    this.struct = true;
  }

  _fields(t) {
    const s = this.s;
    const sn = t.snap;
    return {
      videoId: sn.videoId,
      page: sn.page,
      play: sn.play,
      ad: sn.ad && sn.play !== 'none',
      active: !!t.active,
      focused: s.focusedWindowId != null && t.windowId === s.focusedWindowId,
      minimized: !!s.minimized[t.windowId],
      vis: sn.vis,
      windowId: t.windowId,
      idle: s.idle,
      pip: sn.pip,
      muted: sn.muted,
      fs: sn.fs,
      mini: sn.mini,
      live: sn.live,
      rate: sn.play === 'playing' ? sn.rate : 1
    };
  }

  _desired(t) {
    const s = this.s;
    if (!s.trackingOn || t.incognito || t.discarded || !t.snap || t.stale) return null;
    if (t.snap.page === 'music' && !s.opts.includeMusic) return null;
    if (t.host === 'music.youtube.com' && !s.opts.includeMusic) return null;
    const f = this._fields(t);
    const key = [f.videoId, f.page, f.play, +f.ad, +f.active, +f.focused, +f.minimized, +f.vis, f.windowId, f.idle,
      +f.pip, +f.muted, +f.fs, +f.mini, +f.live, f.rate].join('|');
    return { key, fields: f };
  }

  _reconcile(t, now) {
    const want = this._desired(t);
    if (!want) {
      if (t.open) this._close(t, now, 'transition');
      return;
    }
    if (t.open && t.open.key === want.key) {
      if (t.audible) t.open.audible = true;
      return;
    }
    if (t.open) this._close(t, now, 'transition');
    this._open(t, want, now);
  }

  _reconcileAll(now) { for (const t of Object.values(this.s.tabs)) this._reconcile(t, now); }

  _open(t, want, now) {
    const f = want.fields;
    if (!f.videoId || f.play === 'none') {
      t.sid = '';
      t.sidVideo = '';
    } else if (t.sidVideo !== f.videoId || !t.sid) {
      t.sid = `v${now.toString(36)}-${t.id}`;
      t.sidVideo = f.videoId;
    }
    t.open = { key: want.key, start: now, fields: f, sid: t.sid, audible: !!t.audible };
    this.struct = true;
  }

  _close(t, endAt, reason) {
    const o = t.open;
    if (!o) return;
    t.open = null;
    const end = Math.max(o.start, endAt == null ? t.lastConfirm || o.start : endAt);
    if (end <= o.start) return; // zero-length: nothing happened
    this._push('segments', {
      uid: `s${o.start.toString(36)}-${t.id}-${this.s.seq++}`,
      sid: o.sid,
      tabId: t.id,
      start: o.start,
      end,
      ...o.fields,
      audible: !!o.audible,
      endReason: reason,
      recovered: reason === 'recovered' || reason === 'gap' || reason === 'lost' || reason === 'clock'
    });
  }

  _closeAll(at, reason) {
    for (const t of Object.values(this.s.tabs)) this._close(t, at, reason);
  }

  _staleAll(lostAt) {
    for (const t of Object.values(this.s.tabs)) { t.stale = true; t.lostAt = lostAt; }
  }

  _event(type, start, end, extra) {
    // A clock that moved backwards must never produce a reversed interval.
    this._push('events', { uid: `e${start.toString(36)}-${this.s.seq++}`, type, start, end: Math.max(start, end), ...extra });
  }

  _videoMeta(t, snap, now) {
    if (!snap.videoId || !snap.metaReady || !(snap.title || snap.channel)) return;
    const sig = `${snap.videoId}|${snap.title}|${snap.channelKey}|${snap.channel}|${snap.live}|${snap.genre}|${snap.desc.length}`;
    if (sig === t.metaSig) return;
    t.metaSig = sig;
    this._push('videos', {
      videoId: snap.videoId, title: snap.title, channel: snap.channel, channelKey: snap.channelKey,
      genre: snap.genre, desc: snap.desc, page: snap.page, live: snap.live, dur: snap.dur, seen: now
    });
  }

  _push(store, rec) {
    const o = this.s.outbox;
    o.push({ store, rec });
    if (o.length > MAX_OUTBOX) o.splice(0, o.length - MAX_OUTBOX);
    this.struct = true;
  }
}
