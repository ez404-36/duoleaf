import { describe, expect, it } from "vitest";
import { interpolate, translate } from "./translate";
import { en, ru } from "./messages";

describe("interpolate", () => {
  it("возвращает шаблон без изменений, если нет params", () => {
    expect(interpolate("Привет, мир")).toBe("Привет, мир");
  });

  it("подставляет плейсхолдеры", () => {
    expect(interpolate("Удалить {count} объект(ов)?", { count: 3 })).toBe(
      "Удалить 3 объект(ов)?",
    );
  });

  it("подставляет несколько разных плейсхолдеров", () => {
    expect(interpolate("{a} и {b}", { a: "x", b: "y" })).toBe("x и y");
  });

  it("оставляет неизвестный плейсхолдер как есть (сигнал о забытом параметре)", () => {
    expect(interpolate("Файл {name}", {})).toBe("Файл {name}");
  });

  it("приводит числа к строке", () => {
    expect(interpolate("n={n}", { n: 0 })).toBe("n=0");
  });
});

describe("translate", () => {
  it("переводит ключ в русской локали", () => {
    expect(translate("ru", "app.status.ready")).toBe("Готово");
  });

  it("переводит ключ в английской локали", () => {
    expect(translate("en", "app.status.ready")).toBe("Ready");
  });

  it("подставляет параметры при переводе", () => {
    expect(translate("ru", "panel.delete.confirm", { count: 5 })).toBe(
      "Удалить безвозвратно 5 объект(ов)?",
    );
    expect(translate("en", "panel.delete.confirm", { count: 5 })).toBe(
      "Permanently delete 5 item(s)?",
    );
  });
});

describe("словари", () => {
  it("английский словарь покрывает все ключи русского", () => {
    const ruKeys = Object.keys(ru).sort();
    const enKeys = Object.keys(en).sort();
    expect(enKeys).toEqual(ruKeys);
  });

  it("нет пустых переводов", () => {
    for (const [key, value] of Object.entries(ru)) {
      expect(value, `ru:${key}`).not.toBe("");
    }
    for (const [key, value] of Object.entries(en)) {
      expect(value, `en:${key}`).not.toBe("");
    }
  });
});
