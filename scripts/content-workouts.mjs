#!/usr/bin/env node
// Готовые тренировки для контентных страниц (hiit-tajmer.html, tabata-tajmer.html,
// intervalnaja-trenirovka-doma.html, tajmer-dlja-boksa.html, krugovaja-trenirovka.html) — единственный источник правды.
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
/** Несколько кругов одного списка — подходы таймера (s), между ними отдых sr. */
const circles = (list, work, rest, s, sr) => ({ e: endNow(list.map(ex => [ex, work, rest])), s, sr });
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

  // --- tajmer-dlja-boksa.html ---------------------------------------------
  'box-amateur': {
    n: 'Бокс: 3 раунда по 3 минуты', p: 10, i: 'target',
    e: endNow(Array.from({ length: 3 }, (_, i) => [`Раунд ${i + 1}`, 180, 60])),
  },
  'box-pro': {
    n: 'Бокс: 12 раундов 3/1', p: 10, i: 'trophy',
    e: endNow(Array.from({ length: 12 }, (_, i) => [`Раунд ${i + 1}`, 180, 60])),
  },
  'box-shadow': {
    n: 'Бой с тенью: 6 раундов 2/1', p: 10, i: 'zap',
    e: endNow([
      'Джеб и передвижение', 'Двойка: джеб — прямой', 'Защита: уклоны и нырки',
      'Тройка: джеб — прямой — боковой', 'Работа по корпусу', 'Свободный бой',
    ].map(ex => [ex, 120, 60])),
  },

  // --- krugovaja-trenirovka.html -------------------------------------------
  'circuit-start': {
    n: 'Круговая для начала: 6 станций × 2', p: 10, i: 'sun',
    ...circles([
      'Приседания', 'Отжимания от стены', 'Выпады назад', 'Ягодичный мостик', 'Марш на месте', 'Планка на локтях',
    ], 30, 30, 2, 60),
  },
  'circuit-full-body': {
    n: 'Круговая на всё тело: 8 станций × 3', p: 10, i: 'activity',
    ...circles([
      'Приседания', 'Отжимания', 'Выпады попеременно', '«Супермен» лёжа на животе',
      'Ягодичный мостик', 'Обратные отжимания от стула', 'Альпинист', 'Планка на локтях',
    ], 40, 20, 3, 90),
  },
  'circuit-strength': {
    n: 'Силовая круговая: 5 станций × 4', p: 10, i: 'flame',
    ...circles([
      'Болгарские выпады', 'Отжимания', 'Приседания с паузой внизу', 'Обратные отжимания от стула', 'Боковая планка',
    ], 45, 15, 4, 90),
  },

  // --- hiit-tajmer.html ----------------------------------------------------
  'hiit-start': {
    n: 'HIIT для начала: 30/30 × 2', p: 10, i: 'heart',
    ...circles([
      'Бег на месте', 'Приседания', 'Выпады назад', 'Прыжки «звёздочка»', 'Альпинист', 'Планка на локтях',
    ], 30, 30, 2, 60),
  },
  'hiit-classic': {
    n: 'HIIT 40/20 × 3', p: 10, i: 'zap',
    ...circles(['Прыжки «звёздочка»', 'Приседания с прыжком', 'Альпинист', 'Бёрпи'], 40, 20, 3, 60),
  },
  'hiit-pyramid': {
    n: 'HIIT-пирамида 20–30–40 × 3', p: 10, i: 'trophy',
    e: endNow([
      ['Бёрпи', 20, 10], ['Приседания с прыжком', 30, 15], ['Альпинист', 40, 20],
      ['Конькобежец', 30, 15], ['Прыжки «звёздочка»', 20, 10],
    ]),
    s: 3, sr: 60,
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
    ...circles([
      'Прыжки «звёздочка»', 'Приседания', 'Отжимания с колен', 'Альпинист',
      'Выпады попеременно', 'Планка на локтях', 'Бег на месте с высоким подниманием колен', 'Ягодичный мостик',
    ], 40, 20, 2, 60),
  },
  'home-advanced': {
    n: 'Дома: продвинутый 45/15, 2 круга', p: 10, i: 'target',
    ...circles([
      'Бёрпи', 'Приседания с прыжком', 'Отжимания', 'Альпинист',
      'Выпады с прыжком', 'Планка с касанием плеч', 'Конькобежец', 'Скручивания «велосипед»',
    ], 45, 15, 2, 60),
  },
};

export function encode(w) {
  const json = JSON.stringify({ v: 1, n: w.n, p: w.p, e: w.e, md: 0, mm: [0, 0, 0], i: w.i,
    ...(w.s > 1 ? { s: w.s, sr: w.sr } : {}) });
  return Buffer.from(json, 'utf8').toString('base64url');
}
export const linkFor = (id) => `${BASE}?w=${encode(WORKOUTS[id])}`;
/** Как workoutTotalSec() в app.js: между подходами вместо отдыха последнего упражнения — sr. */
export const totalSec = (id) => {
  const { p, e, s = 1, sr = 0 } = WORKOUTS[id];
  const one = e.reduce((sum, [, w, r]) => sum + w + r, 0);
  return p + one * s + (s - 1) * (sr - e[e.length - 1][2]);
};

export const CONTENT_PAGES = ['hiit-tajmer.html', 'tabata-tajmer.html', 'intervalnaja-trenirovka-doma.html',
  'tajmer-dlja-boksa.html', 'krugovaja-trenirovka.html'];
/** Где ещё стоят кнопки data-workout: блок «Готовые программы» в приложении. */
export const LINK_PAGES = [...CONTENT_PAGES, 'index.html'];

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
    for (const page of LINK_PAGES) {
      const p = join(ROOT, page);
      const { out, count } = rewrite(readFileSync(p, 'utf8'));
      writeFileSync(p, out);
      console.log(`${page}: ссылок обновлено — ${count}`);
    }
  } else {
    for (const id of Object.keys(WORKOUTS)) {
      const s = totalSec(id);
      console.log(`${id.padEnd(18)} ${WORKOUTS[id].e.length} упр.${WORKOUTS[id].s > 1 ? ` × ${WORKOUTS[id].s}` : ""}, ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}, ${linkFor(id).length} симв.`);
    }
  }
}
