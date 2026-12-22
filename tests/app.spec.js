import { test, expect } from '@playwright/test';
import { openApp, openTimer, importFile, WORKOUT } from './helpers.js';

test.describe('навигация и данные', () => {
  test('системная «Назад» ведёт на предыдущий экран, а не из приложения', async ({ page }) => {
    await openApp(page, { fakeClock: false });
    await page.locator('.workout-card').first().click();
    await expect(page.locator('#screen-detail')).toHaveClass(/active/);

    await page.goBack();
    await expect(page.locator('#screen-home')).toHaveClass(/active/);
    expect(page.url()).toMatch(/\/$/);

    // Назад из редактора при редактировании — в детали, потом на главную
    await page.locator('.workout-card').first().click();
    await page.click('#btn-detail-gear');
    await page.click('#sheet-edit');
    await expect(page.locator('#screen-create')).toHaveClass(/active/);
    await page.goBack();
    await expect(page.locator('#screen-detail')).toHaveClass(/active/);
    await page.goBack();
    await expect(page.locator('#screen-home')).toHaveClass(/active/);
  });

  test('«Назад» во время тренировки останавливает её', async ({ page }) => {
    await openApp(page, { fakeClock: false });
    await openTimer(page);
    await page.click('#circle-tap');
    await page.waitForSelector('#prep-overlay', { state: 'visible' });
    await page.goBack();
    await expect(page.locator('#screen-home')).toHaveClass(/active/);
    expect(await page.evaluate(() => timer.phase)).toBe('idle');
  });

  test('импорт: разметка в полях не исполняется, числа приводятся к норме', async ({ page }) => {
    await openApp(page, { workouts: [], fakeClock: false });
    const evil = {
      version: 1,
      workouts: [{
        id: 'evil-1',
        name: '<b>Чужая</b>',
        intervals: '<img src=x onerror="window.__pwned=1">',
        exercises: [
          { id: 1, name: '<img src=x onerror="window.__pwned=2">', duration: '999999', rest: -5 },
          { id: 2, name: 'Нормальное', duration: 20, rest: 10 },
        ],
        musicName: 'чужой-трек.mp3',
        prepTime: 'abc',
      }],
    };
    await importFile(page, 'evil.json', JSON.stringify(evil));

    await expect(page.locator('#toast')).toContainText('Добавлено: 1 тренировка');
    await expect(page.locator('.workout-card')).toHaveCount(1);
    await expect(page.locator('.workout-card-name')).toHaveText('<b>Чужая</b>');
    await expect(page.locator('.workout-card-meta')).toContainText('2 упражнения');
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => window.__pwned)).toBeUndefined();

    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('odindva_workouts'))[0]);
    expect(saved.intervals).toBe(2);
    expect(saved.exercises[0].duration).toBe(1200);
    expect(saved.exercises[0].rest).toBe(0);
    expect(saved.prepTime).toBe(3);
    expect(saved.musicName).toBeNull();
  });

  test('битый файл импорта даёт понятную ошибку, а не диалог удаления', async ({ page }) => {
    await openApp(page, { fakeClock: false });
    await expect(page.locator('.workout-card')).toHaveCount(1);
    await importFile(page, 'x.json', '{"nope":1}');
    await expect(page.locator('#confirm-msg')).toContainText('Не удалось импортировать');
    await expect(page.locator('#confirm-ok')).toHaveText('Понятно');
    await expect(page.locator('#confirm-cancel')).toBeHidden();
    await page.click('#confirm-ok');
    await expect(page.locator('#confirm-overlay')).toBeHidden();
    await expect(page.locator('.workout-card')).toHaveCount(1);
  });

  test('создание тренировки: удалённое упражнение не попадает в сохранённую', async ({ page }) => {
    await openApp(page, { workouts: [], fakeClock: false });
    await page.click('#btn-open-create');
    await page.click('#settings-new-workout');
    await page.fill('#workout-name', 'Новая');
    await page.click('#btn-add-exercise');
    await page.click('#btn-add-exercise');
    await page.click('#btn-add-exercise');
    await page.locator('.exercise-input').nth(1).fill('Лишнее');
    await page.locator('.btn-del-exercise').nth(1).click();
    await page.click('#btn-save-workout');       // сразу, не дожидаясь анимации
    await expect(page.locator('#screen-home')).toHaveClass(/active/);
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('odindva_workouts'))[0]);
    expect(saved.exercises).toHaveLength(2);
    expect(saved.exercises.map(e => e.name)).not.toContain('Лишнее');
    await expect(page.locator('.workout-card-meta')).toContainText('2 упражнения');
  });

  test('создание тренировки с подходами: степперы и сохранение', async ({ page }) => {
    await openApp(page, { workouts: [], fakeClock: false });
    await page.click('#btn-open-create');
    await page.click('#settings-new-workout');
    await page.fill('#workout-name', 'Круги');
    await page.click('#btn-add-exercise');
    await expect(page.locator('#row-setRest')).toBeHidden();
    await page.click('[data-target="sets"][data-dir="1"]');
    await page.click('[data-target="sets"][data-dir="1"]');
    await expect(page.locator('#val-sets')).toHaveText('3');
    await expect(page.locator('#row-setRest')).toBeVisible();
    await page.click('[data-target="setRest"][data-dir="-1"]');
    await expect(page.locator('#val-setRest')).toHaveText('0:45');
    await page.click('#btn-save-workout');
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('odindva_workouts'))[0]);
    expect(saved).toMatchObject({ name: 'Круги', sets: 3, setRest: 45 });

    // Редактирование подхватывает подходы
    await page.locator('.workout-card').first().click();
    await page.click('#btn-detail-gear');
    await page.click('#sheet-edit');
    await expect(page.locator('#val-sets')).toHaveText('3');
    await expect(page.locator('#val-setRest')).toHaveText('0:45');
  });

  test('баннер согласия: без ответа счётчики не грузятся, после «Принять» — грузятся', async ({ page }) => {
    const requests = [];
    await page.route(/mc\.yandex\.ru|googletagmanager\.com/, (route) => {
      requests.push(route.request().url());
      route.fulfill({ status: 200, contentType: 'application/javascript', body: '' });
    });
    await page.addInitScript((w) => {
      localStorage.setItem('odindva_workouts', JSON.stringify(w));
      localStorage.setItem('tagline-seen', '1');
    }, [WORKOUT]);
    await page.goto('/');
    await expect(page.locator('#odindva-consent')).toBeVisible();
    await page.waitForTimeout(300);
    expect(requests).toHaveLength(0);

    await page.click('#odindva-consent .yes');
    await expect(page.locator('#odindva-consent')).toHaveCount(0);
    await expect.poll(() => requests.length).toBeGreaterThan(0);
    expect(await page.evaluate(() => localStorage.getItem('odindva_consent'))).toBe('yes');
  });

  test('склонения в карточках', async ({ page }) => {
    const one = { ...WORKOUT, id: 1, name: 'Одно', exercises: [WORKOUT.exercises[0]] };
    const five = { ...WORKOUT, id: 2, name: 'Пять', exercises: Array.from({ length: 5 }, (_, i) => ({ id: i + 1, name: 'x', duration: 5, rest: 0 })) };
    await openApp(page, { workouts: [one, five], fakeClock: false });
    await expect(page.locator('.workout-card-meta').nth(0)).toContainText('1 упражнение');
    await expect(page.locator('.workout-card-meta').nth(1)).toContainText('5 упражнений');
  });
});
