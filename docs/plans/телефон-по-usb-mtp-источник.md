---
id: a7c3f2d1-8e46-4b05-9c7a-3f1d92b6e480
title: Телефон по USB (MTP) как источник панели
tags:
  - backend
  - frontend
  - usb
  - mtp
  - ui
status: draft
priority: medium
linkedDialogIds: []
createdBy: dev-user
createdAt: "2026-09-11T12:00:00.000Z"
updatedAt: "2026-09-11T12:00:00.000Z"
linkedIdeaIds: []
linkedReviewIds: []
---

## Goal

Подключённый по USB телефон в режиме «Передача файлов» (MTP) отображается в селекторе устройств
`DiskSelector` обеих панелей; после выбора — полноценная работа с его файлами: листинг, копирование
телефон↔локально↔remote, mkdir/rename/delete, просмотр F3. Кроссплатформенно (Linux/macOS/Windows)
одной кодовой базой. Относится к Phone Link (`phone`-источник) только терминологически — это
самостоятельный канал: физический USB вместо LAN/браузера.

## Решения пользователя

- **Платформы:** кроссплатформенно сразу. Библиотека даёт это почти бесплатно: один API, на
  Windows автоматически используется родной WPD-стек ОС. Ручная верификация на железе
  Windows/macOS — отдельная задача, код не отличается.
- **UI:** секция «Устройства» в существующем `DiskSelector` (паттерн Nautilus: телефон среди
  дисков). Клик по устройству = смена источника панели (как `HostSelector`), а не навигация
  внутри local.
- **Объём MVP:** базовые файловые операции (листинг, копирование в обе стороны, mkdir/rename/delete)
  + просмотр F3 + корректные деградации. Поиск/архивы/dir_size/hotplug-события — следующая итерация.

## Выбор библиотеки

**`mtp-rs` 0.17** (crates.io, MIT/Apache-2.0) — pure Rust поверх `nusb`: ни libmtp, ни libusb, ни
FFI — идеологический аналог `russh` (нативный транспорт в процессе, без спавна внешних процессов).

- Tokio-совместима (tokio уже в `Cargo.toml`); MSRV 1.85 < наших rust-version 1.88.
- **Windows:** high-level API автоматически переключается на WPD COM backend — без драйверов/Zadig,
  как Проводник. Linux/macOS — USB напрямую (nusb).
- Режим **virtual-device** (dev-dependency): MTP-эмуляция над локальной папкой — закрывает
  требование тестирования ≥95% без железа, работает в CI на всех ОС.
- Из ограничений протокола/библиотеки (влияют на дизайн): одно подключение на устройство;
  непустая папка не удаляется одним вызовом; имена ≤ 254 символа; рекурсивный листинг на Android
  медленный (≈1 запрос на папку); при сбое upload остаётся partial-объект (handle возвращается в
  `UploadError::partial`); `Error::is_exclusive_access()` детектирует захват девайса другим
  процессом (`ptpcamerad` на macOS, gvfs на Linux).

Альтернативы отклонены: `libmtp-rs` — C-зависимость (LGPL libmtp + libusb), alpha; `winmtp` —
только Windows; gvfs-подход (телефон как путь `/run/user/$UID/gvfs/mtp:host=…` через FUSE) —
требует GVfs, активации через приватный D-Bus API/спавн `gio`, ломает унификацию: на Windows/macOS
всё равно нужен был бы второй, нативный механизм.

## Архитектурный контекст

- **Backend:** новый модуль `src-tauri/src/core/mtp/` + тонкие команды `commands/mtp.rs`
  (паттерн — `commands/fs.rs`, `commands/phone_link.rs`); регистрация в `lib.rs`. Пул сессий
  keyed по устройству — аналог `SessionPool` (SSH).
- **Модель источника:** `PanelSource` (`src/types/panel.ts`) дополняется вариантом
  `{kind:"mtp"; deviceId; storageId}`. Хранилища телефона (внутренняя память / SD) — отдельные
  псевдо-«диски», каждое = свой источник. Диспетчеризация операций — в `services/fs.ts`
  (сейчас: local → `fs_local_*`, remote → `fs_remote_*`).
- **UI:** `DiskSelector` (`src/components/DiskSelector.tsx`) рендерится в `DualPanelManager.tsx`
  (~2472/~2540) только при `source.kind === "local"`; расширяется секцией устройств и рендером
  для `kind === "mtp"`.
