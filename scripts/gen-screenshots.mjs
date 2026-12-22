#!/usr/bin/env node
// Скриншоты для manifest.json → icons/screenshots/. Chrome показывает их в
// расширенном окне установки PWA (вместо голой кнопки «Установить»).
//
//   node scripts/gen-screenshots.mjs     # нужен Playwright: npm ci && npx playwright install chromium
//
// Данные — готовые программы из content-workouts.mjs и выдуманная история за две
// недели; часы в странице остановлены, поэтому кадры каждый раз одинаковые.
// Требования Chrome: от 320 до 3840 px по стороне, соотношение не больше 2.3 : 1,
// narrow — для телефона, wide — для компьютера.
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { WORKOUTS } from './content-workouts.mjs';

const ROOT = resolve(dirname(new URL(import.meta.url).pathname), '..');
const OUT = join(ROOT, 'icons', 'screenshots');
const PORT = 8124;
const BASE = `http://127.0.0.1:${PORT}`;
const NOW = new Date('2026-12-22T09:30:00');

const toWorkout = (key, i) => {
  const w = WORKOUTS[key];
  return {
    id: 1766000000000 + i, name: w.n, icon: w.i, prepTime: w.p,
    exercises: w.e.map(([name, duration, rest], j) => ({ id: j + 1, name, duration, rest })),
    intervals: w.e.length, work: w.e[0][1], rest: w.e[0][2],
    sets: w.s || 1, setRest: w.sr ?? 60,
    musicDisabled: true, createdAt: '2026-12-01T10:00:00.000Z',
  };
};
const workouts = ['hiit-classic', 'tabata-squats', 'home-beginner', 'hiit-pyramid'].map(toWorkout);

// Две недели тренировок через день: разные программы, утро и вечер
const history = [];
for (let d = 1; d <= 13; d += 2) {
  const w = workouts[(d >> 1) % workouts.length];
  const date = new Date(NOW); date.setDate(date.getDate() - d); date.setHours(d % 4 ? 8 : 19, 10);
  const total = w.exercises.length * w.sets;
  history.push({
    id: date.getTime(), workoutId: w.id, workoutName: w.name, icon: w.icon,
    rounds: total, exercises: total, totalTime: 600 + d * 17, log: [], date: date.toISOString(),
  });
}

const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
await new Promise(r => setTimeout(r, 800));
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const shots = [];
async function shot(page, name) {
  const path = join(OUT, `${name}.jpg`);
  await page.screenshot({ path, type: 'jpeg', quality: 82 });
  shots.push(path);
}

try {
  // --- телефон ---------------------------------------------------------------
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  page.on('pageerror', e => console.error('pageerror:', e.message));
  await page.addInitScript(({ workouts, history }) => {
    localStorage.setItem('odindva_workouts', JSON.stringify(workouts));
    localStorage.setItem('odindva_history', JSON.stringify(history));
    localStorage.setItem('odindva_consent', 'no');
    localStorage.setItem('tagline-seen', '1');
    localStorage.setItem('odindva_install_dismissed', '1');
  }, { workouts, history });
  await page.clock.install({ time: NOW });
  await page.goto(BASE + '/');
  await page.waitForSelector('#screen-home.active');
  await page.clock.pauseAt(new Date(NOW.getTime() + 5_000));
  await page.waitForTimeout(800);
  await shot(page, 'narrow-1-home');

  await page.locator('.workout-card').first().click();
  await page.waitForSelector('#screen-detail.active');
  await page.waitForTimeout(500);
  await shot(page, 'narrow-2-detail');

  await page.click('#btn-start-workout');
  await page.waitForSelector('#screen-timer.active');
  await page.click('#circle-tap');
  await page.waitForSelector('#prep-overlay', { state: 'visible' });
  await page.clock.runFor(10_000 + 14_000);      // подготовка + 14 с первого упражнения
  await page.evaluate(() => document.getElementById('circle-tap').classList.remove('hint'));
  await page.waitForTimeout(400);
  await shot(page, 'narrow-3-timer');

  await page.evaluate(() => { abortWorkout(); goHome(); openCreateScreen(); });
  await page.fill('#workout-name', 'Утренняя зарядка');
  for (const name of ['Бег на месте', 'Приседания', 'Отжимания']) {
    await page.click('#btn-add-exercise');
    await page.locator('.exercise-input').last().fill(name);
  }
  await page.click('[data-target="sets"][data-dir="1"]');
  await page.click('[data-target="sets"][data-dir="1"]');
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  await page.clock.runFor(3_000);                  // тост «Упражнение добавлено» уходит
  await page.waitForTimeout(600);
  await shot(page, 'narrow-4-create');
  await ctx.close();

  // --- компьютер -------------------------------------------------------------
  const wide = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  const wp = await wide.newPage();
  await wp.addInitScript(({ workouts, history }) => {
    localStorage.setItem('odindva_workouts', JSON.stringify(workouts));
    localStorage.setItem('odindva_history', JSON.stringify(history));
    localStorage.setItem('odindva_consent', 'no');
    localStorage.setItem('tagline-seen', '1');
    localStorage.setItem('odindva_install_dismissed', '1');
  }, { workouts, history });
  await wp.clock.install({ time: NOW });
  await wp.goto(BASE + '/');
  await wp.waitForSelector('#screen-home.active');
  await wp.waitForTimeout(800);
  await shot(wp, 'wide-1-home');
  await wide.close();
} finally {
  await browser.close();
  server.kill();
}
console.log(shots.map(p => p.replace(ROOT + '/', '')).join('\n'));
