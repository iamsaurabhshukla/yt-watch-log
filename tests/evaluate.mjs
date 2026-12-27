import { CORPUS } from './corpus.mjs';
import { buildClassifier } from '../src/lib/classifier.js';
import { normalizeSettings, TEMPLATES, DEFAULT_SETTINGS } from '../src/lib/settings.js';

export function evalCorpus(level, extra = {}) {
  const settings = normalizeSettings({ ...DEFAULT_SETTINGS, categories: TEMPLATES, autoLevel: level, ...extra });
  const videos = new Map(CORPUS.map((x, i) => ['V' + String(i).padStart(10, '0'), { title: x.t, channel: x.c, genre: x.g || '', desc: x.d || '', channelKey: '' }]));
  const clf = buildClassifier(videos, settings);
  let assigned = 0, right = 0, labelled = 0, covered = 0; const wrong = [], missed = [];
  CORPUS.forEach((x, i) => {
    const r = clf.classify('V' + String(i).padStart(10, '0'), videos.get('V' + String(i).padStart(10, '0')));
    const got = r.source === 'auto' ? r.id : null;
    if (x.y) labelled++;
    if (got) { assigned++; if (got === x.y) right++; else wrong.push(`${x.t}  [${x.c}] -> ${got} (${Math.round(r.confidence * 100)}%) wanted ${x.y}`); if (x.y) covered++; }
    else if (x.y) missed.push(`${x.t}  [${x.c}] (${x.y})` + (r.suggestion ? ` maybe ${r.suggestion.id} ${Math.round(r.suggestion.confidence * 100)}%` : ''));
  });
  return { level, total: CORPUS.length, labelled, assigned, right, precision: right / Math.max(1, assigned), coverage: covered / labelled, wrong, missed };
}
if (process.argv[1].endsWith('evaluate.mjs')) {
  for (const lv of ['careful', 'balanced', 'eager']) {
    const r = evalCorpus(lv);
    console.log(`\n== ${lv}: precision ${(r.precision * 100).toFixed(1)}%  (${r.right}/${r.assigned} right)   coverage of clear videos ${(r.coverage * 100).toFixed(0)}%`);
    if (process.argv[2] === lv || process.argv[2] === 'all') { r.wrong.forEach((w) => console.log('  WRONG ', w)); r.missed.forEach((w) => console.log('  missed', w)); }
  }
}
