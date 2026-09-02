---
id: 8f3a2c1e-5b47-4d9a-9c02-6e1f7a4b5d10
title: Передача файлов «телефон ↔ ПК» по QR-коду (Phone Link)
tags:
  - backend
  - frontend
  - network
  - ui
  - security
status: draft
priority: medium
linkedDialogIds: []
createdBy: dev-user
createdAt: "2026-09-02T12:00:00.000Z"
updatedAt: "2026-09-02T12:00:00.000Z"
linkedIdeaIds: []
linkedReviewIds: []
---

## Goal

Механизм передачи файлов между смартфоном и ПК в одной LAN: пользователь открывает диалог
Phone Link, сканирует QR-код камерой телефона, в браузере телефона открывается автономная
веб-страница (сервится самим Duoleaf), через которую можно **загружать файлы на ПК** (в активную
папку локальной панели по умолчанию) и **скачивать файлы с ПК** (просмотр общей папки, одиночная
загрузка или ZIP по мультивыбору). Без установки приложения на телефон, без внешних серверов
и облака.

## Решения пользователя

- **Подход A — браузер + QR**: встроенный HTTP-сервер (axum) + автономная страница. LocalSend-протокол
  отвергнут (HTTPS-самоподпис + PIN-UX + бремя совместимости); companion-app отвергнут (объём
  разработки под iOS/Android).
- **Направления**: оба (телефон → ПК и ПК → телефон).
- **Приём по умолчанию**: активная папка **локальной** панели; если активная панель remote — фолбэк
  на локальную папку второй панели, иначе домашняя директория. Цель переопределяется в диалоге
  на лету (без перезапуска сервера и без смены QR); последний выбор персистится.
- **HTTP без TLS** — осознанное решение (браузеры отвергают self-signed сертификаты в `fetch`),
  только доверенная LAN, предупреждение в диалоге.

## Архитектурный контекст

- **Backend**: новый модуль `src-tauri/src/core/phone_link/` (алгоритмы + тесты) + тонкие команды
  `commands/phone_link.rs` (паттерн-образец — `commands/dir_size.rs`: `State`, события,
  `CancellationToken`). Регистрация в `lib.rs`.
- **Состояние**: отдельное управляемое состояние `PhoneLinkState` (`tokio::sync::Mutex`), сервер
  opt-in — никогда не стартует автоматически при запуске приложения.
- **События**: единое событие `phoneLink://event` с discriminated-union payload (`kind`:
  `uploadStarted|uploadProgress|uploadDone|uploadFailed|downloadStarted|downloadDone|
  stopped|targetMissing`), camelCase DTO — как `DirSizeProgressEvent`.
- **Frontend**: `src/types/phoneLink.ts` + `src/services/phoneLink.ts` (валидация на границе,
  образец — `services/fs.ts`/`services/search.ts`), компонент `PhoneLinkDialog` (образец —
  `ArchiveDialog`: CSS-модуль, DI-deps, `.test.tsx` без Tauri).
- **Телефонная страница**: один self-contained `assets/webui.html` (`include_str!`, инлайн CSS/JS,
  без CDN), мини-i18n RU/EN по `navigator.language`, тёмная тема через `prefers-color-scheme`.
- **Переиспользование**: ZIP-эндпоинт — `core::archive::create_local`; формат размеров —
  `lib/fileSort.formatSize`; буфер обмена — `tauri-plugin-clipboard-manager`; фолбэк-цель —
  `local_fs::home_dir()`.

## HTTP-контракт

QR кодирует `http://<ip>:<порт>/#tk=<токен>` — фрагмент `#tk=` не уходит в HTTP-запросы; страница
читает его JS-ом и прикладывает заголовок `Authorization: Bearer <токен>`. Для прямых ссылок
(`<a>`, которые не умеют заголовки) — запасной query-параметр `?tk=`.

