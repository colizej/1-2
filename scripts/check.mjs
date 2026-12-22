#!/usr/bin/env node
// Статические проверки сайта. Запуск: node scripts/check.mjs (или npm run check).
// Без зависимостей — чтобы работало и локально, и в CI до установки Playwright.
//
//  - JS-файлы разбираются без ошибок (node --check)
//  - manifest.json и все <script type="application/ld+json"> — валидный JSON
//  - локальные href/src во всех HTML указывают на существующие файлы
//  - все адреса из sitemap.xml существуют
//  - всё из ASSETS в sw.js существует
//  - robots.txt не закрывает /static/ (Google нужен CSS/JS для рендера)
//  - кнопки «Открыть в таймере» (data-workout) ведут ровно на ссылку из
//    scripts/content-workouts.mjs, и каждая ?w=-ссылка разбирается
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname, resolve, relative } from 'node:path';
import { WORKOUTS, linkFor, LINK_PAGES } from './content-workouts.mjs';

const ROOT = resolve(dirname(new URL(import.meta.url).pathname), '..');
const SKIP_DIRS = new Set(['.git', 'android', 'node_modules', 'docs', 'secrets', 'scripts', 'tests', 'test-results', 'playwright-report', '__pycache__']);
const problems = [];
const fail = (msg) => problems.push(msg);

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

const files = walk(ROOT);
const rel = (p) => relative(ROOT, p);

