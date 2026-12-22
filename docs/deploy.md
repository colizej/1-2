# Деплой, домен и доступы

## Коротко

Изменения в `main`, отправленные на GitHub, сами попадают на `https://odin-dva.ru`
примерно за 2 минуты. Перед публикацией CI прогоняет проверки и тесты. Если они
падают, сайт не обновляется.

```bash
git push github main      # публикует сайт (GitHub Actions → GitHub Pages)
git push origin main      # копия на собственном git-сервере, на сайт не влияет
```

| Remote | Где | Зачем |
|---|---|---|
| `github` | `github.com/colizej/1-2`, репозиторий **публичный** | Сайт публикуется отсюда |
| `origin` | собственный git-сервер владельца (SSH) | Резервная копия. Доступ к нему выдаёт владелец |

Пушить в оба remote. Если репозиторий большой, первый пуш на GitHub делать с
`git -c http.postBuffer=524288000 push github main`.

**Репозиторий публичный.** Ключи, пароли и личные данные коммитить нельзя. Что где
лежит, описано в разделе [«Вне репозитория»](#вне-репозитория).

## Конвейер

Конвейер описан в [`.github/workflows/pages.yml`](../.github/workflows/pages.yml).

**1. `check`** (ubuntu-24.04):
- `npm ci`;
- `node scripts/check.mjs`;
- установка Chromium;
- `npx playwright test`.

Если шаг упал, отчёт Playwright сохраняется артефактом `playwright-report` на 7 дней.

**2. `deploy`:**
- **Сборка `_site`.** Содержимое корня копируется по **списку исключений**. Поэтому
  новая страница попадёт на сайт сама. Служебное (`docs/`, `scripts/`, `tests/`,
  `android/`, `secrets/`, `*.md`, `Makefile`, `package*.json`, `.htaccess` и
  прочее) исключено. Новую служебную папку нужно добавить в `--exclude` в
  workflow и в `SKIP_DIRS` в `check.mjs`.
- **`scripts/stamp.mjs`.** Подставляет версию Service Worker (8 символов хеша
  коммита) и `lastmod` в `sitemap.xml` по дате последнего коммита каждой страницы.
- **Публикация в Pages.** В артефакт входят скрытые файлы
  (`include-hidden-files: true`), иначе не опубликуется `.well-known/assetlinks.json`.
- **IndexNow.** Bing и Яндекс получают список адресов из `sitemap.xml`. Ключ — файл
  `2971d4bc82bdf934ea2efdce2135f3d4.txt` в корне, **не удалять и не переименовывать**.
  Google IndexNow не поддерживает.

Если изменились только `docs/**`, `scripts/seo/**`, `secrets/**` или `*.md`, деплой
не запускается (`paths-ignore`).

| Действие | Команда |
|---|---|
| Запустить вручную | `gh workflow run pages.yml --repo colizej/1-2 --ref main` |
| Следить за прогоном | `gh run watch -R colizej/1-2 $(gh run list -R colizej/1-2 -L 1 --json databaseId -q '.[0].databaseId')` |

### Версии в CI

- Действия GitHub закреплены на мажорных версиях, работающих на Node 24: `checkout@v7`,
  `setup-node@v7` и другие.
- Playwright закреплён на **1.57.0**: новее не ставится на macOS 13 основного
  разработчика.
- Поэтому job `check` идёт на `ubuntu-24.04`, а не на `ubuntu-latest`: Playwright
  1.57 не умеет ставить браузер на Ubuntu 26.04.
- Обновлять Playwright можно только вместе с ОС разработчика.

## Проверить, что деплой доехал

```bash
curl -s https://odin-dva.ru/sw.js | head -4            # BUILD = первые 8 символов последнего коммита
git rev-parse --short=8 HEAD
```

Если сайт отдаёт 404 при зелёной сборке, этот случай уже был (сентябрь 2026). Разбор
и порядок проверок описаны в [analytics/issues.md](analytics/issues.md). Короче всего
начать с трёх команд:

```bash
gh api repos/colizej/1-2 --jq '.private'                 # false
gh api repos/colizej/1-2/actions/permissions             # enabled: true
gh api repos/colizej/1-2/pages --jq '"cname=\(.cname) status=\(.status)"'
```

## Домен

- Домен `odin-dva.ru` подключён к GitHub Pages через файл `CNAME` в корне.
- Домен подтверждён в настройках GitHub (TXT-запись), поэтому никто другой не может
  привязать его к своему репозиторию.
- В Search Console бывают видны 404 на странные адреса вроде `…SLOT.html` или
  `…TOTO.html`. Это спам-ссылки с чужих сайтов на несуществующие страницы. Сайту
  они не вредят, делать с ними ничего не нужно.
- `.htaccess` на GitHub Pages не действует. Он нужен, только если сайт когда-нибудь
  будет раздавать свой Apache.

## Подтверждения сайта

| Сервис | Где подтверждение |
|---|---|
| Google Search Console | `<meta name="google-site-verification">` в `index.html` |
| Яндекс.Вебмастер | `<meta name="yandex-verification">` в `index.html` |
| Bing Webmaster Tools | `<meta name="msvalidate.01">` в `index.html` |
| IndexNow | файл `<ключ>.txt` в корне |
| Android-приложение | `.well-known/assetlinks.json`: пакет и SHA-256 ключа подписи |

Мета-теги удалять нельзя: сервисы периодически перепроверяют подтверждение.

## Вне репозитория

Всё секретное лежит на машине разработчика и в git не попадает. **Новому участнику
это выдаёт владелец проекта**, восстановить из репозитория это нельзя.

| Что | Где | Зачем | Если потерять |
|---|---|---|---|
| Ключ подписи Android и пароль | `~/.config/odin-dva-android/` (`odin-dva.keystore`, `keystore-password.txt`) | подписывать версии для RuStore и Google Play | **новую версию приложения выпустить нельзя**, только новое приложение под другим пакетом. Нужна резервная копия |
| Ключи API аналитики | `~/.config/seo-keys/` или `secrets/` | выгрузка GSC, GA4, Метрики, Bing | выпустить новые, см. [secrets/README.md](../secrets/README.md) |
| Инструменты Android (JDK 17, SDK) | `~/.bubblewrap/` | `make android` | поставить заново, см. [rustore.md](rustore.md) |
| Доступы к GitHub, Search Console, Метрике, GA4, Вебмастеру, Bing | аккаунты владельца | — | — |

Если ключ всё-таки попал в git, удалить файл мало: ключ нужно отозвать и выпустить
новый. Порядок описан в `secrets/README.md`.
