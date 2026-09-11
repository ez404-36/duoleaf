# План: TLS + расшаренная папка телефона в правой панели

> **Статус: реализовано (MVP, все 19 шагов).** Отклонения от исходного плана:
> 1. `GET /api/phone/fetch` (HTTP от ПК) не нужен — ПК обращается через Tauri-команды
>    `phone_link_phone_dir` / `phone_link_fetch_phone_file` (прямой доступ к `ServerState`).
> 2. Доставка заданий телефону — poll-очередь `GET /api/phone/poll` (телефон не получает
>    Tauri-события), вместо событий по SSE.
> 3. `PhoneLost` не эмитится backend-ом: детект дисконнекта телефона без heartbeat невозможен;
>    очистка состояния расшаренной папки происходит по событию `stopped`.
> 4. Событие `phoneLink://event` c `kind: "phoneDirListed"` — снимок-дерево
>    `{ root, dirs: Record<rel, PhoneEntry[]> }` (рекурсия по выбору пользователя).
> 5. Step-up подтверждение fingerprint: на ПК показывается fingerprint в диалоге
>    (`phoneLink.fingerprint`); сверка на стороне телефона отложена.

## Goal

Дать пользователю Duoleaf на ПК возможность **read-only видеть папку
телефона в правом окне** и **копировать** файлы с телефона на ПК. Папка
выбирается один раз на телефоне (через File System Access API), её
содержимое стримится через существующий HTTP-канал Phone Link.

Обратное направление (ПК → телефон, запись/удаление/перемещение) **не
входит в этот план** — у браузера на телефоне нет агентного доступа к ФС,
только к handle выбранной папки (read + read-запись детей). Запись через
upload в песочницу ПК уже работает (план «передача-файлов-телефон-пк»).

## Зачем это нужно (проблема)

- Сейчас Phone Link асимметричен: телефон может слать файлы на ПК через
  upload, а ПК видит только список файлов из **песочницы** (локальная
  папка на ПК, выбранная в диалоге). Это не «посмотреть ФС телефона».
- Запрос пользователя: «можно ли файловую систему телефона показывать
  в правом окне» — реалистично, если развернуть канал в обратную сторону.

## Почему TLS

File System Access API (`showDirectoryPicker`, `FileSystemDirectoryHandle`)
требует **secure context** — это указано в спецификации W3C и реализовано
во всех браузерах (Chrome 86+, Firefox 111+, Safari 16.4+). Secure context:

- `https://` (любой сертификат, в т.ч. самоподписанный, **после доверия**);
- `http://localhost` / `http://127.0.0.1`;
- `http://<private-ip>` — **НЕ secure context** в Chrome/Safari/Firefox.

Сейчас канал Phone Link работает по `http://<LAN-ip>:<port>`. На iOS Safari
(где основная масса мобильных пользователей) FSA **не работает** без TLS.
Это значит:

- на iOS без TLS: расшаривание папки невозможно;
- на Android Chrome 86+ без TLS: работает только для файлов, открытых
  через `<input type=file>`, но `showDirectoryPicker` (папка целиком)
  тоже требует secure context.

Решение — TLS с самоподписанным сертификатом. QR-код вёдёт на
`https://<ip>:<port>/#tk=…`. На телефоне пользователь один раз тапает
«Довериться сертификату» в системном предупреждении — после этого
secure context есть и FSA доступен.

## Решения пользователя

1. **Канал работает ТОЛЬКО по HTTPS.** Опция «вернуться на HTTP»
   отсутствует: она ломает фичу на iOS. Совместимость с HTTP-окружениями
   не наша цель — это файлообменник в LAN.
2. **Самоподписанный сертификат, не CA.** Корпоративный CA/PKI — overkill
   для MVP; самоподписанный + одноразовое «Довериться» на устройстве —
   приемлемый UX.
3. **Сертификат выписывается на лету при старте канала**, не хранится
   между сессиями. Причины: (а) самоподписанный сертификат, привязанный
   к LAN-IP конкретной машины, не имеет смысла носить между машинами;
   (б) приватный ключ не должен лежать на диске; (в) iOS/Android кэшируют
   сертификаты по fingerprint, и если IP изменился — нужна новая
   «Довериться». Ротация fingerprint ломает кэш.