- **Копирование:** `fs_copy_entry` c tagged enum `EndpointSpec` (Local/Remote) в
  `commands/fs.rs:504` — добавляется вариант `Mtp`. Директории команда не рекурсирует (UI
  обходит) — модель сохраняется.
- **Отмена/прогресс:** `CancellationToken` (tokio-util) + механизм `Progress`/событий —
  переиспользуются; `fs_cancel_transfer` остаётся единым.
- **Гейтинг записи:** `DirWriteCheck` (`fs_local_check_write_access`) — local-specific; для mtp
  свой лёгкий эквивалент (`writable = !storage.readOnly`).
- **Ошибки:** `FsErrorCode` (`core::fs_error`) расширяется точечно; перевод — i18n по коду
  (`fsErrorText`), toast для ожидаемых сбоев (см. AGENTS.md).
- **Колонки:** per-kind persistance `duoleaf.columns.<kind>` уже поддерживает произвольный kind —
  `mtp` получит свой набор (perms скрыта по умолчанию).

---

## Статус реализации

- **Фаза A:** ядро, пул, discovery, файловые команды, local/remote/MTP-копирование, стриминг
  и `CancellationToken` реализованы.
- **Фаза B:** источник `mtp`, диспетчеризация `services/fs`, секция устройств `DiskSelector`,
  группировка вкладок, DnD, деградации прав/F4 и UI-прогресс с отменой реализованы.
- **Следующая итерация (Фаза C):** поиск, архивы, `dir_size`, hotplug-события, закладки/история,
  а также ручная верификация на реальном телефоне (Linux/macOS/Windows).

## Steps

### Фаза A — Backend (Rust)

**Step A1 — Ядро MTP-подсистемы (`core/mtp/`)**
- `Cargo.toml`: `mtp-rs = "0.17"`; в `[dev-dependencies]` — с фичей `virtual-device`.
- Типы: `DeviceKey` (serial + vid:pid; fallback — usb location при пустом serial), `MtpStorageRef`,
  DTO объектов. Trait-абстракция `MtpDeviceOps` над `mtp_rs::MtpDevice` — для моков в юнит-тестах
  (по образцу `SftpClient`).
- Пул сессий `MtpPool` (`AppState`): keyed по `DeviceKey`, **одно подключение на устройство**
  (ограничение протокола), операции сериализуются семафором/`Arc<Mutex>` (конвенция пула).
  Выселение сессии при `Disconnected`/ошибке.
- Маппинг `mtp_rs::Error` → `FsErrorCode`: новые коды `mtpDeviceBusy` (девайс занят — gvfs/Nautilus),
  `mtpDeviceGone`, `mtpExclusiveAccess` (macOS `ptpcamerad`, через `Error::is_exclusive_access()`);
  остальное — существующие `notFound`/`permissionDenied`/`other`. Не логировать serial
  (секрет-подобный идентификатор).
- Юнит-тесты: пул (переиспользование/выселение), маппинг ошибок, валидация путей.

**Step A2 — Перечисление устройств**
- Команда `mtp_list_devices() -> [{id, manufacturer, model, serial, storages: [{id, label,
  capacityBytes, freeBytes, readOnly}]}]` в `commands/mtp.rs`; регистрация в `lib.rs`.
- Открытие устройства **кратковременное** (имя/хранилища → закрыть), чтобы не монополизировать
  девайс против Nautilus/проводника.
- Тест: virtual-device зарегистрирован через discovery registry → виден в выдаче.

**Step A3 — Файловые команды** (каждая принимает `deviceId, storageId, path`)
- `fs_mtp_list`, `fs_mtp_count_entries`, `fs_mtp_disk_usage`, `fs_mtp_mkdir`, `fs_mtp_rename`,
  `fs_mtp_delete`, `fs_mtp_view` (download → `ViewContent` с лимитом размера как у local-viewer),
  `fs_mtp_check_write_access` (`writable = !storage.readOnly`), `fs_mtp_disconnect`
  («Извлечь» = закрыть сессию пула).
- **`fs_mtp_delete` рекурсирует**: MTP не удаляет непустые папки — листья → папки снизу вверх.
- Rename/move в пределах одного storage — нативный `storage.move` (дёшево, без перекачивания).
- Валидация путей по образцу `is_safe_remote_path` (абсолютный, без `..`); имена ≤ 254 символа.
- Интеграционные тесты против virtual-device (backing-dir): листинг/создание/rename/удаление
  рекурсивное/view/отсутствие девайса → `mtpDeviceGone`.

