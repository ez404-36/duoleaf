/**
 * Guard-тест нейтральных формулировок канала Duoleaf Link (по образцу
 * `duoleafLinkWebui.test.ts` для страницы устройства).
 *
 * Регрессия: канал работает с любым устройством LAN (телефон/планшет/ПК), но
 * пользовательские строки долго говорили «телефон». Таблица ниже — все
 * ключи, чьи ЗНАЧЕНИЯ обязаны обходиться без слова «телефон» (внутренние
 * имена ключей `duoleafLink.*` — исторические, не переименовываются).
 */
import { describe, expect, it } from "vitest";
import { translate } from "@/i18n";
import type { Locale, MessageKey } from "@/i18n";

/** Ключи, чьи значения не должны упоминать «телефон». */
const DEVICE_NEUTRAL_KEYS: readonly MessageKey[] = [
  "duoleafLink.open",
  "duoleafLink.title",
  "duoleafLink.qrHint",
  "duoleafLink.firewallHint",
  "duoleafLink.downloadDoneToast",
  "duoleafLink.fingerprint",
  "duoleafLink.deviceShared",
  "hostSelector.device",
  "fsError.duoleafLinkAlreadyRunning",
  "fsError.duoleafLinkStartFailed",
  "fsError.duoleafLinkInvalidPort",
];

const LOCALES: readonly Locale[] = ["ru", "en"];

describe("Duoleaf Link — нейтральные формулировки", () => {
  it.each(LOCALES)("значения ключей в %s без слова «телефон/Phone»", (locale) => {
    for (const key of DEVICE_NEUTRAL_KEYS) {
      const value = translate(locale, key);
      expect(value, `${locale}: ${key} = «${value}»`).toBeTruthy();
      expect(value, `${locale}: ${key}`).not.toMatch(/[Тт]елефон|Phone/);
    }
  });

  it("текст securityWarning соответствует факту (HTTPS, не «без шифрования»)", () => {
    // Канал работает по TLS с самоподписанным сертификатом; предупреждение
    // обязано об этом говорить, а не пугать «незашифрованным HTTP».
    expect(translate("ru", "duoleafLink.securityWarning")).toContain("HTTPS");
    expect(translate("en", "duoleafLink.securityWarning")).toContain("HTTPS");
    expect(translate("ru", "duoleafLink.securityWarning")).not.toContain("без шифрования");
  });
});
