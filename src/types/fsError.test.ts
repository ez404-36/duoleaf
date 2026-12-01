import { describe, expect, it } from "vitest";
import {
  EMPTY_FS_ERROR_PARAMS,
  FS_ERROR_CODES,
  FsError,
  isFsError,
  isFsErrorCode,
  isFsErrorParams,
  isFsErrorPayload,
  toFsError,
} from "./fsError";

describe("isFsErrorCode", () => {
  it("принимает все объявленные коды", () => {
    for (const code of FS_ERROR_CODES) {
      expect(isFsErrorCode(code)).toBe(true);
    }
  });

  it("состав union-а совпадает с Rust-энумом (camelCase)", () => {
    // Значения — точный контракт границы Rust↔TS: их переименование в
    // `#[serde(rename_all = "camelCase")]` молча свалило бы все payload-ы в
    // фолбэк `other`. Rust-сторона проверяет ту же таблицу
    // (`all_codes_serialize_to_expected_strings`).
    expect(FS_ERROR_CODES).toEqual([
      "permissionDenied",
      "notFound",
      "notADirectory",
      "alreadyExists",
      "directoryNotEmpty",
      "sshAuthFailed",
      "sshHostKeyUnknown",
      "sshHostKeyChanged",
      "sshKeyLoadFailed",
      "sshHostNotFound",
      "sshNoHome",
      "sshInvalidAlias",
      "sshAliasExists",
      "sshAliasNotFound",
      "archiveUnknownFormat",
      "archiveSourceMissing",
      "archiveUnsafeEntry",
      "searchInvalidPattern",
      "duoleafLinkAlreadyRunning",
      "duoleafLinkNoNetwork",
      "duoleafLinkStartFailed",
      "duoleafLinkPortInUse",
      "duoleafLinkInvalidPort",
      "mtpDeviceBusy",
      "mtpDeviceGone",
      "mtpExclusiveAccess",
      "insufficientStorage",
      "invalidPath",
      "other",
    ]);
  });

  it("коды уникальны (опечатка при добавлении не пройдёт незамеченной)", () => {
    expect(new Set(FS_ERROR_CODES).size).toBe(FS_ERROR_CODES.length);
  });

  it("отвергает неизвестные строки и не-строки", () => {
    expect(isFsErrorCode("PermissionDenied")).toBe(false);
    expect(isFsErrorCode("permission_denied")).toBe(false);
    expect(isFsErrorCode("")).toBe(false);
    expect(isFsErrorCode(1)).toBe(false);
    expect(isFsErrorCode(null)).toBe(false);
    expect(isFsErrorCode(undefined)).toBe(false);
    expect(isFsErrorCode({ code: "notFound" })).toBe(false);
  });
});

describe("isFsErrorPayload", () => {
  it("принимает валидную структуру с backend", () => {
    expect(isFsErrorPayload({ code: "permissionDenied", message: "detail" })).toBe(true);
  });

  it("принимает пустое сообщение (валидная, хоть и бедная, диагностика)", () => {
    expect(isFsErrorPayload({ code: "other", message: "" })).toBe(true);
  });

  it("отвергает неизвестный код", () => {
    expect(isFsErrorPayload({ code: "boom", message: "x" })).toBe(false);
  });

  it("отвергает отсутствующие/неверные поля", () => {
    expect(isFsErrorPayload({ code: "notFound" })).toBe(false);
    expect(isFsErrorPayload({ message: "x" })).toBe(false);
    expect(isFsErrorPayload({ code: "notFound", message: 1 })).toBe(false);
    expect(isFsErrorPayload({ code: null, message: "x" })).toBe(false);
  });

  it("отвергает не-объекты", () => {
    expect(isFsErrorPayload(null)).toBe(false);
    expect(isFsErrorPayload(undefined)).toBe(false);
    expect(isFsErrorPayload("нет доступа")).toBe(false);
    expect(isFsErrorPayload(42)).toBe(false);
    expect(isFsErrorPayload([])).toBe(false);
  });

  // Обратная совместимость контракта: `params` добавлено позже, и payload без
  // него обязан продолжать приниматься — иначе весь домен `fs_*` свалился бы
  // в фолбэк `other` при рассинхроне версий.
  it("принимает payload без params (совместимость с прежним контрактом)", () => {
    expect(isFsErrorPayload({ code: "permissionDenied", message: "detail" })).toBe(true);
  });

  it("принимает payload с пустой и заполненной картой params", () => {
    expect(isFsErrorPayload({ code: "notFound", message: "x", params: {} })).toBe(true);
    expect(
      isFsErrorPayload({ code: "sshAliasExists", message: "x", params: { alias: "web" } }),
    ).toBe(true);
  });

  it("отвергает params неверной формы (рассинхрон, а не совместимость)", () => {
    expect(isFsErrorPayload({ code: "notFound", message: "x", params: null })).toBe(false);
    expect(isFsErrorPayload({ code: "notFound", message: "x", params: "alias=web" })).toBe(false);
    expect(isFsErrorPayload({ code: "notFound", message: "x", params: ["web"] })).toBe(false);
    // Не-строковое значение подставилось бы в текст как "[object Object]"/"1".
    expect(isFsErrorPayload({ code: "notFound", message: "x", params: { count: 1 } })).toBe(false);
    expect(
      isFsErrorPayload({ code: "notFound", message: "x", params: { nested: { a: "b" } } }),
    ).toBe(false);
  });
});

