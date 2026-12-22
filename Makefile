PORT          ?= 8080
OG_MODULES    := /tmp/og-gen/node_modules

dev:
	@echo "Запуск локального сервера на http://localhost:$(PORT)"
	python3 -m http.server $(PORT)

# Статические проверки: ссылки, JSON, sw.js, sitemap, robots. Без зависимостей.
check:
	node scripts/check.mjs

# Браузерные тесты (Playwright). Первый раз: npm ci && npx playwright install chromium
test: check
	npx playwright test

$(OG_MODULES):
	npm install @resvg/resvg-js --no-save --prefix /tmp/og-gen

og: $(OG_MODULES)
	@echo "Генерация og-image.png и icon-512.png..."
	NODE_PATH=$(OG_MODULES) node scripts/gen-og.js

.PHONY: dev check test og
