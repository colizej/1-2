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

  test('готовые программы: карточка добавляет тренировку на месте, повторно — открывает её', async ({ page }) => {
    await openApp(page, { workouts: [], fakeClock: false });
    const card = page.locator('a.program-card[data-workout="hiit-classic"]');
    await expect(card.locator('.prog-name')).toHaveText('HIIT 40/20 × 3');
    await expect(card.locator('.prog-meta')).toHaveText('4 упр. × 3 · 13 мин');
    await expect(card).not.toHaveClass(/added/);

    await card.click();
    await expect(page.locator('#confirm-msg')).toContainText('«HIIT 40/20 × 3»');
    await page.click('#confirm-ok');
    await expect(page.locator('#screen-detail')).toHaveClass(/active/);
    expect(page.url()).not.toContain('w=');                 // без перехода по ссылке
    await page.click('#btn-back-detail');
    await expect(card).toHaveClass(/added/);
    // Карточки тренировок — над блоком программ
    const order = await page.evaluate(() => [...document.getElementById('workouts-list').children]
      .filter(el => el.offsetParent).map(el => el.className.split(' ')[0]));
    expect(order.indexOf('workout-card')).toBeLessThan(order.indexOf('programs-section'));

    await card.click();
    await expect(page.locator('#screen-detail')).toHaveClass(/active/);
    await expect(page.locator('#confirm-overlay')).toBeHidden();
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('odindva_workouts')).length)).toBe(1);
  });

  test('удаление тренировки: предупреждает, что история остаётся; историю можно стереть целиком', async ({ page }) => {
    await page.addInitScript((id) => {
      const h = [1, 2].map(i => ({ id: i, workoutId: id, workoutName: 'Тестовая', icon: 'zap', rounds: 2, exercises: 2,
        totalTime: 20, log: [], date: `2026-12-2${i}T10:00:00Z` }));
      localStorage.setItem('odindva_history', JSON.stringify(h));
    }, WORKOUT.id);
    await openApp(page, { fakeClock: false });
    await page.locator('.workout-card').first().click();
    await page.click('#btn-detail-gear');
    await page.click('#sheet-delete');
    await expect(page.locator('#confirm-msg')).toContainText('История (2 сессии) останется в «Прогрессе»');
    await page.click('#confirm-ok');
    await expect(page.locator('.workout-card')).toHaveCount(0);
    await expect(page.locator('.progress-card')).toHaveCount(1);

    await page.locator('.progress-card').click();
    await page.click('#btn-pdet-clear');
    await expect(page.locator('#confirm-msg')).toContainText('Удалить всю историю «Тестовая»?');
    await page.click('#confirm-ok');
    await expect(page.locator('#screen-home')).toHaveClass(/active/);
    await expect(page.locator('.progress-card')).toHaveCount(0);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('odindva_history')))).toEqual([]);
  });

  test('«Изменить» на экране тренировки открывает редактор, «Назад» возвращает в детали', async ({ page }) => {
    await openApp(page, { fakeClock: false });
    await page.locator('.workout-card').first().click();
    await page.click('#btn-detail-edit');
    await expect(page.locator('#screen-create')).toHaveClass(/active/);
    await expect(page.locator('#workout-name')).toHaveValue(WORKOUT.name);
    await expect(page.locator('.exercise-item')).toHaveCount(2);
    await page.click('#btn-back-create');
    await expect(page.locator('#screen-detail')).toHaveClass(/active/);
  });

  test('шторка «О приложении»: из футера и из карточки «Все программы», закрывается', async ({ page }) => {
    await openApp(page, { fakeClock: false });
    await expect(page.locator('#about-sheet')).toBeHidden();
    await page.click('#btn-about');
    await expect(page.locator('#about-sheet')).toHaveClass(/sheet-open/);
    for (const href of ['/hiit-tajmer.html', '/tabata-tajmer.html', '/intervalnaja-trenirovka-doma.html',
      '/intervalnyj-tajmer.html', '/privacy.html', '/terms.html']) {
      await expect(page.locator(`#about-sheet a[href="${href}"]`)).toBeVisible();
    }
    await page.keyboard.press('Escape');
    await expect(page.locator('#about-overlay')).toBeHidden();

    await page.locator('#btn-programs-more').scrollIntoViewIfNeeded();
    await page.click('#btn-programs-more');
    await expect(page.locator('#about-sheet')).toHaveClass(/sheet-open/);
    await page.click('#about-close');
    await expect(page.locator('#about-overlay')).toBeHidden();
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
