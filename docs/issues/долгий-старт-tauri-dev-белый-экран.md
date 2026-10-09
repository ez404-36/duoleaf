# Issue: долгий старт приложения в dev-режиме (белый экран ~20 с)

**Статус:** закрыто (минификация dev-prebundle + `Cache-Control: no-store`
для dev-ответов). Исходники приложения в dev по-прежнему не минифицируются —
это цена сохранения HMR. Для максимально быстрого демонстрационного старта
используйте debug/prod-сборку (см. ниже «Альтернатива: vite preview вместо
vite dev»).

## Итоговая диагностика

После минификации prebundle оставшийся случай «белый экран 30–60 с на
каждом втором запуске» оказался связан с дисковым кэшем WebKitGTK и
заголовком Vite `Cache-Control: no-cache`.

Симптомы:

- один и тот же фронтенд на свежем dev-порте загружался за ~1,8 с;
- обычный порт `1540` оставался белым ~25–30 с;
- инструментированный второй запуск с тем же кэшем доходил до `main.tsx`
  только через ~62 с: Vite-модули запрашивались не пачкой, а примерно
  по одной штуке каждые 250 мс;
- приложение печатало много сообщений `Failed to create hard link` из
  `~/.../app.duoleaf/WebKitCache/...`;
- перед исправлением кэш занимал ~110 МБ и содержал ~5543 файла.

В контролируемом кэше было всего 4,8 МБ и 556 файлов — значит, дело не в
размере, а в количестве записей и медленном пути повторной валидации.

Разовая чистка давала только один быстрый запуск, потому что Vite снова
сохранял сотни dev-ответов в кэш WebKit. Поэтому в dev-сервере добавлен:

```ts
server.headers = {
  "Cache-Control": "no-store",
};
```

Vite отвечает с localhost за миллисекунды, browser cache в dev не нужен.
С `no-store` WebKit не заполняет дисковый кэш сотнями записей: после первого
запуска `WebKitCache` занимал 16 КБ и содержал один файл вместо 4,8 МБ/556
файлов.

Разовая чистка допустима, если старый кэш уже создан:

```sh
rm -rf "${XDG_DATA_HOME:-$HOME/.local/share}/app.duoleaf/WebKitCache"
```

Постоянно удалять кэш **не нужно**. Состояние можно проверить так:

```sh
du -sh "${XDG_DATA_HOME:-$HOME/.local/share}/app.duoleaf/WebKitCache"
find "${XDG_DATA_HOME:-$HOME/.local/share}/app.duoleaf/WebKitCache" -type f | wc -l
```

Если запуск идёт через песочницу с read-only `$XDG_DATA_HOME`, WebKit не может
обновить кэш и печатает `Failed to create hard link`. Для отладки нужно либо
давать приложению доступ к своему data-каталогу, либо направлять
`XDG_DATA_HOME` в каталог внутри песочницы. С `no-store` таких записей почти
не создаётся.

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

- Vite-сервер не тормозит: `curl http://localhost:1540/...` отвечает за
  единицы миллисекунд (в исходном замере — до ~200 мс).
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
    esbuildOptions: {
      minify: true,
      keepNames: true,
      sourcemap: true,
    },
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
const server: ServerOptions = {
  // ...
  headers: {
    "Cache-Control": "no-store",
  },
};
```

Также добавлены dev-настройки:

```ts
optimizeDeps: {
  include: [
    "react", "react-dom", "react-dom/client",
    "@tauri-apps/api/core", "@tauri-apps/api/event",
    "@tauri-apps/plugin-clipboard-manager",
  ],
  esbuildOptions: {
    minify: true,
    keepNames: true,
    sourcemap: true,
  },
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

Ключевой момент — именно `esbuildOptions.minify`. Первая правка добавила
только `include`: prebundle уже создавался, но Vite не минифицирует его по
умолчанию, поэтому узкое место оставалось.

### Замер эффекта

На WebKitGTK 2.52.6 dev-сервер отвечал мгновенно:

```
GET /                                          < 10 мс
GET /src/components/DualPanelManager.tsx         7 мс, 352 252 байта
GET /node_modules/.vite/deps/react-dom_client  ~80 мс
```

Размер старого dev-prebundle подтверждает корневую причину:

```
node_modules/.vite/deps/react-dom_client.js  1 005 177 байт
```

После `esbuildOptions.minify: true` тот же prebundle:

```
node_modules/.vite/deps/react-dom_client.js    380 506 байт
```

Это уменьшает самый тяжёлый синхронный модуль примерно в 2,6 раза. Основные
исходники приложения в dev остаются неминифицированными (например,
`DualPanelManager.tsx` — 352 252 байта), поэтому dev всё равно тяжелее
прод-бандла. `manualChunks` влияет только на `npm run build`: dev-сервер
отдаёт исходный ESM-граф без Rollup-бандлинга.

**Prod-бандл (`npm run build`)**:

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

Главный монолит потерял ~40%, и появились отдельные чанки под react и tauri.

### Проверки (после правок)

- `cargo test` — 615/615 ✅
- `npx vitest run` — 1880/1880 ✅
- `npm run typecheck` — ✅
- `npm run lint` — ✅
- `cargo clippy --all-targets -- -D warnings` — ✅
- `npm run build` — ✅, новые чанки видны в `dist/assets/`

### Как проверить

1. Полностью остановить `npm run tauri dev`.
2. Запустить `npm run dev -- --force` и убедиться, что Vite перечитал конфиг:
   размер `node_modules/.vite/deps/react-dom_client.js` должен стать ~380 КБ.
3. Запустить `npm run tauri dev` и открыть DevTools webview → Network.
4. Для демо вместо dev использовать `npm run tauri build -- --debug`.

Если после минификации prebundle холодный старт всё ещё неприемлем для UX,
остаётся вариант Б (минифицированный `vite preview` + `frontendDist`), хотя
он отнимает HMR.
