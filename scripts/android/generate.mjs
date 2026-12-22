#!/usr/bin/env node
// Сгенерировать Android-проект (TWA) в android/ из боевого manifest.json.
// Нужна библиотека Bubblewrap — она не в зависимостях проекта, ставится отдельно:
//   make android-generate      (или: npm i --prefix /tmp/bubblewrap @bubblewrap/core@1.28.1
//                               && NODE_PATH=/tmp/bubblewrap/node_modules node scripts/android/generate.mjs)
// Перегенерировать стоит только при смене иконок/цветов/названия; версия —
// appVersionCode/appVersionName в android/twa-manifest.json.
import { createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const require = createRequire(import.meta.url);
const { TwaManifest, TwaGenerator, ConsoleLog } = require('@bubblewrap/core');

const ROOT = resolve(dirname(new URL(import.meta.url).pathname), '../..');
const OUT = join(ROOT, 'android');
const prev = existsSync(join(OUT, 'twa-manifest.json'))
  ? JSON.parse(readFileSync(join(OUT, 'twa-manifest.json'), 'utf8')) : {};

const twa = await TwaManifest.fromWebManifest('https://odin-dva.ru/manifest.json');
Object.assign(twa, {
  packageId: 'ru.odindva.app',
  name: 'Один·Два — интервальный таймер',
  launcherName: 'Один·Два',
  // Нет браузера с поддержкой TWA (бывает на телефонах без Chrome) — WebView, а не ошибка
  fallbackType: 'webview',
  enableNotifications: false,
  orientation: 'portrait',
  // Ключ — вне репозитория; подписывает scripts/android/build.sh, путь здесь для справки
  signingKey: { path: '~/.config/odin-dva-android/odin-dva.keystore', alias: 'odin-dva' },
  appVersionCode: prev.appVersionCode || 1,
  appVersionName: prev.appVersionName || '1.0.0',
});
await new TwaGenerator().createTwaProject(OUT, twa, new ConsoleLog('generate'));
twa.generatorApp = 'scripts/android/generate.mjs';
await twa.saveToFile(join(OUT, 'twa-manifest.json'));
console.log(`android/: ${twa.packageId} ${twa.appVersionName} (${twa.appVersionCode})`);