4. **Один корневой CA на машину, генерация leaf-сертификата под текущие
   LAN-IP при старте.** Альтернатива (один self-signed leaf на каждый
   старт) тоже работает, но fingerprint ротируется чаще → больше
   «Довериться» на устройствах. **CA+leaf** фиксирует fingerprint CA,
   он кэшируется один раз.
5. **iOS Safari: handle `showDirectoryPicker` живёт только в текущей
   сессии** (нет OPFS). Каждое новое сканирование QR — пользователь
   должен заново выбрать папку. **Android Chrome: handle персистится
   через OPFS по Origin** — повторные визиты работают без перевыбора.
   Документируем это как поведение платформы.
6. **`POST /api/phone/list` со стороны webui (телефон → сервер).**
   Телефон сам стримит листинг выбранной папки в Rust. Сервер хранит
   последний снимок и рассылает подписчикам через событие
   `phoneLink://event` (поле `kind="phoneDirListed"`). Это **обратное
   направление** канала событий — расширяет существующий one-way
   (Rust → webview) до two-way.

## Архитектурный контекст

```
                  ┌──────────────────────────────────┐
                  │        Rust (Tauri backend)     │
                  │                                  │
   ┌────────┐     │  ┌─────────────────────────┐   │      ┌──────────────────┐
   │  ПК    │ ◄──►│  │  axum-server (HTTPS)    │   │      │ Телефон (Chrome/ │
   │ webview│     │  │  /api/upload, /api/list │   │ ◄──► │ Safari webview)  │
   │(Dual-  │     │  │  /api/phone/list (NEW) │   │      │ showDirectory-   │
   │Panel-  │     │  │  /api/phone/get (NEW)  │   │      │ Picker → POST    │
   │Manager)│     │  └─────────────────────────┘   │      │ → перечитка      │
   └────────┘     │  ┌─────────────────────────┐   │      └──────────────────┘
        ▲          │  │ TLS: rustls + rcgen     │   │              ▲
        │          │  │ CA на машину + leaf на  │   │              │
        │          │  │ актуальные LAN-IP/SAN  │   │              │
        │          │  └─────────────────────────┘   │              │
        │          │  ┌─────────────────────────┐   │              │
        └──────────┤  │ PhoneLinkState          │   │              │
       phoneLink://  │ (новое состояние:       │   │              │
         event       │  phone dir snapshot)    │   │              │
                   │ └─────────────────────────┘   │              │
                   └──────────────────────────────────┘
                                  ▲
                                  │ phoneLink://event
                                  │ + new event phoneDirListed
                                  │   (рассылается подписчикам)
```

Канал событий `phoneLink://event` уже работает в одну сторону (Rust →
webview ПК). Шаг обратного канала — **двунаправленный**: телефон POST-ит
листинги в Rust, Rust рассылает их всем подписчикам через тот же канал.

## HTTP-контракт

### Существующее (без изменений)

- `GET /` → HTML-страница телефона (с `https://`).
- `GET /api/health` → 200 JSON `{ app, version, host, idleSecs }`.
- `POST /api/upload?name=…&path=…` → body: файл → 200 JSON `{ finalName, finalPath, bytes }`.
- `GET /api/list?path=…` → 200 JSON `{ entries: [{ name, kind, size }] }`.
- `GET /api/download?path=…&tk=…` → 200 octet-stream.
- `POST /api/zip` → 200 octet-stream (zip-архив).

### Новое

- `POST /api/phone/list` (телефон → Rust) — auth: `Bearer TOKEN`.
  Body: `{ entries: FileEntry[], root: string, dir: string }`.
  Семантика: телефон сообщает «вот листинг текущей выбранной папки».
  Сохраняется в `PhoneLinkState.phone_dir_snapshot`.
  → 204 No Content (тело ответа пустое).
  → 401 если токен неверный.

- `GET /api/phone/list` (ПК-frontend → Rust) — auth: `Bearer TOKEN`
  (или прямой HTTP из ПК-окна, если проксируем).
  → 200 JSON `{ entries, root, dir, available }`.
  `available = false` если телефон ещё ничего не прислал.

