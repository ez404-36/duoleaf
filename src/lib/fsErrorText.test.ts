import { describe, expect, it } from "vitest";
import { translate } from "@/i18n";
import type { Locale } from "@/i18n";
import { FS_ERROR_CODES, FsError } from "@/types/fsError";
import type { FsErrorCode, FsErrorParams } from "@/types/fsError";
import type { Translate } from "./fsErrorText";
import { fsErrorCodeText, fsErrorPayloadText, fsErrorText } from "./fsErrorText";

/** Реальный переводчик локали (как `useSettings().t`). */
function tFor(locale: Locale): Translate {
  return (key, params) => translate(locale, key, params);
}

const ru = tFor("ru");
const en = tFor("en");

/** Все коды, кроме `other` — у них обязана быть формулировка. */
const NAMED_CODES = FS_ERROR_CODES.filter((c): c is Exclude<FsErrorCode, "other"> => c !== "other");

/**
 * Полный набор параметров для каждого кода: то, что backend реально кладёт в
 * `CommandError.params`. Таблица исчерпывающая по типу — новый код без записи
 * здесь не скомпилируется, и его шаблон не останется без проверки подстановки.
 */
const PARAM_SAMPLES: Readonly<Record<Exclude<FsErrorCode, "other">, FsErrorParams>> = {
  permissionDenied: {},
  notFound: {},
  notADirectory: {},
  alreadyExists: {},
  directoryNotEmpty: {},
  sshAuthFailed: {},
  sshHostKeyUnknown: { fingerprint: "SHA256:abc" },
  sshHostKeyChanged: { fingerprint: "SHA256:new", knownKeyType: "ssh-ed25519" },
  sshKeyLoadFailed: {},
  sshHostNotFound: { alias: "web" },
  sshNoHome: {},
  sshInvalidAlias: { alias: "a b" },
  sshAliasExists: { alias: "web" },
  sshAliasNotFound: { alias: "ghost" },
  archiveUnknownFormat: { name: "bad.rar" },
  archiveSourceMissing: { path: "/srv/gone" },
  archiveUnsafeEntry: { path: "../../etc/passwd" },
  searchInvalidPattern: {},
  duoleafLinkAlreadyRunning: {},
  duoleafLinkNoNetwork: {},
  duoleafLinkStartFailed: {},
  duoleafLinkPortInUse: { port: "46000" },
  duoleafLinkInvalidPort: { port: "80" },
  mtpDeviceBusy: {},
  mtpDeviceGone: {},
  mtpExclusiveAccess: {},
  insufficientStorage: {},
  invalidPath: {},
};

describe("fsErrorCodeText", () => {
  it("каждый именованный код переводится непустым текстом в обеих локалях", () => {
    for (const code of NAMED_CODES) {
      expect(fsErrorCodeText(code, ru)).toBeTruthy();
      expect(fsErrorCodeText(code, en)).toBeTruthy();
    }
  });

  it("перевод отличается между локалями (ключ реально в словаре)", () => {
    // Защита от ситуации «ключ отсутствует и translate вернул сам ключ».
    expect(fsErrorCodeText("permissionDenied", ru)).toBe("Нет доступа");
    expect(fsErrorCodeText("permissionDenied", en)).toBe("Access denied");
    expect(fsErrorCodeText("notFound", ru)).toBe("Путь не найден");
    expect(fsErrorCodeText("notFound", en)).toBe("Path not found");
  });

  it("ни один перевод не является сырым ключом сообщения", () => {
    for (const code of NAMED_CODES) {
      expect(fsErrorCodeText(code, ru)).not.toMatch(/^fsError\./);
      expect(fsErrorCodeText(code, en)).not.toMatch(/^fsError\./);
    }
  });

  it("other не имеет своей формулировки (нужен технический текст)", () => {
    expect(fsErrorCodeText("other", ru)).toBeNull();
    expect(fsErrorCodeText("other", en)).toBeNull();
  });

  // Главная проверка расширения схемы: ни один шаблон не остаётся с
  // неподставленным плейсхолдером в обеих локалях. Незакрытый `{param}` —
  // именно тот дефект, ради которого params и вводились.
  it("все плейсхолдеры подставляются в обеих локалях", () => {
    for (const code of NAMED_CODES) {
      const params = PARAM_SAMPLES[code];
      for (const [locale, t] of [
        ["ru", ru],
        ["en", en],
      ] as const) {
        const text = fsErrorCodeText(code, t, params);
        expect(text, `${code}/${locale}`).toBeTruthy();
        expect(text, `${code}/${locale}`).not.toMatch(/\{\w+\}/);
      }
    }
  });

  it("значения параметров реально попадают в текст (обе локали)", () => {
    for (const code of NAMED_CODES) {
      const params = PARAM_SAMPLES[code];
      for (const value of Object.values(params)) {
        expect(fsErrorCodeText(code, ru, params), `${code}/ru`).toContain(value);
        expect(fsErrorCodeText(code, en, params), `${code}/en`).toContain(value);
      }
    }
  });

  it("переводы отличаются между локалями у параметризованных кодов", () => {
    // Защита от «ключ есть только в ru, а en-словарь скопирован».
    const params = { alias: "web" };
    expect(fsErrorCodeText("sshAliasExists", ru, params)).toBe("Хост «web» уже существует");
    expect(fsErrorCodeText("sshAliasExists", en, params)).toBe("Host “web” already exists");
    expect(fsErrorCodeText("sshAuthFailed", ru)).toBe("Аутентификация не удалась");
    expect(fsErrorCodeText("sshAuthFailed", en)).toBe("Authentication failed");
  });

  it("без params плейсхолдер остаётся видимым сигналом, а не пустой строкой", () => {
    // Осознанное поведение `interpolate`: забытый параметр видно, а не молча
    // теряется — это помогает поймать рассинхром backend/словаря.
    expect(fsErrorCodeText("sshAliasExists", ru)).toContain("{alias}");
  });
});

