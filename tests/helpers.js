// Общее для тестов: тренировка-заготовка и загрузка страницы с ней в localStorage.
export const WORKOUT = {
  id: 1700000000000,
  name: 'Тестовая',
  exercises: [
    { id: 1, name: 'Приседания', duration: 5, rest: 0 },
    { id: 2, name: 'Отжимания', duration: 5, rest: 5 },
  ],
  intervals: 2,
  work: 5,
  rest: 5,
  prepTime: 3,
  musicDisabled: true,   // музыка в тестах не нужна — без неё не тянется демо
  icon: 'zap',
  createdAt: '2026-01-01T00:00:00.000Z',
};

/**
 * Открыть приложение с заданными тренировками и уже данным ответом на баннер
 * аналитики (отклонено — чтобы счётчики не грузились). С fakeClock время в
 * странице идёт только через page.clock.runFor().
 */
export async function openApp(page, { workouts = [WORKOUT], fakeClock = true } = {}) {
  // Ошибки страницы — в вывод теста: без этого упавший init() виден только как
  // «элемент не найден» через 30 секунд
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log(`[console.${m.type()}]`, m.text()); });
  await page.addInitScript((data) => {
    localStorage.setItem('odindva_workouts', JSON.stringify(data.workouts));
    localStorage.setItem('odindva_consent', 'no');
    localStorage.setItem('tagline-seen', '1');
    localStorage.setItem('odindva_install_dismissed', '1');
  }, { workouts });
  if (fakeClock) await page.clock.install({ time: new Date('2026-12-22T10:00:00') });
  await page.goto('/');
  await page.waitForSelector('#screen-home.active');
  // Часы стоят: секунды таймера идут только через page.clock.runFor(). Иначе
  // реальное время прогона смешивается с перемоткой и тесты плавают.
  if (fakeClock) await page.clock.pauseAt(new Date('2026-12-22T10:00:10'));
}

/** Открыть меню «+» и дождаться конца анимации шторки. */
export async function openPlusSheet(page) {
  await page.click('#btn-open-create');
  await page.locator('#settings-sheet').waitFor({ state: 'visible' });
  await page.waitForFunction(() => {
    const el = document.getElementById('settings-sheet');
    const t = getComputedStyle(el).transform;
    return el.classList.contains('sheet-open') && (t === 'none' || t === 'matrix(1, 0, 0, 1, 0, 0)');
  });
}

/** Выбрать файл для импорта через меню «+». */
export async function importFile(page, name, content) {
  await openPlusSheet(page);
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.click('#settings-import'),
  ]);
  await chooser.setFiles({ name, mimeType: 'application/json', buffer: Buffer.from(content) });
}

/** Из главной — в детали первой тренировки — на экран таймера. */
export async function openTimer(page) {
  await page.locator('.workout-card').first().click();
  await page.waitForSelector('#screen-detail.active');
  await page.click('#btn-start-workout');
  await page.waitForSelector('#screen-timer.active');
}

/** Тап по кругу и дождаться, что пошла подготовка. */
export async function startTimer(page) {
  await page.click('#circle-tap');
  await page.waitForSelector('#prep-overlay', { state: 'visible' });
}

export const history = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('odindva_history') || '[]'));
export const phase = (page) => page.evaluate(() => timer.phase);