- `GET /api/phone/get?path=…` (ПК-frontend → Rust) — auth: `Bearer TOKEN`.
  → 302 Redirect на новый внутренний эндпоинт `/api/phone/fetch/<id>?path=…`,
    который по `id` (UUID snapshot-а) перенаправляет телефон на скачивание
    нужного файла. Телефон, получив redirect, читает файл из своего
    FileSystemDirectoryHandle через `getFileHandle(name).getFile()`
    и стримит байты обратно через `POST /api/phone/stream` с тем же токеном.
    Альтернатива: **проще** — ПК запрашивает у телефона отдельный файл
    через тот же `POST /api/phone/fetch` (one-shot per file).

  **Упрощённая схема:** ПК просит у телефона файл, телефон стримит
  байты через тот же HTTP-канал в Rust, Rust проксирует в ПК.

  - `POST /api/phone/fetch` (ПК-frontend → Rust) — body: `{ path }`,
    200-stream: octet-stream с `Content-Disposition: attachment; filename=…`.
    Backend: отправляет сообщение телефону через in-memory channel
    (см. ниже), телефон читает файл и стримит байты обратно. Это
    синхронный request/response с буферизацией в `tokio::sync::oneshot`.

  **Итоговый контракт `/api/phone/fetch`:**
  1. ПК отправляет POST `{ path }` → Rust.
  2. Rust проверяет, что телефон расшарил папку (snapshot есть) и
     `path` лежит внутри `snapshot.root` (sandbox-style).
  3. Rust создаёт `oneshot::Receiver<Vec<u8>>` и `Sender`, кладёт в
     `PendingFileFetch { path, response_sender }`.
  4. Rust эмитит событие `phoneLink://event` с `kind: "phoneFileRequested"`
     и `requestId`.
  5. Телефон (webui) получает событие, делает `getFileHandle(name).getFile()`,
     читает байты, шлёт `POST /api/phone/stream/{requestId}` с body.
  6. Rust находит PendingFileFetch по requestId, отдаёт байты в канал,
     HTTP-handler завершает ответ с этими байтами.
  7. Таймаут 30 секунд (мобил может уйти в фон) → 504.

- `POST /api/phone/stream/{requestId}` (телефон → Rust) — body: raw bytes.
  → 204 если найден requestId и байты получены.

**Размер файла.** iOS Safari `showDirectoryPicker` не даёт getFile()-у
точный размер до чтения. Для прогресс-бара на ПК можно передавать
`Content-Length` в событии `phoneFileRequested`. Не критично для MVP
(один файл, без прогресса).

### Событие `phoneLink://event` — новые kind

```ts
| { kind: "phoneDirListed"; root: string; dir: string; entries: PhoneEntry[]; }
| { kind: "phoneFileRequested"; requestId: string; path: string; }
| { kind: "phoneLost"; }    // телефон закрыл вкладку / disconnected
```

`PhoneEntry` зеркалит `FileEntry`: `{ name, kind, size }`.

## Security

1. **TLS: rustls + rcgen.** Без внешнего openssl — `rcgen` генерирует
   X.509 в Rust, `rustls` хранит ключи в памяти. Не сохраняем на диск.
2. **Корневой CA на машину:** при первом запуске `PhoneLinkService`
   проверяет `~/.config/duoleaf/phone-link-ca.pem`. Если нет — генерирует
   (CN=`Duoleaf Phone Link CA`, validity=10 лет). Если есть — загружает.
   Этот CA подписывает leaf-сертификат при старте канала.
3. **Leaf-сертификат:** CN=`Duoleaf Phone Link`, SAN=`DNS:localhost,
   IP:<все текущие LAN-IP>`. Validity=1 год. Генерируется при каждом
   старте канала, в памяти.
4. **Токен:** как сейчас — 128-бит base64url, в URL-фрагменте `#tk=…`
   (не уходит в запросы) + `?tk=` для прямых ссылок. Constant-time compare.
5. **Песочница для /api/phone/list:** Rust хранит «последний снимок»
   листинга, отправленного телефоном. Все path-based запросы
   (`/api/phone/fetch?path=…`) проверяются на вхождение в
   `snapshot.root`. Без snapshot — 404.
6. **Правая панель (phone-source) — read-only на уровне UI:** нет
   операций удаления/создания/переименования. Кнопки скрыты.
