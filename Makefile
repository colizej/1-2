# Все рутинные команды проекта. `make` или `make help` — список.
PORT          ?= 8080
URL           ?= https://odin-dva.ru/
OG_MODULES    := /tmp/og-gen/node_modules
LH_MODULES    := /tmp/lh/node_modules

help:
	@echo "make dev           локальный сервер, http://localhost:$(PORT) (PORT=3000 — другой порт)"
	@echo "make check         статические проверки: ссылки, JSON, SW, sitemap, программы (секунда)"
	@echo "make test          check + браузерные тесты Playwright"
	@echo "make programs      пересобрать ссылки «Открыть в таймере» из scripts/content-workouts.mjs"
	@echo "make screenshots   переснять скриншоты для manifest.json"
	@echo "make og            иконки и OG-картинку из SVG"
	@echo "make lighthouse    отчёт Lighthouse (мобильный) для URL=$(URL)"
	@echo "make android       собрать и подписать APK/AAB для RuStore (нужен ключ, см. docs/rustore.md)"

dev:
	@echo "Запуск локального сервера на http://localhost:$(PORT)"
	python3 -m http.server $(PORT)

# Без зависимостей — работает до npm ci.
check:
	node scripts/check.mjs

# Первый раз: npm ci && npx playwright install chromium
test: check
	npx playwright test

programs:
	node scripts/content-workouts.mjs --write

screenshots:
	node scripts/gen-screenshots.mjs

$(OG_MODULES):
	npm install @resvg/resvg-js --no-save --prefix /tmp/og-gen

og: $(OG_MODULES)
	@echo "Генерация og-image.png и иконок..."
	NODE_PATH=$(OG_MODULES) node scripts/gen-og.js

# Lighthouse ставится во временную папку, в package.json его нет: нужен редко.
# Нужен установленный Google Chrome (или CHROME_PATH).
$(LH_MODULES):
	npm install lighthouse@12 --no-save --prefix /tmp/lh

lighthouse: $(LH_MODULES)
	$(LH_MODULES)/.bin/lighthouse "$(URL)" --output=html --output-path=/tmp/lh/report.html \
		--chrome-flags=--headless=new --quiet
	@echo "Отчёт: /tmp/lh/report.html"

android:
	sh scripts/android/build.sh

.PHONY: help dev check test programs screenshots og lighthouse android
