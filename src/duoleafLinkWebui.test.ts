/**
 * Контракт-тест встроенной страницы `webui` (HTML+JS).
 *
 * Полноценный функциональный тест (загрузка HTML в jsdom, эмуляция
 * `fetch`/`XMLHttpRequest`, фейковый сервер) дал бы здесь больше шума, чем
 * ценности: внутренности `webui.html` меняются редко, а ключевые UX-сценарии
 * уже покрыты cargo-тестами сервера (`upload_roundtrip_and_events`,
 * `upload_respects_path_into_subdirectory`, …).
 *
 * Этот тест ловит обратный регресс корневого бага: телефон загружал файлы
 * всегда в корень песочницы, потому что клиент не передавал текущую папку
 * в `/api/upload?path=…`. Контракт — `xhr.open(...)` на POST `/api/upload`
 * ОБЯЗАН содержать `path=` с текущим cwd. Если кто-то рефакторит webui и
 * потеряет параметр — этот тест падает, без поднятия сервера.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Тест живёт в `src/`, актив `src-tauri/...` — резолвим от файла теста,
// не от cwd, чтобы путь не зависел от того, откуда запущен vitest.
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const WEBUI = readFileSync(
  resolve(ROOT, "src-tauri/src/core/duoleaf_link/assets/webui.html"),
  "utf8",
);

describe("duoleaf_link webui", () => {
  it("грузится встроенной константой PAGE", () => {
    expect(WEBUI).toContain("<title>Duoleaf Link</title>");
    // Базовая разметка блоков upload/листинга файлов.
    expect(WEBUI).toContain('id="drop"');
    expect(WEBUI).toContain('id="files"');
    expect(WEBUI).toContain('id="crumbs"');
    // Канал работает с любым устройством (телефон/планшет) — формулировки
    // без привязки к «телефону».
    expect(WEBUI).not.toMatch(/[Тт]елефон|Phone/);
  });

  it("upload шлёт /api/upload с cwd в параметре path", () => {
    // Защита от регрессии: вызов POST /api/upload обязан нести path=<cwd>.
    // Конкретная форма URL собирается конкатенацией — ищем смысловой фрагмент.
    expect(WEBUI).toMatch(/\/api\/upload\?/);
    expect(WEBUI).toMatch(/encodeURIComponent\(file\.name\)/);
    expect(WEBUI).toMatch(/encodeURIComponent\(cwd\)/);
    expect(WEBUI).toContain("&path=");
  });

  it("листинг передаёт path для cwd", () => {
    expect(WEBUI).toContain("/api/list?path=");
  });

  it("токен идёт в Authorization (Bearer) и в ?tk= (прямые ссылки)", () => {
    expect(WEBUI).toContain('Bearer " + TOKEN');
    expect(WEBUI).toContain('&tk=" + TOKEN');
  });

  it("отображает текущую папку для upload (чтобы выбор был виден)", () => {
    // Хинт «→ <cwd>» должен обновляться в loadDir. Контракт — имя функции
    // и место его вызова, иначе приём файлов в подпапку был бы невидим.
    expect(WEBUI).toMatch(/t-upTarget|upTarget/);
    expect(WEBUI).toMatch(/T\.upTarget\(cwd\)/);
  });

  it("скачивание использует XHR с прогрессом (не fetch/blob / location.href)", () => {
    // Защита от регрессии: phone→PC уже использует upload.onprogress через XHR,
    // а PC→phone был на fetch/blob и location.href — без onprogress. Теперь
    // единый путь через `downloadViaXhr`: должен быть `xhr.onprogress`,
    // `xhr.responseType = "blob"`, `<a download>` сохранения, и НЕ быть
    // голого `location.href = "/api/download..."` или `api(...).then(r.blob())`.
    expect(WEBUI).toMatch(/function\s+downloadViaXhr/);
    expect(WEBUI).toMatch(/xhr\.onprogress\s*=\s*function/);
    expect(WEBUI).toMatch(/xhr\.responseType\s*=\s*"blob"/);
    expect(WEBUI).toMatch(/a\.download\s*=/);
    expect(WEBUI).not.toMatch(/location\.href\s*=\s*"\/api\/download/);
    expect(WEBUI).not.toMatch(/return\s+r\.blob\(\)/);
  });

  // Регрессия: `getElementById("shareState")` ссылался на несуществующий id
  // (в разметке — `t-shareState`). TypeError на месте первого присваивания
  // textContent обрывал весь inline-скрипт: кнопка «Поделиться папкой»
  // оставалась без обработчика, poll-цикл и браузер файлов ПК не запускались,
  // при этом upload-секция (обвязка выше по коду) продолжала работать —
  // дефект был почти невидим. Контракт: каждый id из `getElementById("…")`
  // обязан существовать в разметке.
  it("каждый getElementById ссылается на существующий id в разметке", () => {
    const referenced = [...WEBUI.matchAll(/getElementById\("([^"]+)"\)/g)].map((m) => m[1]);
    expect(referenced.length).toBeGreaterThan(0);
    for (const id of referenced) {
      expect(WEBUI, `getElementById("${id}") не найден в HTML`).toContain(`id="${id}"`);
    }
  });

  // Диагностика реального кейса: выбор папки на телефоне мог молча не
  // завершаться (частичная реализация FSA / перезагрузка страницы в момент
  // выбора). Страница обязана показывать статус каждого шага — тап, выбор,
  // чтение, отправка, готово — и не умирать молча на синхронном исключении.
  it("расшаривание сообщает статус каждого шага и ловит синхронные ошибки", () => {
    expect(WEBUI).toMatch(/shareOpening/);
    expect(WEBUI).toMatch(/sharePicked/);
    expect(WEBUI).toMatch(/shareReading/);
    expect(WEBUI).toMatch(/shareSending/);
    expect(WEBUI).toMatch(/shareOk/);
    expect(WEBUI).toMatch(/try\s*\{[\s\S]*showDirectoryPicker[\s\S]*\}\s*catch/);
  });

  // Спиннер на время выбор→чтение→отправка: в Chrome на большой папке
  // страница «повисала» без признаков жизни (реальный отзыв пользователя).
   it("показывает спиннер, пока идёт выбор/чтение/отправка папки", () => {
     expect(WEBUI).toMatch(/id="shareSpin"/);
     expect(WEBUI).toMatch(/@keyframes\s+spin/);
     // Спиннер скрыт по умолчанию и переключается hidden-ом на границах потока.
     expect(WEBUI).toMatch(/\.spin\[hidden\]\s*\{\s*display:\s*none/);
     expect(WEBUI).toMatch(/shareSpin\.hidden\s*=\s*false/);
   });

  // Реальный кейс: токен ротируется на каждый старт канала, порт —
  // фиксированный, поэтому старая вкладка устройства открывается, но все
  // запросы получают 401. Страница обязана различать 401 («ссылка устарела —
  // откройте свежую из приложения») от сетевого offline.
  it("401 помечается как устаревшая ссылка с actionable-подсказкой (ru/en)", () => {
    expect(WEBUI).toMatch(/r\.status === 401/);
    expect(WEBUI).toMatch(/staleLink = true/);
    expect(WEBUI).toMatch(/function showStaleLink/);
    expect(WEBUI).toMatch(/stale: "ссылка устарела"/);
    expect(WEBUI).toMatch(/stale: "link is stale"/);
    expect(WEBUI).toMatch(/Откройте свежую ссылку из приложения/);
    expect(WEBUI).toMatch(/Open the fresh link from the app/);
  });

  it("TV Mode подключается по /tv через код сопряжения, а не токен в URL", () => {
    expect(WEBUI).toContain('id="tvPair"');
    expect(WEBUI).toContain('id="tvCode"');
    expect(WEBUI).toMatch(/TV_MODE\s*=.*pathname/);
    expect(WEBUI).toContain('"/tv"');
    expect(WEBUI).toContain('"/api/tv/pair"');
    // Pairing обменивает код на токен; сам токен не попадает в адрес страницы.
    expect(WEBUI).toMatch(/TOKEN\s*=\s*result\.body\.token/);
    expect(WEBUI).toMatch(/tv-pairing/);
    expect(WEBUI).toMatch(/body\.tv\s+/);
    // Директории доступны пульту: фокус + Enter/Space, не только click.
    expect(WEBUI).toMatch(/nm\.tabIndex\s*=\s*0/);
    expect(WEBUI).toMatch(/nm\.setAttribute\("role",\s*"button"\)/);
    expect(WEBUI).toMatch(/e\.key === "Enter" \|\| e\.key === " "/);
    // На ТВ не показываем «Поделиться папкой»: partial FSA мгновенно падает
    // и выглядит как мигающее сообщение. Передача из ТВ-хранилища — будущий
    // companion-клиент, а не браузерный share.
    expect(WEBUI).toContain('id="shareSection"');
    expect(WEBUI).toMatch(/shareSection"\)\.hidden\s*=\s*true/);
    expect(WEBUI).toMatch(/drop"\)\.hidden\s*=\s*true/);
    // Место сохранения выбирает браузер; страница обязана объяснить это сразу
    // и повторить в статусе успешной загрузки.
    expect(WEBUI).toMatch(/менеджер загрузок/);
    expect(WEBUI).toMatch(/T\.tvSaved/);
    expect(WEBUI).toMatch(/if\s*\(!TV_MODE\)\s*\{\s*document\.getElementById\("t-upTarget"\)\.textContent\s*=\s*T\.upTarget\(cwd\);/);
  });
});
