// IndexedDB wrapper. Everything is stored locally in this extension's own origin.
// Stores: segments (raw time intervals), videos (metadata), events (integrity log).
// Segment/event keys are deterministic strings, so re-writing a record is idempotent
// (important for crash recovery: a batch can be safely written twice).

const DB_NAME = 'yt-watch-log';
const DB_VERSION = 1;
let dbPromise = null;

export function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('segments')) {
        const s = db.createObjectStore('segments', { keyPath: 'uid' });
        s.createIndex('start', 'start');
        s.createIndex('end', 'end');
      }
      if (!db.objectStoreNames.contains('videos')) db.createObjectStore('videos', { keyPath: 'videoId' });
      if (!db.objectStoreNames.contains('events')) {
        const e = db.createObjectStore('events', { keyPath: 'uid' });
        e.createIndex('start', 'start');
        e.createIndex('end', 'end');
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => { db.close(); dbPromise = null; };
      resolve(db);
    };
    req.onerror = () => { dbPromise = null; reject(req.error); };
    req.onblocked = () => { dbPromise = null; reject(new Error('Database upgrade blocked by another open page')); };
  });
  return dbPromise;
}

function run(stores, mode, fn) {
  return openDB().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(stores, mode);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error || new Error('Transaction aborted'));
        try { fn(tx); } catch (e) { try { tx.abort(); } catch { /* ignore */ } reject(e); }
      })
  );
}

const nonEmpty = (v) => v !== undefined && v !== null && v !== '' && !(typeof v === 'number' && !Number.isFinite(v));

function mergeVideo(old, rec) {
  const out = { ...(old || {}) };
  for (const [k, v] of Object.entries(rec)) if (nonEmpty(v)) out[k] = v;
  out.videoId = rec.videoId;
  out.firstSeen = Math.min(old?.firstSeen ?? Infinity, rec.seen ?? Date.now());
  out.lastSeen = Math.max(old?.lastSeen ?? 0, rec.seen ?? Date.now());
  delete out.seen;
  return out;
}

/** items: [{store:'segments'|'videos'|'events', rec}] written in ONE transaction. */
export function writeBatch(items) {
  if (!items || !items.length) return Promise.resolve();
  const stores = [...new Set(items.map((i) => i.store))];
  return run(stores, 'readwrite', (tx) => {
    for (const it of items) {
      const os = tx.objectStore(it.store);
      if (it.store === 'videos') {
        const g = os.get(it.rec.videoId);
        g.onsuccess = () => { os.put(mergeVideo(g.result, it.rec)); };
      } else {
        os.put(it.rec);
      }
    }
  });
}

/** Segments overlapping [from, to). */
export function getSegments(from, to) {
  const out = [];
  return run(['segments'], 'readonly', (tx) => {
    const req = tx.objectStore('segments').index('end').openCursor(IDBKeyRange.lowerBound(from, true));
    req.onsuccess = () => {
      const c = req.result;
      if (!c) return;
      if (c.value.start < to) out.push(c.value);
      c.continue();
    };
  }).then(() => out);
}

export function getEvents(from, to) {
  const out = [];
  return run(['events'], 'readonly', (tx) => {
    const req = tx.objectStore('events').index('end').openCursor(IDBKeyRange.lowerBound(from, true));
    req.onsuccess = () => {
      const c = req.result;
      if (!c) return;
      if (c.value.start < to) out.push(c.value);
      c.continue();
    };
  }).then(() => out);
}

/** Zero-length events (end === start) are also returned when start is inside the range. */
export function getEventsInclusive(from, to) {
  return getEvents(from - 1, to);
}

export function getAllVideos() {
  const out = new Map();
  return run(['videos'], 'readonly', (tx) => {
    const req = tx.objectStore('videos').openCursor();
    req.onsuccess = () => {
      const c = req.result;
      if (!c) return;
      out.set(c.value.videoId, c.value);
      c.continue();
    };
  }).then(() => out);
}

export function getAllRaw() {
  const res = { segments: [], videos: [], events: [] };
  return run(['segments', 'videos', 'events'], 'readonly', (tx) => {
    for (const name of ['segments', 'videos', 'events']) {
      const req = tx.objectStore(name).openCursor();
      req.onsuccess = () => {
        const c = req.result;
        if (!c) return;
        res[name].push(c.value);
        c.continue();
      };
    }
  }).then(() => res);
}

/** Delete segments/events that START in [from, to). */
export function deleteRange(from, to) {
  return run(['segments', 'events'], 'readwrite', (tx) => {
    for (const name of ['segments', 'events']) {
      const req = tx.objectStore(name).index('start').openCursor(IDBKeyRange.bound(from, to, false, true));
      req.onsuccess = () => {
        const c = req.result;
        if (!c) return;
        c.delete();
        c.continue();
      };
    }
  });
}

export function clearAll() {
  return run(['segments', 'videos', 'events'], 'readwrite', (tx) => {
    tx.objectStore('segments').clear();
    tx.objectStore('videos').clear();
    tx.objectStore('events').clear();
  });
}

export async function countAll() {
  const db = await openDB();
  const count = (name) =>
    new Promise((res, rej) => {
      const r = db.transaction(name).objectStore(name).count();
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  return { segments: await count('segments'), videos: await count('videos'), events: await count('events') };
}

/** Adds looked-up details to existing videos without touching when they were first/last seen. */
export function patchVideos(patches) {
  if (!patches.size) return Promise.resolve();
  return run(['videos'], 'readwrite', (tx) => {
    const os = tx.objectStore('videos');
    for (const [id, patch] of patches) {
      const g = os.get(id);
      g.onsuccess = () => { if (g.result) os.put({ ...g.result, ...patch, videoId: id }); };
    }
  });
}