7. **Предупреждение о самоподписанном сертификате:** в PhoneLinkDialog
   — инструкция «На телефоне появится предупреждение о сертификате.
   Это нормально для локального канала. Подтвердите доверие один раз,
   fingerprint вашего ПК запомнится.»
8. **Срок жизни токена** — по-прежнему до стоп-канала / idle-автостопа.
9. **Приватный ключ CA** — под chmod 0600, не экспортируется.

## Steps

### Backend (Rust)

**Step 1 — `tls.rs`: корневой CA + leaf-сертификат**
- `pub struct TlsMaterial { ca_cert_pem: String, leaf_cert_chain: Vec<CertificateDer>, leaf_key: PrivateKeyDer }`.
- `pub fn load_or_create_ca() -> Result<…, TlsError>`: читает
  `~/.config/duoleaf/phone-link-ca.pem`, если нет — генерирует через
  `rcgen::Certificate::generate_self_signed`.
- `pub fn issue_leaf(ca: &Ca, sans: &[IpAddr]) -> Result<TlsMaterial, TlsError>`:
  генерирует leaf на 1 год, SAN=IP-адреса.
- Тесты: сериализация/десериализация PEM, fingerprint не меняется при
  повторном выпуске leaf (CA fingerprint фиксирован), SAN содержит
  все запрошенные IP.

**Step 2 — axum-server TLS-listener**
- Заменить `tokio::net::TcpListener` в `server::serve` на
  `axum_server::tls_rustls::RustlsConfig::from_config(…)` + `bind`.
- `rustls::ServerConfig::builder().with_no_client_auth().with_single_cert(chain, key)`.
- Fallback: если TLS-настройка упала (CA-файл битый) — вернуть
  `PhoneLinkStartError::TlsSetup` (новый код ошибки `phoneLinkTlsSetup`).
- Тест: `serve` поднимается на 127.0.0.1:0 с TLS, `reqwest` с
  `danger_accept_invalid_certs(true)` доходит до /api/health и получает 200.

**Step 3 — Новые коды ошибок и QR/URL**
- `FsErrorCode::PhoneLinkTlsSetup` (новый).
- В `PhoneLinkStatus`/`PhoneLinkEndpoint`: схема URL — `https://`,
  `qr_svg` и `url` используют `https`. В JSON-ответе команды
  `phone_link_status` появляется поле `tlsFingerprint: string`
  (sha256 от DER leaf-сертификата) — для UI показать пользователю.

**Step 4 — Хранилище `PhoneDirSnapshot`**
- `pub struct PhoneDirSnapshot { root: String, dir: String, entries: Vec<PhoneEntry>, ts: SystemTime }`.
- Хранится в `PhoneLinkService.inner` под `Arc<Mutex<Option<...>>>` —
  один снимок на канал (read-only, обновляется на каждое сообщение от
  телефона).
- `phoneDirAvailable() -> bool`.
- `takePhoneDir() -> Option<PhoneDirSnapshot>` — для команды.

**Step 5 — `/api/phone/list` (двунаправленный канал событий)**
- Backend хранит `tokio::sync::mpsc::Sender<PhoneEvent>` на канал.
- `POST /api/phone/list` принимает JSON, обновляет snapshot,
  эмитит событие `phoneLink://event` с `kind: "phoneDirListed"`.
- Эмиссия через `state.emit(PhoneLinkEvent::PhoneDirListed { ... })`.
- Тест: двусторонний сценарий через `tower::ServiceExt::oneshot`
  + проверка событий.

**Step 6 — `/api/phone/fetch` с request-response через oneshot**
- `pending_fetches: Arc<Mutex<HashMap<Uuid, oneshot::Sender<Vec<u8>>>>>`
  на `PhoneLinkService`.
- POST от ПК: проверить path внутри snapshot.root (sandbox),
  зарегистрировать oneshot, эмитить `phoneFileRequested { requestId,
  path }`, ждать ответа с таймаутом 30 с.
- `POST /api/phone/stream/{requestId}` от телефона: найти oneshot,
  отдать байты.
- Таймаут → 504, ошибка событием `phoneFetchFailed`.
- Тест: один полный цикл fetch через mock webui.

**Step 7 — PhoneLost (опционально, post-MVP)**
- При остановке канала сбрасывается snapshot, эмитится событие
  `phoneLink://event` с `kind: "phoneLost"`. UI чистит правую панель.

