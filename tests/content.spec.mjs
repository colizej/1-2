import { test, expect } from '@playwright/test';
import { WORKOUTS, CONTENT_PAGES } from '../scripts/content-workouts.mjs';

// Каждая кнопка «Открыть в таймере» на контентных страницах должна открывать
// таймер с той самой программой. Ссылки ведут на боевой домен — в тесте
// подменяем его на локальный сервер.
for (const pagePath of CONTENT_PAGES) {
  test(`${pagePath}: кнопки «Открыть в таймере» добавляют свои программы`, async ({ page }) => {
    page.on('pageerror', (e) => console.log('[pageerror]', e.message));
    await page.addInitScript(() => {
      localStorage.setItem('odindva_consent', 'no');
      localStorage.setItem('tagline-seen', '1');
      localStorage.setItem('odindva_install_dismissed', '1');
    });
    await page.goto('/' + pagePath);
    const links = await page.$$eval('a[data-workout]', (as) => as.map(a => ({ id: a.dataset.workout, href: a.getAttribute('href') })));
    expect(links.length).toBeGreaterThan(0);

    const ids = [...new Set(links.map(l => l.id))];
    for (const id of ids) {
      const { href } = links.find(l => l.id === id);
      expect(href.startsWith('https://odin-dva.ru/?w=')).toBe(true);
      await page.goto(href.replace('https://odin-dva.ru/', '/'));
      await expect(page.locator('#confirm-msg')).toContainText(`«${WORKOUTS[id].n}»`);
      await page.click('#confirm-ok');
      await expect(page.locator('#screen-detail')).toHaveClass(/active/);
      await expect(page.locator('#detail-exercises .detail-exercise-row')).toHaveCount(WORKOUTS[id].e.length);
    }
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('odindva_workouts')));
    expect(saved.map(w => w.name).sort()).toEqual(ids.map(id => WORKOUTS[id].n).sort());
  });
}
