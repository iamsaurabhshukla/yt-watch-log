// Study lock, page side. Runs before the page. While locked, NOTHING plays unless the background has said
// that this exact video is allowed. Unknown = blocked.
(() => {
  'use strict';
  if (window.__ytStudyGuard) return;
  window.__ytStudyGuard = true;

  let lock; // undefined = not read yet (treat as locked until we know)
  const verdicts = new Map(); // videoId -> {allow, why}
  const asking = new Set();
  let overlay = null, style = null;
  const held = new Set(); // paused only because the lock was not read yet: resumed if there is none

  const locked = () => lock === undefined || !!(lock && Date.now() < lock.until);
  const videoId = () => {
    const p = location.pathname;
    const id = p === '/watch' ? new URLSearchParams(location.search).get('v') : /^\/(shorts|live|embed)\//.test(p) ? p.split('/')[2] : '';
    return /^[A-Za-z0-9_-]{11}$/.test(id || '') ? id : '';
  };
  const pageType = () => (location.hostname === 'music.youtube.com' ? 'music' : location.pathname.startsWith('/shorts') ? 'short' : 'watch');
  const allowed = () => { const v = videoId(); return !!v && pageType() === 'watch' && verdicts.get(v)?.allow === true; };

  // Every attempt to play is checked first.
  const stop = (v) => { if (lock === undefined) held.add(v); try { v.pause(); } catch { /* ignore */ } };
  const release = () => { if (!locked()) for (const v of held) v.play()?.catch(() => {}); held.clear(); };
  for (const type of ['play', 'playing', 'timeupdate']) {
    document.addEventListener(type, (e) => { if (e.target instanceof HTMLMediaElement && locked() && !allowed()) stop(e.target); }, true);
  }

  const HIDE = `ytd-browse[page-subtype="home"] #contents, ytd-browse[page-subtype="trending"], #related, ytd-reel-shelf-renderer, ytd-rich-shelf-renderer,
    ytd-video-preview, .ytp-endscreen-content, .ytp-ce-element, .ytp-autonav-endscreen, a[title="Shorts"], ytm-reel-shelf-renderer,
    ytm-browse ytm-rich-grid-renderer, ytm-single-column-watch-next-results-renderer ytm-item-section-renderer { display: none !important; }`;

  // text is read from the page only as a fallback, and only when it belongs to the current video
  function domInfo(id) {
    const flexy = document.querySelector('ytd-watch-flexy');
    if (!flexy || flexy.getAttribute('video-id') !== id) return {};
    const a = document.querySelector('ytd-watch-metadata ytd-channel-name a, #owner ytd-channel-name a');
    return { title: (document.querySelector('ytd-watch-metadata h1')?.textContent || '').trim().slice(0, 300), channel: (a?.textContent || '').trim().slice(0, 200), href: a?.getAttribute('href') || '' };
  }

  async function ask(id) {
    if (asking.has(id)) return;
    asking.add(id);
    try {
      const r = await chrome.runtime.sendMessage({ type: 'verdict', videoId: id, page: pageType(), dom: domInfo(id) });
      if (r && typeof r.allow === 'boolean') {
        if (r.final || r.allow) verdicts.set(id, r);
        else verdicts.set(id, { ...r, retry: Date.now() + 2500 });
      }
    } catch { /* background asleep: ask again on the next round */ }
    asking.delete(id);
    enforce();
    if (allowed()) document.querySelector('#movie_player video')?.play()?.catch(() => {});
  }

  function show(message) {
    const root = document.documentElement;
    if (!root) return;
    if (!overlay || !overlay.isConnected) {
      overlay = document.createElement('div');
      overlay.id = 'yt-study-lock';
      overlay.setAttribute('role', 'alert');
      Object.assign(overlay.style, { position: 'fixed', left: '0', right: '0', bottom: '0', top: location.pathname.startsWith('/embed') ? '0' : '56px', zIndex: '2147483647',
        background: '#101113', color: '#ededea', display: 'flex', flexDirection: 'column', gap: '14px', alignItems: 'center', justifyContent: 'center', font: '18px/1.5 system-ui, sans-serif', textAlign: 'center', padding: '24px' });
      root.append(overlay);
    }
    if (overlay.dataset.m !== message) {
      overlay.dataset.m = message;
      overlay.textContent = '';
      const h = document.createElement('strong');
      h.style.fontSize = '30px';
      h.textContent = 'Study lock';
      const p = document.createElement('span');
      p.textContent = message;
      const q = document.createElement('span');
      q.style.color = '#a2a5ab';
      q.textContent = 'Search for your lecture in the bar above.';
      overlay.append(h, p, q);
    }
  }
  const hide = () => { overlay?.remove(); overlay = null; };

  function enforce() {
    if (!locked()) { hide(); style?.remove(); style = null; return; }
    if (lock === undefined) return;
    if ((!style || !style.isConnected) && document.documentElement) {
      style = document.createElement('style');
      style.textContent = HIDE;
      document.documentElement.append(style);
    }
    if (!allowed()) for (const v of document.querySelectorAll('video, audio')) if (!v.paused) stop(v);
    if (location.hostname === 'music.youtube.com') return show('YouTube Music is blocked.');
    if (location.pathname.startsWith('/shorts')) return show('Shorts are blocked.');
    const id = videoId();
    if (!id) return hide();
    const r = verdicts.get(id);
    if (!r) { show('Checking this video…'); ask(id); }
    else if (r.allow) hide();
    else { show(r.why); if (r.retry && Date.now() > r.retry) ask(id); }
  }

  chrome.storage.local.get('lock').then((s) => { lock = s.lock || null; release(); enforce(); }, () => { lock = null; release(); });
  chrome.storage.onChanged.addListener((c, area) => { if (area === 'local' && c.lock) { lock = c.lock.newValue || null; verdicts.clear(); enforce(); } });
  document.addEventListener('yt-navigate-finish', enforce);
  setInterval(enforce, 250);
})();
