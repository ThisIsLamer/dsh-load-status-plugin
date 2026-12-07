# dsh-server-metrics

[English](README.md) · **[Русский](README.ru.md)**

Плагин для [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (Web-профиль): метрики нагрузки сервера в футере сайдбара — стройной строкой над кнопкой **More**.

![Скриншот: метрики в сайдбаре и тултип](docs/screenshot.ru.svg)

> npm-имя пакета — `dsh-server-metrics`; репозиторий — `ThisIsLamer/dsh-load-status-plugin`.

Три компактных метра на всю ширину строки, каждый — иконка, тонкий прогресс-бар и процент:

- **ЦП** — загрузка процессора (доля занятых счётчиков ядер между опросами);
- **ОЗУ** — занятая память (из `/proc/meminfo`, с учётом reclaimable-кэша);
- **Диск** — занято место в файловой системе выбранной директории (по умолчанию `/workspace`).

На телефонах и коротких экранах полоса переходит в компактный режим: 16 px (а ниже 640 px по высоте — только бары и проценты без иконок), поэтому она почти не отнимает высоту у списка сессий. Полоса всегда стоит в обычном потоке — она никогда не перекрывает список и кнопку **More**.

Цвет полосы и иконки — по нагрузке: зелёный < 60%, оранжевый < 85%, красный ≥ 85%. При наведении — тултип с деталями (ядра, ГБ использовано/всего, путь). Обновление раз в 5 секунд; при сбое опроса показываются последние значения. Метрики не пересекаются со штатными элементами: кнопка More и индикатор реконнекта остаются на своей строке без смещений.

## Установка

Плагин ставится как обычный npm-пакет — из git-репозитория или из npm-реестра.

### Через CLI харнесса (рекомендуется)

```sh
dsh plugin --profile web add github:ThisIsLamer/dsh-load-status-plugin
# или полный URL:
dsh plugin --profile web add https://github.com/ThisIsLamer/dsh-load-status-plugin.git
```

CLI сам пропишет зависимость в профиль, добавит бандл в список `dsh.profile.bundles` и перезагрузит композицию (при живом HMR — без рестарта). Обнови страницу браузера (F5) — в сайдбаре появится строка метрик.

### Через Web-интерфейс

Открой **Plugins → Installed**, укажи spec для установки (`github:ThisIsLamer/dsh-load-status-plugin` или git-URL) и подтверди установку.

### Вручную через pnpm

```sh
cd "$DSH_HOME/profiles/web"
pnpm add github:ThisIsLamer/dsh-load-status-plugin
```

и добавь `"dsh-server-metrics"` в конец массива `dsh.profile.bundles` в `package.json` профиля, затем перезапусти харнесс (или коснись `package.json` при включённом HMR).

### Из npm-реестра

Если пакет опубликован в реестр:

```sh
dsh plugin --profile web add dsh-server-metrics
```

## Настройка

Опционально — в `cordis.patch.yml` профиля:

```yaml
- id: server-metrics
  name: dsh-server-metrics
  config:
    diskPath: /workspace   # директория, чья файловая система показывается в метре «Диск»
```

## Требования

- DeepSeek Harness с Web-профилем (dsh-base + dsh-web-app);
- Node.js ≥ 18.15 (`fs.statfs`);
- другие метки бандлов не нужны — только `dsh-server-metrics`.

## Разработка и тесты

```sh
pnpm install
pnpm test
```

- `test/load.mjs` — загрузка хост-половины в настоящий Cordis и проверка маршрута метрик на реальной машине;
- `test/smoke.mjs` — рендер клиентской половины на мини-React: три метра, тултипы, перерисовка, rail-режим, устойчивость к сбоям.

Структура: `index.js` — хост-половина (маршрут `GET /api/server-metrics/state`), `client.js` — браузерная половина (слот `sidebar.footer.action`).

## Лицензия

MIT