### Frontend (webui на телефоне)

**Step 8 — Кнопка «Поделиться папкой с ПК»**
- В существующем upload-блоке webui добавить кнопку рядом с
  «Выбрать файлы» / «Камера»: «Поделиться папкой».
- По клику: `if ('showDirectoryPicker' in window) { … } else { error }`.
- `const dirHandle = await window.showDirectoryPicker({ mode: 'read' });`
- Сохранить handle в window (на время жизни вкладки).
- Сразу после выбора — POST листинг первого уровня, получить
  snapshot. UI: «папка расшарена: {name}».
- При неактивной вкладке / новом сканировании QR — handle теряется,
  кнопка запрашивает заново.

**Step 9 — Периодическая перечитка**
- При смене cwd на стороне телефона (юзер открыл подпапку внутри handle)
  → POST новый листинг. Но FSA handle даёт **только корневую выбранную
  папку**; подпапки открываются через `dirHandle.getDirectoryHandle(name)`.
- **MVP: рефреш по таймеру 5 секунд** + ручная кнопка «Обновить».
  Подпапки пока не показываем (read-only одного уровня). Либо — если
  поддержка FSA + рекурсия несложна — добавим на следующей итерации.

**Step 10 — Стриминг файла по запросу ПК**
- Подписка на `phoneLink://event` уже работает (через `listen`).
- Новый обработчик: `kind: "phoneFileRequested"` →
  `await fetchFileFromHandle(path)`, где
  `getFileHandle(path).getFile()` + `await file.arrayBuffer()` +
  `POST /api/phone/stream/{requestId}`.

**Step 11 — Отображение состояния TLS на UI**
- В шапке webui, если URL не https (для отладки) — warning-полоса.
- Если FSA API недоступен — текст «Ваш браузер не поддерживает
  расшаривание папки».

### Frontend (Tauri-окно на ПК)

**Step 12 — PanelSource.kind = "phone"**
- Расширить `types/panel.ts`: `| { kind: "phone" }`.
- `isPanelSource` / `sameSource` / `describeSource` — обработать новый
  вариант (`describeSource` → "Телефон").
- `LOCAL_SOURCE` остаётся, добавляется `PHONE_SOURCE: PanelSource = { kind: "phone" }`.

**Step 13 — DualPanelDeps + новые команды**
- Расширить `DualPanelDeps`:
  - `loadPhoneDir(): Promise<{ entries: PhoneEntry[], available: boolean, root: string | null }>`.
  - `fetchPhoneFile(path: string, onProgress?: (bytes: number) => void): Promise<Blob>`.
- Реализация по умолчанию: `invokeCommand("phone_link_get_status")` +
  `phone_link_fetch_file` (новые команды Tauri).

**Step 14 — Tauri-команды**
- `phone_link_phone_dir_status() -> { entries, available, root }`
  (проксирует snapshot из backend).
- `phone_link_fetch_phone_file(path) -> Vec<u8>` (синхронно дёргает
  `/api/phone/fetch` через `reqwest` с тем же токеном).
- Регистрация в `lib.rs`.

**Step 15 — UI: правая панель с phone-source**
- В DualPanelManager: `phone-source` можно выбрать через DiskSelector
  или HostSelector (или отдельный переключатель в шапке).
- FilePanel: проверка `source.kind === "phone"` — read-only режим:
  скрыть «Создать папку», «Удалить», «Переименовать», drag-source.
  Кнопки копирования (F5) работают только в направлении phone→local
  (читаем с телефона, пишем на локальную сторону).

**Step 16 — PhoneLinkDialog: индикатор состояния**
- Событие `phoneDirListed` → диалог показывает «Телефон расшарил
  папку: /DCIM/Camera (12 файлов)».
- Событие `phoneLost` → «Канал закрыт, расшаренная папка недоступна».
- Кнопка «Открыть правую панель на телефоне» в диалоге (после расшаривания).

**Step 17 — Копирование**
- local→phone: уже работает (upload). Нужно только проверить,
  что путь назначения `path` валиден — для phone-источника не
  применимо, copyEntries не должна пытаться писать в phone.
- phone→local: новый flow — на стороне ПК `fetchPhoneFile(path)` →
  временный путь → `copyEntries` из temp в целевую local-папку.
  Это делается в `usePanel.copyEntries` через `deps.fetchPhoneFile`.
