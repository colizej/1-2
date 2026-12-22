// Браузерные тесты таймера. Сайт статический, поэтому поднимаем обычный
// python http.server — тот же, что и в `make dev`.
// Запуск: npm test (нужно один раз: npm ci && npx playwright install chromium)
import { defineConfig, devices } from '@playwright/test';

const PORT = 8123;

export default defineConfig({
  testDir: './tests',
  timeout: 30_000,
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: 'retain-on-failure',
    // Таймер играет бипы через Web Audio: без этого флага AudioContext в headless
    // может остаться suspended и старт по тапу не произойдёт.
    launchOptions: { args: ['--autoplay-policy=no-user-gesture-required'] },
  },
  projects: [
    { name: 'mobile-chromium', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    command: `python3 -m http.server ${PORT} --bind 127.0.0.1`,
    port: PORT,
    reuseExistingServer: !process.env.CI,
    timeout: 15_000,
  },
});
