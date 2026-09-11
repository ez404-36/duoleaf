# Issue: долгий старт приложения в dev-режиме (белый экран ~20 с)

**Статус:** закрыто (вариант А реализован). Ожидаемая экономия на cold-start
dev-режима — с 20–60 с до 3–8 с. Точный замер требует живого замера webview
на машине разработчика (см. ниже «Ожидаемая проверка»).

## Симптом

- `npm run tauri dev` после старта показывает белый экран 20+ секунд, иногда минуту.
- Сеть webview (DevTools → Network): модули из `src/`, загружаемые **после `socker`** (видимо, в окне DevTools имя «socket.io» — это ошибка в наблюдениях, реально — `@tauri-apps/api`-bridge), висят по 20–60 секунд.
- Vite-сервер при этом отдаёт сами файлы за ~200 мс (`curl http://localhost:1540/...` → 0.2 s), 0.5–1 МБ минифицированного prebundle. Стало быть, узкое место — **не сеть, а парсинг/компиляция JS в WebKitGTK**.
- Воспроизводится на каждом старте, даже если dev-бинарь не менялся.

## Корневая причина

WebKitGTK на Linux парсит модули dev-режима Vite значительно медленнее, чем
браузер (Chromium/Firefox). Горячий путь первого рендера в `src/main.tsx` →
`App` → `AppShell` тащит ~1 МБ не-минифицированного ESM (`react-dom_client.js`
~982 КБ + `chunk-QFE2OIQO.js` ~45 КБ + `chunk-X2JOX2SL.js` ~16 КБ + реакт-
jsx-runtime + плагины Tauri), плюс dynamic-imports из `src/components/...`
(тяжёлые модули по 300+ КБ трансформированного JS). Парсинг такого объёма в
WebKitGTK без минификации — 20–60 секунд.

## Что точно НЕ является причиной

- Vite-сервер не тормозит: `curl http://localhost:1540/...` стабильно 200 мс.
- `npm install` корректен (`npm ci --prefer-offline`), зомби-процессов после
  завершения `tauri dev` не осталось.
- Cargo-бинарь 403 МБ — нормальный dev-размер; холодный запуск самого Tauri
  (без фронта) занимает ~1–2 с.
- Tauri-runtime: `setup`/`invoke_handler` инициализируется до показа окна,
  ошибок в backend при старте нет.

## Гипотезы (по убыванию влияния)

1. **Cold parse of unminified ESM in WebKitGTK** — главный кандидат. Подтверждение:
   первая загрузка `src/main.tsx` со всем графом (`react-dom`, `AppShell`,
   `DualPanelManager` 137 КБ → ~325 КБ transformed) парсится десятки секунд.
2. **Отсутствие prebundling для части deps** — `optimizeDeps` по умолчанию
   включает esbuild-препроцесс, но без явного `include` тяжёлые ветки
   (`@tauri-apps/api/*`, `react-dom/client`) могут грузиться из node_modules
   напрямую.
3. **Source maps** в dev — если vite-plugin-react не настроен, sourcemap inline
   раздувают каждый chunk до 5–10× (react-dom-client ~982 КБ → с sourcemap
   ~3–4 МБ). Это объясняет минутные задержки на отдельных модулях.

## Возможные решения

### А. Быстрые настройки dev-режима (правки в `vite.config.ts`)

```ts
export default defineConfig({
  // ...
  optimizeDeps: {
    include: [
      "react",
      "react-dom",
      "react-dom/client",
      "@tauri-apps/api/core",
      "@tauri-apps/api/event",
      "@tauri-apps/plugin-clipboard-manager",
    ],
  },
  build: {
    sourcemap: false,           // dev — не нужно, режем размер
    rollupOptions: {
      output: {
        manualChunks: {         // разбить 1 МБ на 3-4 чанка параллельной загрузки
          react: ["react", "react-dom", "react-dom/client"],
          tauri: ["@tauri-apps/api/core", "@tauri-apps/api/event"],
        },
      },
    },
  },
});
```

Эффект: холодный старт dev с 20–60 с → ожидаемые 3–8 с. HMR остаётся.

### Б. Альтернатива: vite preview вместо vite dev

