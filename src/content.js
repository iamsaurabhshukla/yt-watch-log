// Content script (isolated world): reads what the YouTube page is doing and reports it.
// It never changes the page, never touches page JavaScript, and talks only to this extension.
//
// It reports a SNAPSHOT: {page, videoId, play, ad, rate, muted, fs, pip, vis, mini, live, ...}
//   - immediately when the video changes state (play/pause/ended/buffering/speed/PiP/...)
//   - every 5 s as a heartbeat
//   - whenever the background asks ("poll")
// The background does all the timekeeping from the moments these snapshots change.

(() => {
  'use strict';
  if (window.__ytWatchLogContent) return;
  window.__ytWatchLogContent = true;

  // ---- everything that depends on YouTube's markup lives here (change in ONE place) ----
  const SEL = {
    video: '#movie_player video, #shorts-player video, ytd-reel-video-renderer video, ytmusic-player video, video.html5-main-video',
    player: '#movie_player',
    watchFlexy: 'ytd-watch-flexy',
    watchTitle: 'ytd-watch-metadata h1, h1.ytd-watch-metadata',
    watchChannel: 'ytd-watch-metadata ytd-video-owner-renderer ytd-channel-name a, ytd-watch-metadata #owner ytd-channel-name a, #owner ytd-channel-name a',
    watchDesc: '#description-inline-expander, ytd-watch-metadata #description',
    reelActive: 'ytd-reel-video-renderer[is-active]',
    reelChannel: 'a[href^="/@"], a[href^="/channel/"]',
    reelTitle: 'h2, .title',
    musicBar: 'ytmusic-player-bar',
    miniplayer: 'ytd-miniplayer[active], ytd-app[miniplayer-active]'
  };
  const HEARTBEAT_MS = 5000;
  const ID_RE = /^[A-Za-z0-9_-]{5,32}$/;
  const MEDIA_EVENTS = ['play', 'playing', 'pause', 'ended', 'waiting', 'seeking', 'seeked', 'ratechange', 'emptied',
    'loadstart', 'canplay', 'volumechange', 'enterpictureinpicture', 'leavepictureinpicture'];

  let dead = false;
  let lastWatchId = '';
  let lastWatchPage = 'watch';
  let waiting = false;
  let sample = null; // for stall detection
  let stall = 0;
  let lastSent = -Infinity;
  let trailing = 0;
  let heartbeat = 0;
  const cleanups = [];

  const alive = () => {
    try { return !dead && !!(chrome.runtime && chrome.runtime.id); } catch { dead = true; return false; }
  };
  const txt = (el) => (el && el.textContent ? el.textContent.replace(/\s+/g, ' ').trim().slice(0, 600) : '');
  const on = (target, type, fn, opts) => {
    target.addEventListener(type, fn, opts);
    cleanups.push(() => target.removeEventListener(type, fn, opts));
  };

  function teardown() {
    if (dead) return;
    dead = true;
    clearInterval(heartbeat);
    clearTimeout(trailing);
    for (const c of cleanups.splice(0)) { try { c(); } catch { /* ignore */ } }
  }

  function parseLocation() {
    const host = location.hostname;
    const path = location.pathname;
    const q = new URLSearchParams(location.search);
    let page = 'browse';
    let id = '';
    if (path === '/watch') { page = host === 'music.youtube.com' ? 'music' : 'watch'; id = q.get('v') || ''; }
    else if (path.startsWith('/shorts/')) { page = 'short'; id = path.split('/')[2] || ''; }
    else if (path.startsWith('/live/') || path.startsWith('/embed/')) { page = 'watch'; id = path.split('/')[2] || ''; }
    return { host, page, id: ID_RE.test(id) ? id : '' };
  }

  // Hover previews on the home page / search results use the same player class as the real player.
  const isPreview = (v) => !!v.closest('ytd-video-preview, #inline-preview-player, ytd-thumbnail, ytd-playlist-thumbnail');

  function pickVideo() {
    const list = Array.from(document.querySelectorAll(SEL.video)).filter((v) => !isPreview(v));
    if (!list.length) return null;
    if (list.length === 1) return list[0];
    const live = (v) => !v.paused && v.readyState > 0;
    return list.find((v) => live(v) && v.closest('[is-active]')) || list.find(live) ||
      list.find((v) => v.closest('[is-active]')) || list.find((v) => v.matches('video.html5-main-video')) || list[0];
  }

  function channelKey(href, name) {
    try {
      const p = decodeURIComponent(new URL(href, location.origin).pathname);
      let m = /^\/(@[^/]+)/.exec(p);
      if (m) return m[1].toLowerCase();
      m = /^\/channel\/(UC[\w-]{20,})/.exec(p);
      if (m) return 'id:' + m[1];
      m = /^\/(?:c|user)\/([^/]+)/.exec(p);
      if (m) return 'n:' + m[1].toLowerCase();
    } catch { /* fall through */ }
    return name ? 'n:' + name.toLowerCase() : '';
  }

  // YouTube's own category and description, accepted ONLY if the structured data names THIS video
  // (the page keeps old data for a moment after navigation). Cached per video; a few retries.
  const structured = { id: '', genre: '', desc: '', tries: 0 };
  function readStructured(id) {
    if (structured.id !== id) { structured.id = id; structured.genre = ''; structured.desc = ''; structured.tries = 0; }
    if ((structured.genre && structured.desc) || structured.tries >= 8) return structured;
    structured.tries++;
    try {
      for (const el of document.querySelectorAll('script[type="application/ld+json"]')) {
        let j;
        try { j = JSON.parse(el.textContent); } catch { continue; }
        for (const o of Array.isArray(j) ? j : [j]) {
          if (!o || typeof o !== 'object' || ![].concat(o['@type'] || []).includes('VideoObject')) continue;
          if (!String(o.embedUrl || o.url || o['@id'] || '').includes(id)) continue;
          if (typeof o.genre === 'string') structured.genre = o.genre.trim().slice(0, 40);
          if (typeof o.description === 'string') structured.desc = o.description.replace(/\s+/g, ' ').trim().slice(0, 500);
        }
      }
      if (!structured.genre) {
        const idMeta = document.querySelector('meta[itemprop="videoId"], meta[itemprop="identifier"]');
        const scope = idMeta && idMeta.closest('[itemtype*="VideoObject"]');
        const g = scope && scope.querySelector('meta[itemprop="genre"]');
        if (g && idMeta.getAttribute('content') === id) structured.genre = (g.getAttribute('content') || '').trim().slice(0, 40);
      }
    } catch { /* leave empty */ }
    return structured;
  }

  // Title/channel are only trusted if they belong to THIS video (YouTube updates the DOM after the URL).
  function readMeta(id, page) {
    const out = { metaReady: false, title: '', channel: '', channelKey: '', genre: '', desc: '' };
    try {
      if (page === 'watch') {
        const flexy = document.querySelector(SEL.watchFlexy);
        if (flexy && flexy.getAttribute('video-id') === id) {
          out.title = txt(document.querySelector(SEL.watchTitle)) || document.title.replace(/ - YouTube$/, '').slice(0, 200);
          const a = document.querySelector(SEL.watchChannel);
          out.channel = txt(a);
          out.channelKey = a ? channelKey(a.getAttribute('href') || '', out.channel) : '';
          out.metaReady = !!(out.title || out.channel);
          const st = readStructured(id);
          out.genre = st.genre;
          out.desc = st.desc || txt(document.querySelector(SEL.watchDesc)).slice(0, 500);
        }
      } else if (page === 'short') {
        const r = document.querySelector(SEL.reelActive);
        if (r) {
          const a = r.querySelector(SEL.reelChannel);
          out.channel = txt(a).replace(/^@/, '') || '';
          out.channelKey = a ? channelKey(a.getAttribute('href') || '', out.channel) : '';
          out.title = txt(r.querySelector(SEL.reelTitle));
          out.metaReady = !!(out.title || out.channel);
        }
      } else if (page === 'music') {
        const bar = document.querySelector(SEL.musicBar);
        if (bar) {
          out.title = txt(bar.querySelector('.title'));
          out.channel = txt(bar.querySelector('.byline')).split('•')[0].trim().slice(0, 200);
          out.channelKey = out.channel ? 'n:' + out.channel.toLowerCase() : '';
          out.metaReady = !!out.title;
        }
      }
    } catch { /* selectors changed: leave metaReady=false */ }
    return out;
  }

  // A video that says "playing" but whose position stops moving is really buffering.
  function checkStall(v, play, page) {
    // Shorts and looping videos jump back to the start, so their position cannot prove a stall.
    if (play !== 'playing' || v.loop || page === 'short') { sample = null; stall = 0; return play; }
    const now = performance.now();
    if (!sample || now - sample.at > 30000) { sample = { pos: v.currentTime, at: now }; stall = 0; return play; }
    const el = now - sample.at;
    if (el >= 2500) {
      const advanced = v.currentTime - sample.pos;
      stall = advanced < (el / 1000) * v.playbackRate * 0.25 ? stall + 1 : 0;
      sample = { pos: v.currentTime, at: now };
    }
    return stall >= 2 ? 'buffering' : play;
  }

  function snapshot() {
    const loc = parseLocation();
    const v = pickVideo();
    let page = loc.page;
    let id = loc.id;
    let mini = false;
    if (id) {
      lastWatchId = id;
      lastWatchPage = page;
    } else if (v && lastWatchId && (document.querySelector(SEL.miniplayer) || !v.paused)) {
      // Browsing YouTube while a video keeps playing in the miniplayer / music player bar
      page = lastWatchPage;
      id = lastWatchId;
      mini = true;
    } else if (!v) {
      lastWatchId = '';
    }

    let play = 'none';
    let ad = false;
    let rate = 1;
    let muted = false;
    let pip = false;
    let live = false;
    let dur = 0;
    const player = document.querySelector(SEL.player);
    if (id && v) {
      if (v.ended) play = 'ended';
      else if (v.paused) play = 'paused';
      else if (waiting || v.readyState < 3) play = 'buffering';
      else play = 'playing';
      play = checkStall(v, play, page);
      rate = v.playbackRate || 1;
      muted = !!v.muted || v.volume === 0;
      pip = document.pictureInPictureElement === v;
      live = v.duration === Infinity || !!(player && player.classList.contains('ytp-live'));
      dur = Number.isFinite(v.duration) ? Math.round(v.duration) : 0;
      ad = !!(player && (player.classList.contains('ad-showing') || player.classList.contains('ad-interrupting')));
    } else if (id) {
      play = 'unknown'; // a video page, but no player found (still loading, or markup changed)
      sample = null; stall = 0;
    } else {
      sample = null; stall = 0;
    }
    const meta = id && !mini ? readMeta(id, page) : { metaReady: false, title: '', channel: '', channelKey: '', genre: '', desc: '' };
    return {
      page, videoId: id, play, ad, rate, muted, pip, live, dur, mini,
      fs: !!document.fullscreenElement,
      vis: document.visibilityState === 'visible',
      ...meta
    };
  }

  function post(msg) {
    if (!alive()) { teardown(); return; }
    try {
      const p = chrome.runtime.sendMessage(msg);
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch (e) {
      if (/invalidated/i.test(String(e && e.message))) teardown();
    }
  }

  function send() {
    const now = performance.now();
    if (now - lastSent < 200) { // burst of events: send the final state shortly
      if (!trailing) trailing = setTimeout(() => { trailing = 0; send(); }, 220);
      return;
    }
    lastSent = now;
    post({ type: 'snap', snap: snapshot() });
  }

  // After navigation YouTube fills in title/channel a moment later: report again a few times.
  function burst() {
    send();
    for (const ms of [800, 2500, 6000]) setTimeout(() => { if (alive()) send(); }, ms);
  }

  function onMedia(e) {
    const t = e.target;
    if (!(t instanceof HTMLVideoElement) || !t.matches(SEL.video) || isPreview(t)) return;
    if (e.type === 'waiting') waiting = true;
    else if (e.type === 'playing' || e.type === 'canplay' || e.type === 'pause' || e.type === 'emptied' || e.type === 'ended') waiting = false;
    if (e.type === 'seeking' || e.type === 'seeked' || e.type === 'emptied' || e.type === 'loadstart') { sample = null; stall = 0; }
    send();
  }

  // Media events do not bubble, so listen in the capture phase on the document: this keeps
  // working even when YouTube swaps the <video> element.
  for (const type of MEDIA_EVENTS) on(document, type, onMedia, true);
  on(document, 'visibilitychange', send);
  on(document, 'fullscreenchange', send);
  on(document, 'yt-navigate-finish', burst);
  on(document, 'yt-page-data-updated', burst);
  on(window, 'popstate', burst);
  on(window, 'pageshow', burst);
  on(window, 'resume', send);
  on(window, 'pagehide', () => post({ type: 'bye' }));

  heartbeat = setInterval(() => {
    if (!alive()) { teardown(); return; }
    send();
  }, HEARTBEAT_MS);

  const onMessage = (msg, sender, sendResponse) => {
    if (!alive() || sender.id !== chrome.runtime.id) return;
    if (msg && msg.type === 'poll') {
      try { sendResponse({ snap: snapshot() }); } catch { /* ignore */ }
    }
  };
  chrome.runtime.onMessage.addListener(onMessage);
  cleanups.push(() => { try { chrome.runtime.onMessage.removeListener(onMessage); } catch { /* ignore */ } });

  burst();
})();