- На UI: контекстное меню / F5 / drag-drop — определяют «источник»;
  если источник=phone, target должен быть local. Это уже частично
  работает через `sameSource` проверки, но нужно явно запретить
  phone→phone и phone→remote.

### Документация

**Step 18** — обновить `docs/glossary.md` (Phone Link, добавить «Расшаренная
папка телефона»); `docs/ui-conventions.md` (секция «Правая панель:
phone-источник»); README в корне (если есть — секция «Телефон как
вторая панель»); `docs/issues/долгий-старт-tauri-dev-белый-экран.md` —
закрыть ссылкой на эту фичу.

### Проверка

**Step 19** — `npm run typecheck`, `npm run lint`, `npx vitest run`,
`cargo clippy --all-targets -- -D warnings`, `cargo test`, `npm run build`.
Ручной E2E: Android Chrome → выбрать папку → проверить в правом окне
Duoleaf на ПК → скопировать файл с телефона на ПК. То же с iOS Safari
(каждый раз перевыбор папки). Отзыв разрешения в системе → `phoneLost`.

## Risks

1. **UX доверия к сертификату** (высокий): iOS Safari предупреждает
   «Этот сайт не защищён» при первом заходе. Если пользователь не
   нажмёт «Довериться» — фича не работает. Митигация: понятная
   инструкция в PhoneLinkDialog + короткое видео/скриншоты в docs.
2. **Сложность отладки TLS** (средний): в LAN часто настроены
   файрволы/антивирусы, которые блокируют 443 или модифицируют трафик.
   Митигация: тесты на self-signed + логирование handshake-failures.
3. **Handle потерян при закрытии вкладки** (низкий): iOS Safari
   закрывает фоновые вкладки через 30 с — пользователь возвращается,
   handle уже неактивен. Митигация: автоопределение по `getFileHandle()`
   и запрос повторного выбора.
4. **Большие файлы через `/api/phone/fetch`** (средний): oneshot
   буферизует весь файл в памяти. Для 100 МБ это 100 МБ RAM на
   канал. Митигация: лимит `max_fetch_bytes = 256 МБ`, явная ошибка
   для большего; в перспективе — chunked-streaming через
   bidirectional mpsc вместо oneshot.
5. **Совместимость с существующими клиентами** (высокий): если у
   пользователя уже сохранён fingerprint старого самоподписанного
   сертификата (из dev-режима до фикса), он будет отвергнут. В плане
   **фиксируем CA на машину** (Step 1) — fingerprint CA не меняется
   между запусками → ранее доверенный CA сохраняет доверие.
6. **FSA на Firefox** (низкий): Firefox 111+ поддерживает FSA, но
   `showDirectoryPicker` доступен только в secure context. Тот же
   путь, что и для Chrome. iOS-версия Firefox не поддерживает FSA —
   будет показан «ваш браузер не поддерживает».
7. **Race condition при request-response** (средний): если телефон
   не ответил в 30 с — таймаут. UI ПК получает 504. Телефон может
   потом всё-таки ответить — backend должен корректно закрывать
   pending oneshot без паники (использовать `tokio::select!` с
   `tokio::time::timeout`).

## Success Criteria

1. `cargo test` — 700+ тестов (с добавленными TLS + phone-panel).
2. `npx vitest run` — 1900+ тестов (с добавленными webui-FSA +
   panel-frontend).
3. Android Chrome: после тапа «Довериться» в системном предупреждении,
   кнопка «Поделиться папкой» показывает выбор папки ОС, листинг
   появляется в правом окне Duoleaf на ПК. F5 (или контекстное меню
   «Копировать») переносит файл на локальную сторону.
4. iOS Safari: то же, но папку нужно выбирать при каждом визите по QR.
5. Без TLS-варианта фичи нет (iOS-юзер видит явное объяснение).
6. Существующие сценарии (upload, download, zip, idle-autostop,
   targetMissing) не сломаны.
7. Никаких синхронных блокирующих вызовов в `#[tokio::test]`
   (см. известную проблему проекта — `as any`/async tests).
8. Производительность: список из 100 файлов от телефона появляется
   в правой панели за < 1 с. Копирование 10 МБ файла — за < 5 с.
