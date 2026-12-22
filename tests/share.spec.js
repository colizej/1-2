import { test, expect } from '@playwright/test';
import { openApp, WORKOUT } from './helpers.js';

// Тот же формат, что encodeShare() в app.js — чтобы собирать ссылки в тесте
function encode(data) {
  return Buffer.from(JSON.stringify(data), 'utf8').toString('base64url');
}
const SHARED = {
  v: 1, n: 'От тренера', p: 5,
  e: [['Бёрпи', 40, 20], ['Планка', 60, 0]],
  md: 0, mm: [0, 1, 0], i: 'flame',
};

test.describe('ссылка на тренировку', () => {
  test('encodeShare → decodeShare восстанавливает тренировку', async ({ page }) => {
    await openApp(page, { fakeClock: false });
    const back = await page.evaluate((w) => decodeShare(encodeShare(w)), WORKOUT);
    expect(back.name).toBe(WORKOUT.name);
    expect(back.prepTime).toBe(WORKOUT.prepTime);
    expect(back.musicDisabled).toBe(true);
    expect(back.exercises.map(e => [e.name, e.duration, e.rest]))
      .toEqual(WORKOUT.exercises.map(e => [e.name, e.duration, e.rest]));
    const url = await page.evaluate((w) => buildShareUrl(w), WORKOUT);
    expect(url).toMatch(/^https:\/\/odin-dva\.ru\/\?w=[A-Za-z0-9_-]+$/);
  });

  test('подходы переживают ссылку, а ссылка без подходов не меняется', async ({ page }) => {
    await openApp(page, { fakeClock: false });
    const r = await page.evaluate((w) => {
      const plain = JSON.parse(atob(encodeShare(w).replace(/-/g, '+').replace(/_/g, '/')));
      const back = decodeShare(encodeShare({ ...w, sets: 3, setRest: 45 }));
      return { hasS: 's' in plain, sets: back.sets, setRest: back.setRest, oneSet: decodeShare(encodeShare(w)).sets };
    }, WORKOUT);
    expect(r).toEqual({ hasS: false, sets: 3, setRest: 45, oneSet: 1 });
  });

  test('открытие /?w= предлагает добавить тренировку и чистит адрес', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('odindva_consent', 'no');
      localStorage.setItem('tagline-seen', '1');
    });
    await page.goto('/?w=' + encode(SHARED));
    await expect(page.locator('#confirm-msg')).toContainText('Добавить тренировку «От тренера»?');
    await expect(page.locator('#confirm-msg')).toContainText('2 упражнения · 2 мин');
    await expect(page.locator('#confirm-ok')).toHaveText('Добавить');
    expect(page.url()).not.toContain('w=');

    await page.click('#confirm-ok');
    // После добавления сразу открывается сама тренировка — осталось нажать «Начать»
    await expect(page.locator('#screen-detail')).toHaveClass(/active/);
    await expect(page.locator('#detail-title')).toHaveText('От тренера');
    await expect(page.locator('.workout-card-name')).toHaveText('От тренера');
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('odindva_workouts'))[0]);
    expect(saved.exercises).toHaveLength(2);
    expect(saved.musicMutedRest).toBe(true);
    expect(saved.musicName).toBeNull();

    // Перезагрузка не предлагает снова
    await page.reload();
    await expect(page.locator('#confirm-overlay')).toBeHidden();
    await expect(page.locator('.workout-card')).toHaveCount(1);
  });

  test('повторное открытие той же ссылки не создаёт копию', async ({ page }) => {
    await page.addInitScript(() => { localStorage.setItem('odindva_consent', 'no'); localStorage.setItem('tagline-seen', '1'); });
    await page.goto('/?w=' + encode(SHARED));
    await page.click('#confirm-ok');
    await expect(page.locator('#screen-detail')).toHaveClass(/active/);

    await page.goto('/?w=' + encode(SHARED));
    await expect(page.locator('#screen-detail')).toHaveClass(/active/);
    await expect(page.locator('#detail-title')).toHaveText('От тренера');
    await expect(page.locator('#confirm-overlay')).toBeHidden();
    await expect(page.locator('#toast')).toContainText('уже в списке');
    const all = await page.evaluate(() => JSON.parse(localStorage.getItem('odindva_workouts')));
    expect(all).toHaveLength(1);

    // Другая тренировка с тем же названием — уже не копия
    await page.goto('/?w=' + encode({ ...SHARED, e: [['Бёрпи', 30, 30]] }));
    await expect(page.locator('#confirm-ok')).toHaveText('Добавить');
  });

  test('«Отмена» ничего не добавляет', async ({ page }) => {
    await page.addInitScript(() => { localStorage.setItem('odindva_consent', 'no'); localStorage.setItem('tagline-seen', '1'); });
    await page.goto('/?w=' + encode(SHARED));
    await page.click('#confirm-cancel');
    await expect(page.locator('.workout-card')).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem('odindva_workouts'))).toBeNull();
  });

  test('битая и вредоносная ссылка', async ({ page }) => {
    await page.addInitScript(() => { localStorage.setItem('odindva_consent', 'no'); localStorage.setItem('tagline-seen', '1'); });
    await page.goto('/?w=%%%not-base64');
    await expect(page.locator('#confirm-msg')).toContainText('повреждена');
    await page.click('#confirm-ok');

    const evil = { v: 1, n: '<img src=x onerror="window.__pwned=1">', p: 'x',
      e: [['<b>a</b>', 99999, -1]], i: 'nope' };
    await page.goto('/?w=' + encode(evil));
    await expect(page.locator('#confirm-ok')).toHaveText('Добавить');
    await page.click('#confirm-ok');
    await expect(page.locator('.workout-card-name')).toHaveText('<img src=x onerror="window.__pwned=1">');
    await page.waitForTimeout(200);
    expect(await page.evaluate(() => window.__pwned)).toBeUndefined();
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('odindva_workouts'))[0]);
    expect(saved.exercises[0]).toMatchObject({ duration: 1200, rest: 0 });
    expect(saved.prepTime).toBe(3);
  });

  test('кнопка «Поделиться ссылкой» зовёт navigator.share с рабочей ссылкой', async ({ page }) => {
    await page.addInitScript(() => {
      window.__shared = null;
      navigator.share = async (data) => { window.__shared = data; };
    });
    await openApp(page, { fakeClock: false });
    await page.locator('.workout-card').first().click();
    await page.click('#btn-detail-gear');
    await page.click('#sheet-share');
    await expect.poll(() => page.evaluate(() => window.__shared && window.__shared.url)).toMatch(/\?w=/);
    const shared = await page.evaluate(() => window.__shared);
    expect(shared.title).toContain(WORKOUT.name);
    const w = shared.url.split('?w=')[1];
    const decoded = JSON.parse(Buffer.from(w, 'base64url').toString('utf8'));
    expect(decoded.n).toBe(WORKOUT.name);
    expect(decoded.e).toHaveLength(2);
  });
});
