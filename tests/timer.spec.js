import { test, expect } from '@playwright/test';
import { openApp, openTimer, startTimer, history, phase } from './helpers.js';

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