describe("fsErrorText", () => {
  it("FsError с известным кодом показывается переводом, а не текстом ОС", () => {
    // Регрессия исходного бага: пользователь видел дамп io::Error.
    const error = new FsError(
      "permissionDenied",
      "ошибка ввода-вывода: Отказано в доступе (os error 13)",
    );
    expect(fsErrorText(error, ru)).toBe("Нет доступа");
    expect(fsErrorText(error, ru)).not.toContain("os error");
  });

  it("перевод следует за локалью (текст с backend не зависит от неё)", () => {
    const error = new FsError("notFound", "ошибка ввода-вывода: No such file (os error 2)");
    expect(fsErrorText(error, ru)).toBe("Путь не найден");
    expect(fsErrorText(error, en)).toBe("Path not found");
  });

  it("FsError с кодом other показывает технический текст (диагностика не теряется)", () => {
    const error = new FsError("other", "нет активной сессии для web");
    expect(fsErrorText(error, ru)).toBe("нет активной сессии для web");
    expect(fsErrorText(error, en)).toBe("нет активной сессии для web");
  });

  it("FsError с кодом other и пустым сообщением не падает", () => {
    expect(fsErrorText(new FsError("other", ""), ru)).toBe("");
  });

  it("обычная Error показывается своим message", () => {
    expect(fsErrorText(new Error("сбой архиватора"), ru)).toBe("сбой архиватора");
  });

  it("строка показывается как есть", () => {
    expect(fsErrorText("уже сохранённый текст", ru)).toBe("уже сохранённый текст");
  });

  it("прочие значения приводятся к строке без падения", () => {
    expect(fsErrorText(null, ru)).toBe("null");
    expect(fsErrorText(undefined, ru)).toBe("undefined");
    expect(fsErrorText(42, ru)).toBe("42");
  });

  it("все коды дают непустой текст при непустом techническом сообщении", () => {
    for (const code of FS_ERROR_CODES) {
      expect(fsErrorText(new FsError(code, "detail"), ru)).toBeTruthy();
    }
  });

  // Регрессия исходного бага домена SSH: `Display` печатал Debug-дамп
  // Rust-энума, и он доезжал до UI как есть.
  it("host-key ошибка показывается переводом, а не Debug-дампом энума", () => {
    const unknown = new FsError(
      "sshHostKeyUnknown",
      'host-key отклонён: Unknown { fingerprint: "SHA256:abc" }',
      { fingerprint: "SHA256:abc" },
    );
    const text = fsErrorText(unknown, ru);
    expect(text).toBe("Ключ хоста неизвестен (отпечаток SHA256:abc)");
    expect(text).not.toContain("Unknown {");
    expect(text).not.toContain("fingerprint:");

    const changed = new FsError(
      "sshHostKeyChanged",
      'host-key отклонён: Changed { fingerprint: "SHA256:new", known_key_type: "ssh-ed25519" }',
      { fingerprint: "SHA256:new", knownKeyType: "ssh-ed25519" },
    );
    const changedText = fsErrorText(changed, en);
    expect(changedText).toContain("SHA256:new");
    expect(changedText).toContain("ssh-ed25519");
    expect(changedText).not.toContain("Changed {");
    expect(changedText).not.toContain("known_key_type");
  });

  it("ошибка SSH-инвентаря показывается с подставленным alias", () => {
    const err = new FsError("sshAliasExists", "alias уже существует: web", { alias: "web" });
    expect(fsErrorText(err, ru)).toBe("Хост «web» уже существует");
    expect(fsErrorText(err, en)).toBe("Host “web” already exists");
  });

  it("ошибка архива показывается с подставленным именем/путём", () => {
    const format = new FsError("archiveUnknownFormat", "нераспознанный формат архива: bad.rar", {
      name: "bad.rar",
    });
    expect(fsErrorText(format, ru)).toContain("bad.rar");

    const unsafe = new FsError(
      "archiveUnsafeEntry",
      "небезопасный путь в архиве: ../../etc/passwd",
      { path: "../../etc/passwd" },
    );
    expect(fsErrorText(unsafe, ru)).toContain("../../etc/passwd");
    expect(fsErrorText(unsafe, en)).toContain("../../etc/passwd");
  });

  it("ошибка невалидного шаблона поиска переводится в обеих локалях", () => {
    const err = new FsError("searchInvalidPattern", "regex parse error: unclosed group");
    expect(fsErrorText(err, ru)).toBe("Неверный шаблон поиска");
    expect(fsErrorText(err, en)).toBe("Invalid search pattern");
  });

  // Регрессия: Tauri реджектит команду ЗНАЧЕНИЕМ, а не `Error`-объектом, и в
  // обработчик может попасть сырой payload (напр. из `catch (e)` вокруг
  // инъецированной зависимости, минуя `invokeCommand`). Раньше функция
  // проверяла только `instanceof FsError` и молча отдавала `String(value)` —
  // пользователь видел "[object Object]" вместо сообщения.
  it("переводит сырой payload реджекта, а не отдаёт [object Object]", () => {
    const payload = {
      code: "sshHostNotFound",
      params: { alias: "web" },
      message: "хост не найден в инвентаре: web",
    };
    expect(fsErrorText(payload, ru)).toBe("Хост «web» не найден в инвентаре");
    expect(fsErrorText(payload, en)).toBe("Host “web” is not in the inventory");
  });

  it("сырой payload с кодом other отдаёт технический текст", () => {
    const payload = { code: "other", params: {}, message: "ошибка ssh-транспорта: reset" };
    expect(fsErrorText(payload, ru)).toBe("ошибка ssh-транспорта: reset");
  });

  // Неизвестная форма значения не должна выдавать себя за доменную ошибку:
  // `toFsError` приводит её к коду `other`, текст сохраняется как есть.
  it("значение неизвестной формы сохраняется строкой под кодом other", () => {
    expect(fsErrorText({ unexpected: true }, ru)).toBe("[object Object]");
    expect(fsErrorText(42, ru)).toBe("42");
    expect(fsErrorText(null, ru)).toBe("null");
  });
});

describe("fsErrorPayloadText", () => {
  it("переводит код payload-а с подстановкой params", () => {
    expect(
      fsErrorPayloadText(
        { code: "sshHostNotFound", params: { alias: "web" }, message: "detail" },
        ru,
      ),
    ).toBe("Хост «web» не найден в инвентаре");
  });

  it("payload без params не падает и переводится", () => {
    // Прежний формат события (поле добавлено позже) обязан работать.
    expect(
      fsErrorPayloadText({ code: "permissionDenied", message: "os error 13" }, ru),
    ).toBe("Нет доступа");
  });

  it("код other показывает технический текст (диагностика не теряется)", () => {
    expect(
      fsErrorPayloadText({ code: "other", params: {}, message: "сбой задачи листинга" }, ru),
    ).toBe("сбой задачи листинга");
  });

  it("перевод следует локали", () => {
    const payload = { code: "notFound", params: {}, message: "os error 2" } as const;
    expect(fsErrorPayloadText(payload, ru)).toBe("Путь не найден");
    expect(fsErrorPayloadText(payload, en)).toBe("Path not found");
  });
});
