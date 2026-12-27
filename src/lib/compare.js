import * as db from './db.js';
import { playSecondsInRange } from './aggregate.js';
import { addLocalDays } from './time.js';

/**
 * Playing time on the day before `dayStart` - for today, only up to the same time of day, so the comparison is fair.
 * Returns {sec, hasData, sameTime}.
 */
export async function previousDay(dayStart, now = Date.now()) {
  const prev = addLocalDays(dayStart, -1);
  const isToday = now >= dayStart && now < addLocalDays(dayStart, 1);
  const cutoff = isToday ? Math.min(prev + (now - dayStart), dayStart) : dayStart;
  const segs = await db.getSegments(prev, cutoff);
  return { sec: playSecondsInRange(segs, prev, cutoff), hasData: segs.length > 0, sameTime: isToday };
}

/** "12m less than yesterday at this time" (neutral wording), or null if there is nothing to compare with. */
export function deltaText(current, prev, fmt, isToday) {
  if (!prev || !prev.hasData) return null;
  const d = current - prev.sec;
  const when = isToday ? 'yesterday' + (prev.sameTime ? ' at this time' : '') : 'the day before';
  if (Math.abs(d) < 60) return { arrow: '→', text: `About the same as ${when}` };
  return { arrow: d < 0 ? '↓' : '↑', text: `${fmt(Math.abs(d))} ${d < 0 ? 'less' : 'more'} than ${when}` };
}