| Метод/путь | Назначение | Аутентификация |
| ---------- | ---------- | -------------- |
| `GET /` | встроенная страница | — |
| `GET /api/health` | статус/версия | Bearer |
| `POST /api/upload?name=<enc>` | сырой поток байт тела → файл в песочнице (temp+rename, авто-переименование `name (N).ext`) | Bearer |
| `GET /api/list?path=<rel>` | листинг песочницы (`name/kind/size/mtime`) | Bearer |
| `GET /api/download?path=<rel>` | файл, `Content-Disposition` | Bearer или `?tk=` |
| `POST /api/zip` `{paths:[]}` | временный ZIP → отдача | Bearer |

Ошибки: `401` неверный/отсутствующий токен (constant-time сравнение), `403` выход за песочницу
или некорректное имя, `413` превышение лимита размера, `409` корневая папка пропала.
Смена корня песочницы на лету: `RwLock<PathBuf>` — QR/токен не меняются.

## Security

- 128-битный URL-safe токен, генерация `rand` на каждый старт, constant-time сравнение; токен
  не логируется.
- Песочница: валидация rel-пути (`..`, абсолютные, `\`, NUL, диск-литеры Windows отвергаются) +
  `canonicalize` + проверка `starts_with(корень)` — симлинк, ведущий наружу, отсекается.
- Имена upload: без разделителей/`..`/управляющих символов, ≤ 255 байт, unicode разрешён.
- Сервер не автостартует; idle-автостоп (15 мин без авторизованных запросов) + ручной стоп;
  при закрытии диалога сервер продолжает работать до idle-автостопа.
- Ограничения: `MAX_CONCURRENT_UPLOADS = 4` (семафор); лимит размера upload опционален.
- Скрытие temp-файлов `.duoleaf-*` из листинга/скачивания; temp-zip'ы — в системном temp с
  отложенной очисткой.

## Steps

### Backend (Rust)

**Step 1 — Чистая логика: `sandbox.rs` + `token.rs` + `net.rs`**
- `sandbox`: `validate_rel_path`, `resolve_in_root`, `sanitize_upload_name`, `next_free_path`.
- `token`: генерация + constant-time verify (собственный base64url без зависимости).
- `net`: кандидаты IPv4 LAN (UDP-connect трюк без отправки пакетов + `local-ip-address`),
  свободный порт (`bind 127.0.0.1:0`), hostname.
- Тесты: traversal-кейсы, санитизация, нумерация конфликтов, формат токена, ct-сравнение.

**Step 2 — `server.rs`: axum-роутер + auth-мiddleware + хендлеры**
- Стриминг: upload — тело → temp-файл → atomic rename; download — `ReaderStream` (без
  буферизации в памяти).
- Реестр трансферов + троттлинг прогресс-событий (~128 КиБ); колбэк-приёмник событий
  (в командах → `app.emit`).
- Graceful shutdown через `CancellationToken`; трекинг `last_activity` для idle-автостопа.
- Тесты через `tower::ServiceExt::oneshot`: 401/403/409/413, upload roundtrip + конфликт,
  list/download/zip, события.

**Step 3 — `webui.rs` + `assets/webui.html`**
- Статус-шапка, dropzone + `<input type=file multiple capture>`, браузер папки (крошки,
  мультивыбор), загрузка/ZIP, прогресс (XHR `upload.onprogress`), мини-i18n RU/EN.

**Step 4 — Фасад `mod.rs` + команды**
- `PhoneLinkService`: `start/stop/status/set_root` + idle-часы; QR-SVG крейтом `qrcode`
  (тёмный на белом всегда — сканируемость), эндпоинты для всех кандидатов IP (один токен/порт).
- `commands/phone_link.rs`: `phone_link_start/stop/status/set_root`; новые коды ошибок
  `phoneLinkAlreadyRunning`, `phoneLinkNoNetwork`, `phoneLinkStartFailed`; регистрация в `lib.rs`.
- Cargo: `axum` (http1/json/query/tokio), `qrcode`, `rand`, `local-ip-address`;
  dev: `tower` (util), `http-body-util`. Лицензии пермиссивные.

**Dependencies:** 2 → 1, 4 → 2, 3 → 1.

### Frontend

**Step 5 — `types/phoneLink.ts` + `services/phoneLink.ts`**
- DTO + type guards; `start/stop/status/setRoot`; `listenPhoneLinkEvents` (валидация payload).

**Step 6 — `PhoneLinkDialog.tsx` + CSS-модуль + тесты**
- QR-карточка (SVG от backend), URL + «Копировать», селектор IP-эндпоинта, выбор целевой папки
  (инпут + автодополнение `usePathSuggestions`), список трансферов, Старт/Стоп, предупреждение
  о доверенной сети, подсказка о файрволе. Подписка на события (паттерн `dirSize`), тосты,
  `onEntriesChanged(dir)` после `uploadDone`.

**Step 7 — Интеграция**
- Кнопка в header `AppShell` + состояние; `DualPanelManager`: optional-пропы `phoneLinkOpen`/
  `onPhoneLinkClose`, рендер диалога (как `ArchiveDialog`), `onEntriesChanged` → reload локальных
  панелей с совпавшим путём; персист цели `settingsStore` (`duoleaf.phoneLink.target`);
  i18n-ключи RU+EN; тексты новых кодов ошибок в `fsErrorText`.

**Dependencies:** 5 → 4, 6 → 5, 7 → 6.

### Документация

**Step 8** — глоссарий (Phone Link, токен сессии, песочница), `docs/ui-conventions.md`
(секция диалога), статус этого плана.

### Проверка

**Step 9** — `npm run typecheck`, `npm run lint`, `npm run test`, `cargo clippy -- -D warnings`,
`cargo test`; ручной E2E с реальным телефоном (Android Chrome + iOS Safari): скан QR, upload,
download, ZIP, стоп, idle-автостоп, отказ неверного токена и traversal.

## Risks

1. **Файрвол/приватность ОС (высокий, UX)**: Windows Defender-промпт на первый listen; macOS
   Sequoia local-network permission. Митигация: подсказка в диалоге + этот раздел.
2. **Открытый HTTP в LAN (средний)**: токен и файлы видны пассивному слушателю сети. Осознанно
   (TLS-альтернативы несовместимы с браузером); предупреждение в UI; idle-автостоп сокращает окно.
3. **Определение IP при VPN/нескольких NIC (средний)**: QR может показать VPN-адрес. Митигация:
   все кандидаты в выпадающем списке диалога + копируемый URL.
4. **Корневая папка удалена в сессии (средний)**: каждая операция каноникализирует корень;
   при пропадании — событие `targetMissing`, пользователь перепризначает цель.
5. **iOS Safari-кромки (низкий)**: мультифайл `<input multiple>` поддержан; мультискачивание —
   через ZIP-фолбэк.
6. **Память на больших файлах (низкий)**: только стриминг, temp+atomic-rename.
7. **Отсутствие Range-запросов у download (низкий)**: докачка после обрыва недоступна —
   перезапуск загрузки; осознанный MVP-компромисс.

## Success Criteria

- Скан QR с Android и iOS открывает страницу; файл с телефона появляется в целевой папке
  (атомарно, конфликт → `name (1).ext`), тост + рефреш панели, если папка видна.
- С телефона: листинг папки, одиночное скачивание, ZIP по мультивыбору; события трансферов
  видны в диалоге; смена целевой папки не ломает сессию телефона.
- Неверный токен → 401; traversal/симлинк-побег → 403; сервер не стартует автоматически;
  стоп/автостоп закрывают порт; токен ротируется на каждый старт.
- Все проверки Step 9 зелёные; покрытие новой логики ≥ 95%.
