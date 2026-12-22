import { test, expect } from '@playwright/test';
import { openApp, openTimer, startTimer, history, phase, WORKOUT } from './helpers.js';

test.describe('таймер', () => {
  test('стоп во время подготовки действительно останавливает тренировку', async ({ page }) => {
    await openApp(page);
    await openTimer(page);
    await startTimer(page);
    expect(await phase(page)).toBe('prep');

    await page.click('#btn-stop-timer');
    await expect(page.locator('#screen-home')).toHaveClass(/active/);
    expect(await phase(page)).toBe('idle');

    // Раньше отсчёт подготовки жил на своём интервале и через 3 секунды
    // невидимо запускал тренировку — с музыкой, бипами и записью в историю.
    await page.clock.runFor(60_000);
    expect(await phase(page)).toBe('idle');
    await expect(page.locator('#screen-results')).not.toHaveClass(/active/);
    expect(await history(page)).toHaveLength(0);
  });

  test('пауза во время подготовки держит отсчёт', async ({ page }) => {
    await openApp(page);
    await openTimer(page);
    await startTimer(page);

    await page.clock.runFor(1_000);
    await expect(page.locator('#prep-count')).toHaveText('2');

    await page.click('#prep-overlay');            // пауза
    await page.clock.runFor(5_000);
    await expect(page.locator('#prep-count')).toHaveText('2');
    expect(await phase(page)).toBe('prep');

    await page.click('#prep-overlay');            // продолжить
    await page.clock.runFor(1_000);
    await expect(page.locator('#prep-count')).toHaveText('1');
  });

  test('двойной тап на старте не запускает две подготовки', async ({ page }) => {
    await openApp(page);
    await openTimer(page);
    // Два тапа подряд в одном кадре — так делает палец; page.click() так не умеет:
    // он дождётся, пока круг снова станет кликабельным, то есть конца подготовки
    await page.evaluate(() => {
      const c = document.getElementById('circle-tap');
      c.click(); c.click();
    });
    await page.waitForSelector('#prep-overlay', { state: 'visible' });
    await page.clock.runFor(3_500);
    expect(await phase(page)).toBe('work');
    expect(await page.evaluate(() => timer.log.length)).toBe(1);
  });

  test('полный прогон: подготовка → работа → отдых → результаты, одна запись в истории', async ({ page }) => {
    await openApp(page);
    await openTimer(page);
    await startTimer(page);
    // 3 с подготовка + 5 работа + 0 отдых + 5 работа + 5 отдых = 18 с
    await page.clock.runFor(19_000);
    await expect(page.locator('#screen-results')).toHaveClass(/active/);
    await expect(page.locator('#res-exercises')).toHaveText('2');
    const h = await history(page);
    expect(h).toHaveLength(1);
    expect(h[0].workoutId).toBe(1700000000000);

    await page.click('#btn-results-home');
    await expect(page.locator('#screen-home')).toHaveClass(/active/);
    await expect(page.locator('.progress-header-stats')).toContainText('1 сессия');
  });

  test('«Повторить» на результатах запускает ту же тренировку заново', async ({ page }) => {
    await openApp(page);
    await openTimer(page);
    await startTimer(page);
    await page.clock.runFor(19_000);
    await expect(page.locator('#screen-results')).toHaveClass(/active/);

    await page.click('#btn-results-repeat');
    await expect(page.locator('#screen-timer')).toHaveClass(/active/);
    await expect(page.locator('#timer-round-label')).toHaveText('Упражнение 1/2');
    expect(await phase(page)).toBe('idle');

    await startTimer(page);
    await page.clock.runFor(19_000);
    await expect(page.locator('#screen-results')).toHaveClass(/active/);
    expect(await history(page)).toHaveLength(2);

    // «Назад» с результатов повтора — на главную, а не в старые результаты
    await page.goBack();
    await expect(page.locator('#screen-home')).toHaveClass(/active/);
  });

  test('подходы: список проходится N раз, между подходами — свой отдых', async ({ page }) => {
    // 2 подхода, между ними 8 с вместо отдыха последнего упражнения (5 с).
    // 3 подготовка + [5 + 0 + 5 + 8] + [5 + 0 + 5 + 5] = 36 с
    await openApp(page, { workouts: [{ ...WORKOUT, sets: 2, setRest: 8 }] });
    await expect(page.locator('.workout-card-meta')).toContainText('2 упражнения × 2');
    await openTimer(page);
    await expect(page.locator('#detail-total-row')).toHaveCount(1);
    await expect(page.locator('#timer-round-label')).toHaveText('Подход 1/2 · 1/2');
    await startTimer(page);

    await page.clock.runFor(3_000 + 10_000 + 1_000);       // второе упражнение доделано
    expect(await phase(page)).toBe('rest');
    await expect(page.locator('#exercise-name')).toHaveText('Дальше подход 2/2');
    await page.clock.runFor(5_000);                         // 5 с отдыха — ещё отдых (всего 8)
    expect(await phase(page)).toBe('rest');
    await page.clock.runFor(3_000);
    expect(await phase(page)).toBe('work');
    await expect(page.locator('#timer-round-label')).toHaveText('Подход 2/2 · 1/2');

    await page.clock.runFor(16_000);
    await expect(page.locator('#screen-results')).toHaveClass(/active/);
    await expect(page.locator('#res-exercises')).toHaveText('4');
    await expect(page.locator('#results-log')).toContainText('Подход 2 · Упражнение 2 · Отжимания');
    await expect(page.locator('#results-log')).toContainText('Отдых между подходами');
    const h = await history(page);
    expect(h).toHaveLength(1);
    expect(h[0].totalTime).toBe(33);   // без подготовки
  });

  test('пропуск фаз подряд доводит до результатов без зависаний', async ({ page }) => {
    await openApp(page);
    await openTimer(page);
    await startTimer(page);
    await page.clock.runFor(3_500);
    expect(await phase(page)).toBe('work');
    for (let i = 0; i < 3; i++) {
      await page.evaluate(() => document.getElementById('btn-skip-phase').click());
    }
    await expect(page.locator('#screen-results')).toHaveClass(/active/);
    expect(await history(page)).toHaveLength(1);
  });
});