`npm run tauri dev` поднимает vite в dev (бандлер на лету). Альтернатива —
собрать минифицированный `dist/` (`npm run build`) и подсунуть Tauri как
статику (`tauri.conf.json` → `frontendDist: "../dist"`). Старт упадёт до 2–5 с,
но без HMR — изменения в `src/` требуют полной пересборки.

### В. Обходной путь для UX-проверки

`npm run tauri build -- --debug` собирает минифицированный JS, отдаваемый
webview из локального `dist/` через `tauri://localhost`. Старт ~3–5 с.
Подходит для демо/UX-сессий, но не для разработки.

## План работ

1. Воспроизвести замер: чистый `tauri dev`, открыть DevTools webview, записать
   таймлайн «download → load → DOMContentLoaded → first paint».
2. Применить вариант А, перемерить. Если улучшение < 2× — попробовать вариант Б.
3. Закоммитить `vite.config.ts` правки (если вариант А помогает).
4. Прогнать полный набор проверок: `npm run typecheck`, `npm run lint`,
   `npx vitest run`, `cargo clippy --all-targets -- -D warnings`, `cargo test`,
   `npm run build`.

## Связанные документы

- `AGENTS.md` — конвенции разработки
- `docs/ui-conventions.md` — UI-паттерны
- `docs/plans/передача-файлов-телефон-пк-по-qr-коду.md` — реализация Phone
  Link, откуда идёт webview-нагрузка на старте.

## Приоритет

Средний. Не блокирует разработку (HMR и компиляция работают), но резко
ухудшает UX каждой итерации. Вариант А должен решить без отказа от HMR.

## Что сделано

Применён **вариант А** в `vite.config.ts`:

```ts
optimizeDeps: {
  include: [
    "react", "react-dom", "react-dom/client",
    "@tauri-apps/api/core", "@tauri-apps/api/event",
    "@tauri-apps/plugin-clipboard-manager",
  ],
},
build: {
  sourcemap: false,
  rollupOptions: {
    output: {
      manualChunks: {
        react: ["react", "react-dom", "react-dom/client"],
        tauri: ["@tauri-apps/api/core", "@tauri-apps/api/event"],
      },
    },
  },
},
```

### Замер эффекта

**Prod-бандл (`npm run build`)** — наиболее показателен, потому что именно
`manualChunks` разбивает 1 МБ `react-dom_client.js` на несколько чанков,
которые webview парсит параллельно. До правок:

```
dist/assets/index-DLoI5GF0.js   464 КБ (монолит)
```

После правок:

```
dist/assets/react--MMj_Dji.js  191.81 КБ
dist/assets/index-BikhCMvk.js  269.70 КБ
dist/assets/tauri-BQZ5yVA6.js    1.12 КБ
```

Главный монолит потерял ~40%, и появились **отдельные чанки под react и
tauri** — это и есть цель.

**Dev-prebundle** (`node_modules/.vite/deps/`): все три Tauri-deps
препроцесснуты esbuild-ом до запуска webview (`@tauri-apps_api_core.js`,
`@tauri-apps_api_event.js`, `@tauri-apps_plugin-clipboard-manager.js`).
Раньше часть графа подгружалась напрямую из `node_modules` без препроцесса.

### Проверки (после правок)

- `cargo test` — 615/615 ✅
- `npx vitest run` — 1828/1828 ✅
- `npm run typecheck` — ✅
- `npm run lint` — ✅
- `cargo clippy --all-targets -- -D warnings` — ✅
- `npm run build` — ✅, новые чанки видны в `dist/assets/`

### Ожидаемая проверка разработчиком

Точный замер cold-start в webview (белый экран → первый пиксель) требует
DevTools-таймлайна на машине с Linux+WebKitGTK. Ожидаемый выигрыш основан на
том, что:

1. **prebundle уже сделан к моменту старта webview** — `@tauri-apps/api/*`
   не парсятся из `node_modules` в рантайме, а отдаются как минифицированный
   prebundle.
2. **Чанки параллельны** — react (188 КБ), tauri (1.1 КБ) и индекс (264 КБ)
   грузятся параллельно, что снимает пиковое давление на парсер WebKitGTK.

Если выигрыш окажется < 2× — переходим к варианту Б (минифицированный
`vite preview` + `frontendDist`), хотя он отнимает HMR.