// --- JS syntax -------------------------------------------------------------
for (const f of files.filter(f => f.endsWith('.js'))) {
  try { execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' }); }
  catch (e) { fail(`${rel(f)}: синтаксическая ошибка\n${e.stderr}`); }
}

// --- JSON ------------------------------------------------------------------
let manifest = null;
try { manifest = JSON.parse(readFileSync(join(ROOT, 'manifest.json'), 'utf8')); }
catch (e) { fail(`manifest.json: невалидный JSON — ${e.message}`); }
// Иконки и скриншоты манифеста: файл есть и размер совпадает с заявленным (иначе
// Chrome молча не покажет расширенное окно установки)
function imageSize(file) {
  const b = readFileSync(file);
  if (b[0] === 0x89 && b[1] === 0x50) return `${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`;      // PNG
  for (let i = 2; i < b.length - 9;) {                                                        // JPEG: ищем SOF
    if (b[i] !== 0xff) { i++; continue; }
    const marker = b[i + 1], len = b.readUInt16BE(i + 2);
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return `${b.readUInt16BE(i + 7)}x${b.readUInt16BE(i + 5)}`;
    i += 2 + len;
  }
  return null;
}
for (const img of manifest ? [...(manifest.icons || []), ...(manifest.screenshots || [])] : []) {
  const file = join(ROOT, img.src);
  if (!existsSync(file)) { fail(`manifest.json: нет файла ${img.src}`); continue; }
  const real = imageSize(file);
  if (real && img.sizes && real !== img.sizes) fail(`manifest.json: ${img.src} — заявлено ${img.sizes}, на деле ${real}`);
}

// --- HTML: ld+json и локальные ссылки --------------------------------------
const htmlFiles = files.filter(f => f.endsWith('.html'));
const LOCAL = (u) => u && !/^(https?:|mailto:|tel:|data:|javascript:|#)/i.test(u) && !u.startsWith('//');

function resolveLocal(fromFile, url) {
  const clean = url.split('#')[0].split('?')[0];
  if (!clean) return null;
  let p = clean.startsWith('/') ? join(ROOT, clean) : join(dirname(fromFile), clean);
  if (p.endsWith('/')) p = join(p, 'index.html');
  return p;
}

for (const f of htmlFiles) {
  const html = readFileSync(f, 'utf8');
  for (const m of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/g)) {
    try { JSON.parse(m[1]); } catch (e) { fail(`${rel(f)}: ld+json не разбирается — ${e.message}`); }
  }
  for (const m of html.matchAll(/\s(?:href|src)=["']([^"']+)["']/g)) {
    const url = m[1];
    if (!LOCAL(url)) continue;
    const target = resolveLocal(f, url);
    if (target && !existsSync(target)) fail(`${rel(f)}: битая ссылка ${url}`);
  }
  if (!/<html[^>]*\slang=/.test(html)) fail(`${rel(f)}: нет lang у <html>`);
  if (!/<title>[^<]+<\/title>/.test(html)) fail(`${rel(f)}: нет <title>`);
  if (!/<meta\s+name=["']description["']/.test(html)) fail(`${rel(f)}: нет meta description`);
  if (!/consent\.js/.test(html)) fail(`${rel(f)}: не подключён static/consent.js (счётчики без согласия)`);
  if (/mc\.yandex\.ru|googletagmanager\.com/.test(html)) fail(`${rel(f)}: счётчик вшит в страницу напрямую, минуя consent.js`);
}

// --- sitemap ---------------------------------------------------------------
const sitemap = readFileSync(join(ROOT, 'sitemap.xml'), 'utf8');
for (const m of sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)) {
  const path = new URL(m[1]).pathname;
  const file = path.endsWith('/') ? join(ROOT, path, 'index.html') : join(ROOT, path);
  if (!existsSync(file)) fail(`sitemap.xml: страницы ${path} нет`);
}

// --- service worker --------------------------------------------------------
const sw = readFileSync(join(ROOT, 'sw.js'), 'utf8');
const assetsBlock = (sw.match(/const ASSETS = \[([\s\S]*?)\];/) || [])[1] || '';
for (const m of assetsBlock.matchAll(/'([^']+)'/g)) {
  const p = m[1] === './' ? join(ROOT, 'index.html') : join(ROOT, m[1]);
  if (!existsSync(p)) fail(`sw.js: в ASSETS нет файла ${m[1]}`);
}
if (!/const BUILD = 'dev';/.test(sw)) fail(`sw.js: строка "const BUILD = 'dev';" нужна CI для подстановки версии`);
for (const m of assetsBlock.matchAll(/demo_/g)) fail(`sw.js: демо-музыка в precache (${m[0]}) — 5 МБ до первого жеста`);

// --- Android: assetlinks.json совпадает с пакетом приложения ------------------
try {
  const links = JSON.parse(readFileSync(join(ROOT, '.well-known/assetlinks.json'), 'utf8'));
  const twa = JSON.parse(readFileSync(join(ROOT, 'android/twa-manifest.json'), 'utf8'));
  const t = links.find(l => l.target && l.target.package_name === twa.packageId);
  if (!t) fail(`.well-known/assetlinks.json: нет записи для ${twa.packageId}`);
  else if (!(t.target.sha256_cert_fingerprints || []).every(f => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(f)))
    fail('.well-known/assetlinks.json: отпечаток не в формате AA:BB:…');
} catch (e) { fail(`.well-known/assetlinks.json: ${e.message}`); }

// --- robots ----------------------------------------------------------------
const robots = readFileSync(join(ROOT, 'robots.txt'), 'utf8');
if (/^Disallow:\s*\/static\/?\s*$/m.test(robots)) fail('robots.txt: закрыт /static/ — Google не сможет отрендерить страницу');

// --- готовые тренировки на контентных страницах ---------------------------
const usedWorkouts = new Set();
for (const page of LINK_PAGES) {
  if (!existsSync(join(ROOT, page))) { fail(`content-workouts.mjs: страницы ${page} нет`); continue; }
  const html = readFileSync(join(ROOT, page), 'utf8');
  const buttons = [...html.matchAll(/<a\s[^>]*data-workout=["']([^"']+)["'][^>]*>/g)];
  if (!buttons.length) fail(`${page}: нет ни одной кнопки data-workout`);
  for (const [tag, id] of buttons) {
    usedWorkouts.add(id);
    if (!WORKOUTS[id]) { fail(`${page}: data-workout="${id}" — такой тренировки нет в content-workouts.mjs`); continue; }
    const href = (tag.match(/\shref=["']([^"']+)["']/) || [])[1];
    if (href !== linkFor(id)) fail(`${page}: ссылка у "${id}" устарела — запустите node scripts/content-workouts.mjs --write`);
  }
}
for (const id of Object.keys(WORKOUTS)) if (!usedWorkouts.has(id)) fail(`content-workouts.mjs: тренировка "${id}" не используется ни на одной странице`);
for (const f of htmlFiles) {
  for (const m of readFileSync(f, 'utf8').matchAll(/\?w=([A-Za-z0-9_-]+)/g)) {
    try {
      const d = JSON.parse(Buffer.from(m[1], 'base64url').toString('utf8'));
      const ok = d.v === 1 && typeof d.n === 'string' && Array.isArray(d.e) && d.e.length > 0 &&
        d.e.every(x => Array.isArray(x) && typeof x[0] === 'string' && x[1] > 0 && x[2] >= 0) &&
        (d.s === undefined || (Number.isInteger(d.s) && d.s >= 2 && d.s <= 10 && d.sr >= 0 && d.sr <= 300));
      if (!ok) fail(`${rel(f)}: ?w=-ссылка не по схеме (${(d.n || '?')})`);
      if (`https://odin-dva.ru/?w=${m[1]}`.length > 6000) fail(`${rel(f)}: ?w=-ссылка длиннее 6000 символов`);
    } catch (e) { fail(`${rel(f)}: ?w=-ссылка не разбирается — ${e.message}`); }
  }
}

// --- итог ------------------------------------------------------------------
if (problems.length) {
  console.error(`Проверка не пройдена (${problems.length}):\n`);
  for (const p of problems) console.error(' - ' + p);
  process.exit(1);
}
console.log(`OK: ${htmlFiles.length} HTML, ${files.filter(f => f.endsWith('.js')).length} JS, sitemap, sw.js, robots.txt`);
