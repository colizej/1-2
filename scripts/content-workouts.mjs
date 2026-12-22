#!/usr/bin/env node
// Готовые тренировки для контентных страниц (tabata-tajmer.html,
// intervalnaja-trenirovka-doma.html) — единственный источник правды.
//
// Кнопка «Открыть в таймере» на странице — это ссылка /?w=<base64url>, тот же
// формат, что делает encodeShare() в static/app.js. Руками ссылки не пишутся:
//
//   node scripts/content-workouts.mjs            # вывести id → ссылка
//   node scripts/content-workouts.mjs --write    # подставить ссылки в HTML
//
// В HTML у кнопки стоит data-workout="<id>"; --write переписывает её href.
// scripts/check.mjs сверяет, что href каждой такой кнопки совпадает со ссылкой
// отсюда, — правка программы без перегенерации ссылки не пройдёт CI.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const ROOT = resolve(dirname(new URL(import.meta.url).pathname), '..');
const BASE = 'https://odin-dva.ru/';

// [название, работа, отдых]
const rounds = (n, ex, work, rest) => Array.from({ length: n }, () => [ex, work, rest]);
/** Отдых после последнего упражнения ни к чему — тренировка сразу заканчивается. */
const endNow = (list) => { list[list.length - 1] = [list[list.length - 1][0], list[list.length - 1][1], 0]; return list; };
/** Два круга: после первого — длинный отдых. */
const twoCircles = (circle, work, rest, between) => {
  const one = circle.map(ex => [ex, work, rest]);
  one[one.length - 1] = [one[one.length - 1][0], work, between];
  return endNow([...one, ...circle.map(ex => [ex, work, rest])]);
};
const alternate = (a, b, n, work, rest) => Array.from({ length: n }, (_, i) => [i % 2 ? b : a, work, rest]);

export const WORKOUTS = {
  // --- tabata-tajmer.html ---------------------------------------------------
  'tabata-squats': {
    n: 'Табата: приседания', p: 10, i: 'flame',
    e: endNow(rounds(8, 'Приседания', 20, 10)),
  },
  'tabata-full-body': {
    n: 'Табата: всё тело', p: 10, i: 'zap',
    e: endNow([
      'Приседания', 'Отжимания', 'Прыжки «звёздочка»', 'Альпинист',
      'Выпады попеременно', 'Бёрпи', 'Бег на месте с высоким подниманием колен', 'Планка с касанием плеч',
    ].map(ex => [ex, 20, 10])),
  },
  'tabata-double': {
    n: 'Двойная табата: ноги и верх', p: 10, i: 'trophy',
    e: (() => {
      const legs = alternate('Приседания', 'Выпады попеременно', 8, 20, 10);
      legs[7] = [legs[7][0], 20, 60];                       // минута между блоками
      return endNow([...legs, ...alternate('Отжимания', 'Альпинист', 8, 20, 10)]);
    })(),
  },

  // --- intervalnaja-trenirovka-doma.html ----------------------------------
  'home-beginner': {
    n: 'Дома: новичок 30/30', p: 10, i: 'sun',
    e: endNow([
      'Марш на месте', 'Приседания', 'Отжимания от стены', 'Ягодичный мостик',
      '«Звёздочка» шагом', 'Планка на локтях', 'Выпады назад', 'Скручивания лёжа',
    ].map(ex => [ex, 30, 30])),
  },
  'home-medium': {
    n: 'Дома: средний 40/20, 2 круга', p: 10, i: 'activity',
    e: twoCircles([
      'Прыжки «звёздочка»', 'Приседания', 'Отжимания с колен', 'Альпинист',
      'Выпады попеременно', 'Планка на локтях', 'Бег на месте с высоким подниманием колен', 'Ягодичный мостик',
    ], 40, 20, 60),
  },
  'home-advanced': {
    n: 'Дома: продвинутый 45/15, 2 круга', p: 10, i: 'target',
    e: twoCircles([
      'Бёрпи', 'Приседания с прыжком', 'Отжимания', 'Альпинист',
      'Выпады с прыжком', 'Планка с касанием плеч', 'Конькобежец', 'Скручивания «велосипед»',
    ], 45, 15, 60),
  },
};

export function encode(w) {
  const json = JSON.stringify({ v: 1, n: w.n, p: w.p, e: w.e, md: 0, mm: [0, 0, 0], i: w.i });
  return Buffer.from(json, 'utf8').toString('base64url');
}
export const linkFor = (id) => `${BASE}?w=${encode(WORKOUTS[id])}`;
export const totalSec = (id) => WORKOUTS[id].p + WORKOUTS[id].e.reduce((s, [, w, r]) => s + w + r, 0);

export const CONTENT_PAGES = ['tabata-tajmer.html', 'intervalnaja-trenirovka-doma.html'];

const BUTTON = /<a\b([^>]*?)\bdata-workout="([a-z0-9-]+)"([^>]*)>/g;

/** Подставить актуальные href во все кнопки data-workout. Возвращает число замен. */
export function rewrite(html) {
  let count = 0;
  const out = html.replace(BUTTON, (_, before, id, after) => {
    if (!WORKOUTS[id]) throw new Error(`data-workout="${id}": такой тренировки нет в content-workouts.mjs`);
    count++;
    const attrs = (before + after).replace(/\s*href="[^"]*"/, '');
    return `<a href="${linkFor(id)}"${attrs.replace(/\s+$/, '')} data-workout="${id}">`;
  });
  return { out, count };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (process.argv.includes('--write')) {
    for (const page of CONTENT_PAGES) {
      const p = join(ROOT, page);
      const { out, count } = rewrite(readFileSync(p, 'utf8'));
      writeFileSync(p, out);
      console.log(`${page}: ссылок обновлено — ${count}`);
    }
  } else {
    for (const id of Object.keys(WORKOUTS)) {
      const s = totalSec(id);
      console.log(`${id.padEnd(18)} ${WORKOUTS[id].e.length} упр., ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}, ${linkFor(id).length} симв.`);
    }
  }
}
