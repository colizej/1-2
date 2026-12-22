#!/usr/bin/env node
// Вызывается из CI после сборки _site: node scripts/stamp.mjs <site_dir> <build_id>
//  - sw.js: BUILD = 'dev' → BUILD = '<build_id>' (новый SW на каждый деплой)
//  - sitemap.xml: <lastmod> каждой страницы = дата её последнего коммита
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { join } from 'node:path';

const [siteDir, buildId] = process.argv.slice(2);
if (!siteDir || !buildId) {
  console.error('usage: stamp.mjs <site_dir> <build_id>');
  process.exit(2);
}

// --- sw.js -----------------------------------------------------------------
const swPath = join(siteDir, 'sw.js');
let sw = readFileSync(swPath, 'utf8');
if (!/const BUILD = 'dev';/.test(sw)) {
  console.error('sw.js: не нашёл строку "const BUILD = \'dev\';"');
  process.exit(1);
}
sw = sw.replace("const BUILD = 'dev';", `const BUILD = '${buildId}';`);
writeFileSync(swPath, sw);
console.log(`sw.js: BUILD = ${buildId}`);

// --- sitemap.xml -----------------------------------------------------------
const smPath = join(siteDir, 'sitemap.xml');
let sm = readFileSync(smPath, 'utf8');
sm = sm.replace(/<url>([\s\S]*?)<\/url>/g, (block) => {
  const loc = (block.match(/<loc>([^<]+)<\/loc>/) || [])[1];
  if (!loc) return block;
  const path = new URL(loc).pathname;
  const file = path.endsWith('/') ? path.slice(1) + 'index.html' : path.slice(1);
  if (!existsSync(file)) {
    console.warn(`sitemap: файла ${file} нет в репозитории, lastmod не трогаю`);
    return block;
  }
  let date = '';
  try { date = execSync(`git log -1 --format=%cs -- "${file}"`, { encoding: 'utf8' }).trim(); } catch {}
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    console.warn(`sitemap: git log не дал даты для ${file}, lastmod не трогаю`);
    return block;
  }
  console.log(`sitemap: ${path} → ${date}`);
  return block.replace(/<lastmod>[^<]*<\/lastmod>/, `<lastmod>${date}</lastmod>`);
});
writeFileSync(smPath, sm);