**Step A4 — Копирование между источниками**
- `EndpointSpec` += `Mtp { deviceId, storageId, path }`; направления mtp↔local, mtp↔remote
  (транзит через память, как remote↔remote), mtp↔mtp.
- Стриминг: `download_windowed` (не держит PTP-сессию — вторая панель живёт) с прогрессом через
  существующий механизм; отмена — `CancellationToken` → mtp `CancelToken`.
- При сбое/отмене upload — удалять partial-объект (`UploadError::partial`).
- Move между разными storage/устройствами = copy + delete исходника.
- Тесты: копия local↔mtp (в обе стороны), отмена посреди передачи, рекурсивный обход UI-уровня.

**Step A5 — Кроссплатформенная проверка сборки**
- `cargo clippy -- -D warnings`, `cargo test` — зелёные.
- `cargo check` на Windows-таргете (mtp-rs тянет свой WPD/COM-стек — возможен второй version
  `windows` crate параллельно с нашим 0.58; зафиксировать совместимость).
- `unsafe_code = "forbid"` не затрагивается (unsafe только внутри зависимостей).

**Dependencies:** A2 → A1; A3 → A1, A2; A4 → A3; A5 → A1–A4. Тесты virtual-device пишутся
параллельно с A3/A4 (железо не требуется).

### Фаза B — Frontend

**Step B1 — Модель источника (`types/panel.ts`)**
- `PanelSource` += `{kind:"mtp"; deviceId; storageId}`; обновить `isPanelSource` (валидация строк),
  `sameSource` (deviceId+storageId), `describeSource` (модель устройства).
- `assertNotPhone`/`LocalOrRemoteSource` не меняются — mtp обслуживается `services/fs`,
  как local/remote.
- Тесты `panel.test.ts`: валидатор (негативные кейсы), sameSource, describeSource.

**Step B2 — Диспетчеризация (`services/fs.ts`)**
- Ветки `source.kind === "mtp"` во всех функциях (listDir, countEntries, makeDir, renamePath,
  deletePath, copyEntries, viewFile…).
- **Деградации:** `setAttrs` для mtp не вызывается; `trashPath` недоступен (только F8);
  сохранение F4 — деградация в read-only `FileViewer` + toast (как remote).
- Тесты `fs.test.ts`: диспетчеризация по kind, деградации, валидация ответов на границе.

**Step B3 — Деградация прав «MTP» (аналог Windows-деградации)**
- Колонка `perms` скрыта по умолчанию для kind `mtp` (per-kind механизм `duoleaf.columns.<kind>`).
- `PropertiesDialog`: блок прав/uid/gid скрыт; mtime показывается; chmod/chown недоступны.
- Гейтинг кнопок удаления/переименования — через `fs_mtp_check_write_access`
  (`useDirWriteCheck` для mtp берёт его вместо local-проверки).

**Step B4 — `DiskSelector`: секция «Устройства»**
- deps += `listMtpDevices: () => Promise<MtpDeviceInfo[]>`; рендер селектора для источников
  `local` **и** `mtp` (сейчас — только local, `DualPanelManager.tsx:2472/2540`).
- Секция «Устройства»: иконка телефона, name = «Model (Manufacturer)» + метка storage;
  подсветка активного устройства по `deviceId:storageId`.
- Клик → новый колбэк `onSelectDevice` → `changeSource(side, {kind:"mtp", …})` + навигация в
  корень storage. Если девайс занят — toast (`mtpDeviceBusy`), источник не меняется.
- **Refresh списка при каждом открытии popover** (сейчас список грузится один раз на маунт —
  hotplug не виден; заодно исправит видимость флешек, подключённых после старта).
- Контекстное меню устройства: «Извлечь» (`fs_mtp_disconnect`).
- i18n-ключи `mtp.*` по образцу `disk.*` (RU/EN): deviceBusy, exclusiveAccess, deviceGone,
  extract, noDevices.
- Тесты `DiskSelector.test.tsx`: секция устройств, клик → `onSelectDevice`, извлечение, refresh
  при открытии, пустой список устройств (секция скрыта).