describe("isFsErrorParams", () => {
  it("принимает пустую карту и карту строк", () => {
    expect(isFsErrorParams({})).toBe(true);
    expect(isFsErrorParams({ alias: "web", path: "/srv" })).toBe(true);
    expect(isFsErrorParams({ alias: "" })).toBe(true);
  });

  it("отвергает не-объекты и не-строковые значения", () => {
    expect(isFsErrorParams(null)).toBe(false);
    expect(isFsErrorParams(undefined)).toBe(false);
    expect(isFsErrorParams([])).toBe(false);
    expect(isFsErrorParams("alias")).toBe(false);
    expect(isFsErrorParams({ count: 3 })).toBe(false);
    expect(isFsErrorParams({ alias: null })).toBe(false);
  });
});

describe("FsError", () => {
  it("остаётся instanceof Error с рабочим message (совместимость)", () => {
    // Регрессия: весь существующий код нормализует реджекты как
    // `e instanceof Error ? e.message : String(e)`. Наследование обязано это
    // сохранить, иначе обработчики молча получили бы "[object Object]".
    const err = new FsError("permissionDenied", "техдетали");
    expect(err).toBeInstanceOf(Error);
    expect(err).toBeInstanceOf(FsError);
    expect(err.message).toBe("техдетали");
    expect(err.code).toBe("permissionDenied");
    expect(err.name).toBe("FsError");
    expect(e2string(err)).toBe("техдетали");
  });

  it("бросается и ловится как обычная ошибка", async () => {
    await expect(Promise.reject(new FsError("notFound", "нет пути"))).rejects.toThrow("нет пути");
  });

  it("isFsError отличает от обычной Error", () => {
    expect(isFsError(new FsError("other", "x"))).toBe(true);
    expect(isFsError(new Error("x"))).toBe(false);
    expect(isFsError("x")).toBe(false);
    expect(isFsError(null)).toBe(false);
  });

  it("params по умолчанию пусты (коды без подстановки)", () => {
    expect(new FsError("permissionDenied", "x").params).toEqual({});
    expect(new FsError("permissionDenied", "x").params).toBe(EMPTY_FS_ERROR_PARAMS);
  });

  it("params сохраняются и доступны для подстановки в шаблон", () => {
    const err = new FsError("sshHostKeyChanged", "host-key изменился", {
      fingerprint: "SHA256:abc",
      knownKeyType: "ssh-ed25519",
    });
    expect(err.params.fingerprint).toBe("SHA256:abc");
    expect(err.params.knownKeyType).toBe("ssh-ed25519");
    // Технический текст не теряется даже при наличии переводимого кода.
    expect(err.message).toBe("host-key изменился");
  });
});

/** Воспроизводит нормализацию, которую делают существующие потребители. */
function e2string(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

describe("toFsError", () => {
  it("структура с backend сохраняет код и сообщение", () => {
    const err = toFsError({ code: "permissionDenied", message: "os error 13" });
    expect(err.code).toBe("permissionDenied");
    expect(err.message).toBe("os error 13");
  });

  it("строковый реджект получает код other и сохраняет текст", () => {
    const err = toFsError("нет активной сессии для web");
    expect(err.code).toBe("other");
    expect(err.message).toBe("нет активной сессии для web");
  });

  it("обычная Error получает код other и сохраняет message", () => {
    const err = toFsError(new Error("сбой чтения"));
    expect(err.code).toBe("other");
    expect(err.message).toBe("сбой чтения");
  });

  it("уже готовый FsError возвращается как есть (код не теряется)", () => {
    const original = new FsError("directoryNotEmpty", "detail");
    expect(toFsError(original)).toBe(original);
  });

  it("объект неожиданной формы не даёт [object Object] потерять диагностику", () => {
    // Ключевая регрессия: наивный `String(e)` дал бы "[object Object]".
    // Здесь это осознанный фолбэк, но код всё равно доступен потребителю.
    const err = toFsError({ unexpected: true });
    expect(err.code).toBe("other");
    expect(err.message).toBe("[object Object]");
  });

  it("частично похожая структура не принимается за payload", () => {
    const err = toFsError({ code: "нет доступа", message: "x" });
    expect(err.code).toBe("other");
  });

  it("null/undefined/число нормализуются без падения", () => {
    expect(toFsError(null).message).toBe("null");
    expect(toFsError(undefined).message).toBe("undefined");
    expect(toFsError(42).message).toBe("42");
    expect(toFsError(null).code).toBe("other");
  });

  it("структура с params сохраняет их для подстановки", () => {
    const err = toFsError({
      code: "sshAliasExists",
      params: { alias: "web" },
      message: "alias уже существует: web",
    });
    expect(err.code).toBe("sshAliasExists");
    expect(err.params).toEqual({ alias: "web" });
    expect(err.message).toBe("alias уже существует: web");
  });

  // Обратная совместимость: payload прежнего формата (без `params`) обязан
  // нормализоваться, а не свалиться в `other` с "[object Object]".
  it("структура без params нормализуется с пустой картой", () => {
    const err = toFsError({ code: "permissionDenied", message: "os error 13" });
    expect(err.code).toBe("permissionDenied");
    expect(err.params).toEqual({});
  });

  it("payload с битым params отвергается и падает в other без потери диагностики", () => {
    const err = toFsError({
      code: "sshAliasExists",
      params: { alias: 42 },
      message: "alias уже существует: web",
    });
    expect(err.code).toBe("other");
    // Форма не распознана — сохраняется хотя бы строковое представление.
    expect(err.message).toBe("[object Object]");
  });

  it("готовый FsError с params возвращается как есть", () => {
    const original = new FsError("sshHostNotFound", "detail", { alias: "web" });
    const result = toFsError(original);
    expect(result).toBe(original);
    expect(result.params).toEqual({ alias: "web" });
  });
});
