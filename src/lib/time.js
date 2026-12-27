// Local-time helpers. Every "day" in this extension is a LOCAL calendar day,
// computed with Date's local getters so DST and odd UTC offsets (e.g. +05:30) are handled.

export const pad = (n) => String(n).padStart(2, '0');

export function localDateKey(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function startOfLocalDay(ms) {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

export function nextLocalMidnight(ms) {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
}

/** Start of the day `n` calendar days away from the day containing `ms`. */
export function addLocalDays(ms, n) {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n).getTime();
}

export function nextLocalHour(ms) {
  const d = new Date(ms);
  const n = new Date(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours() + 1).getTime();
  return n > ms ? n : ms + 3600000;
}

/** 'YYYY-MM-DD' -> local midnight (ms) or null. */
export function parseDateKey(key) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key || ''));
  if (!m) return null;
  const t = new Date(+m[1], +m[2] - 1, +m[3]);
  if (t.getFullYear() !== +m[1] || t.getMonth() !== +m[2] - 1 || t.getDate() !== +m[3]) return null;
  return t.getTime();
}

/** Splits [start,end) at local midnights. Returns [{date,start,end}]. */
export function splitByDay(start, end) {
  const out = [];
  let a = start;
  let guard = 0;
  while (a < end && guard++ < 4000) {
    const m = nextLocalMidnight(a);
    const b = Math.min(end, m);
    out.push({ date: localDateKey(a), start: a, end: b });
    a = b;
  }
  return out;
}

/** Calls cb(sliceStart, sliceEnd, hour(0-23), weekday(0=Sun)) for each local-hour slice. */
export function forEachHourSlice(start, end, cb) {
  let a = start;
  let guard = 0;
  while (a < end && guard++ < 100000) {
    const b = Math.min(end, nextLocalHour(a));
    const d = new Date(a);
    cb(a, b, d.getHours(), d.getDay());
    a = b;
  }
}

/** ISO-8601 in LOCAL time with numeric offset, e.g. 2026-12-19T21:05:09+05:30 */
export function toLocalISO(ms) {
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms);
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? '+' : '-';
  const a = Math.abs(off);
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
    `T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}` +
    `${sign}${pad(Math.floor(a / 60))}:${pad(a % 60)}`
  );
}

export function fmtClock(ms, hour12 = false) {
  const d = new Date(ms);
  if (!hour12) return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const h = d.getHours() % 12 || 12;
  return `${h}:${pad(d.getMinutes())} ${d.getHours() < 12 ? 'am' : 'pm'}`;
}

/** 3725 -> "1:02:05" */
export function fmtHMS(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  return `${Math.floor(s / 3600)}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
}

/** Compact, human duration: 42s, 36m, 1h 05m (no noisy seconds above one minute). */
export function fmtDur(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  if (s < 60) return `${s}s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h ${pad(m % 60)}m`;
}

export function fmtDateLabel(dateKey) {
  const ms = parseDateKey(dateKey);
  if (ms == null) return dateKey;
  return new Date(ms).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
}