**Step B5 — Интеграция (`DualPanelManager` и инфраструктура)**
- Группировка вкладок: `tabGroupKey` для mtp = `deviceId:storageId` (по образцу `lib/diskRoot`).
- Persist в `settings/sessionStore`: валидатор `isPanelSource` уже расширен (B1); при
  восстановлении вкладки без телефона листинг вернёт `mtpDeviceGone` → существующий
  error-state панели (без отдельного «unverified»-механизма — подключение к mtp быстрое
  и бездиалоговое).
- DnD: `lib/dragPayload` — допустимый `source` расширяется kind-ом `mtp`.
- История/закладки для mtp-путей — вне MVP (не пишем и не предлагаем).

**Step B6 — Интеграционные UI-тесты**
- `DualPanelManager.test.tsx`: смена источника на телефон (обе панели), группировка вкладок.
  ⚠️ По базе знаний проекта: ассерты «есть/нет строк» скоупить к `panel-list-left/right`
  (глобальный `queryByTestId` ловит вторую панель — она рендерит тот же фейковый листинг).

**Dependencies:** B1 → A3 (контракты команд); B2 → B1; B3 → B2; B4 → B2; B5 → B1–B4;
B6 → параллельно с B-шагами.

### Фаза C — Паритет и полировка (следующая итерация, вне текущего MVP)

- Поиск Alt+F7: реализация `DirLister` над MTP; предупреждение о медленном рекурсивном обходе
  Android (лимиты уже есть у remote-поиска).
- Архивы: mtp как источник/приёмник по транзитной схеме (download → архив локально → upload).
- `dir_size` для mtp-источника.
- Hotplug: подписка на `DeviceEvent` (`StoreRemoved`, `Disconnected`) → Tauri-событие →
  авто-refresh селектора + toast при выдёргивании кабеля.
- Закладки/история для mtp-путей.

### Документация (входит в задачу)

- Глоссарий (`docs/glossary.md`): термины **MTP**, **MTP-источник**, **DeviceKey**,
  **virtual-device**; разграничение с **Phone Link**.
- `docs/ui-conventions.md`: секция устройств в селекторе дисков.
- Подсказки по окружению (в текстах ошибок/README): Linux — udev-правила uaccess из пакета
  libmtp (на desktop-дистрибутивах обычно уже стоят); macOS — `ptpcamerad` держит устройство
  (`Error::is_exclusive_access()` → инструкция).

## Риски и меры

1. **Эксклюзивное подключение:** пока девайс открыт в Duoleaf, Nautilus (gvfs) его не получит
   и наоборот; на macOS `ptpcamerad` перехватывает устройство. → Коды `mtpDeviceBusy` /
   `mtpExclusiveAccess` с понятными текстами и подсказкой; `mtp_list_devices` открывает девайс
   кратковременно.
2. **`mtp-rs` молодая (0.17).** → Изоляция за trait `MtpDeviceOps`, pin версии, весь ввод-вывод
   покрыт virtual-device тестами; замена/апгрейд библиотеки не выйдет за `core/mtp/`.
3. **udev-права на минимальных Linux** (нет правил libmtp → permission denied на USB). →
   Понятная ошибка `permissionDenied` + инструкция в docs.
4. **Windows-сборка:** mtp-rs тянет свой WPD/COM-стек — возможен второй version `windows` crate.
   → `cargo check` на Windows в конце Фазы A (Step A5).
5. **Медленный Android-листинг** (≈1 запрос на папку). → Без рекурсий в MVP-операциях; лимиты/
   предупреждения в Фазе C.
6. **Качество:** `npm run typecheck`, `npm run lint`, `npm run test`, `cargo clippy -- -D
   warnings`, `cargo test` — держать зелёными в конце каждой фазы (AGENTS.md).

## Критерии успеха

- Телефон в режиме «Передача файлов» появляется в секции «Устройства» `DiskSelector` обеих
  панелей (Linux проверяется сразу; Windows/macOS — тот же код, smoke на железе отдельно).
- Выбор устройства → листинг storage; F5 копия телефон↔локально и телефон↔remote работает
  с прогрессом и отменой; F7/rename/F8/F3 работают; F4/корзина/chmod корректно деградируют
  с toast, без крашей.
- Выдёргивание кабеля → ошибка в панели + toast, приложение живо; после переоткрытия селектора
  устройство отсутствует.
- Все проверки AGENTS.md зелёные; новый код покрыт тестами (backend — virtual-device,
  ≥95% основной логики); глоссарий/ui-conventions/план обновлены.
