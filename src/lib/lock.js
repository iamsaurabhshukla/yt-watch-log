// Study lock: a commitment that cannot be loosened from inside the extension until it expires.
// The decision uses ONLY what was frozen when the lock started plus built-in word lists, never the
// editable categories, so re-labelling a video cannot unblock it.

import { TEMPLATES } from './settings.js';
import { makeRe } from './classifier.js';

const study = TEMPLATES.find((t) => t.id === 'study').keywords;
const SOFT = new Set(['playlist', 'audio', 'challenge', 'episode', 'podcast']); // appear in real lecture titles
const distraction = TEMPLATES.filter((t) => ['entertainment', 'music', 'gaming', 'sports'].includes(t.id)).flatMap((t) => t.keywords).filter((k) => !SOFT.has(k));
const STUDY_RE = study.map(makeRe);
const BAD_RE = distraction.map(makeRe);
const has = (res, text) => res.some((re) => re.test(text));
const norm = (t) => String(t || '').toLowerCase().normalize('NFKC').replace(/[\u2018\u2019]/g, "'");

export const isLocked = (lock, now = Date.now()) => !!(lock && Number.isFinite(lock.until) && now < lock.until);

/** "@Handle", a channel URL or an id -> the stored key; plain names -> "n:name". */
export function channelKeyFrom(text) {
  const t = String(text || '').trim();
  if (!t) return '';
  let m = /(?:youtube\.com\/)?(@[^/?#\s]+)/i.exec(t);
  if (m) return m[1].toLowerCase();
  m = /(UC[\w-]{20,})/.exec(t);
  if (m) return 'id:' + m[1];
  return 'n:' + t.replace(/^n:/i, '').toLowerCase();
}

export function makeLock({ days, smart, channels, codeHash, now = Date.now() }) {
  const d = Math.min(365, Math.max(1, Math.round(Number(days) || 1)));
  const keys = [...new Set((channels || []).map((c) => (/^(@|id:|n:)/.test(c) ? c.replace(/^@.*/, (x) => x.toLowerCase()) : channelKeyFrom(c))).filter(Boolean))].slice(0, 500);
  return { v: 1, since: now, until: now + d * 86400000, smart: smart === true, channels: keys, code: codeHash || null };
}

/** info: {videoId, page, title, channel, channelKeys:[], genre, tags:[]} -> {allow, why} */
export function verdict(lock, info) {
  if (info.page === 'short') return { allow: false, why: 'Shorts are blocked.' };
  if (info.page === 'music') return { allow: false, why: 'YouTube Music is blocked.' };
  const keys = (info.channelKeys || []).filter(Boolean);
  // A channel with a handle or id must match by it: a look-alike NAME is never enough.
  const strong = keys.filter((k) => !k.startsWith('n:'));
  const listed = keys.some((k) => lock.channels.includes(k) && (!k.startsWith('n:') || !strong.length));
  if (listed) return { allow: true, why: 'Approved study channel.' };
  if (lock.smart) {
    const title = norm(info.title);
    const about = `${title} ${norm(info.channel)} ${norm((info.tags || []).join(' '))}`;
    const official = info.genre === 'Education' || info.genre === 'Science & Technology';
    if (official && title && has(STUDY_RE, about) && !has(BAD_RE, title)) return { allow: true, why: 'YouTube lists it as educational and it reads like a lesson.' };
  }
  return { allow: false, why: 'This is not on your study list.' };
}

async function digest(code, salt) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(code), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: 200000 }, key, 256);
  return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
export async function hashCode(code) {
  const salt = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
  return { salt, hash: await digest(code, salt) };
}
export const checkCode = async (lock, code) => !!(lock && lock.code && code) && (await digest(String(code), lock.code.salt)) === lock.code.hash;
