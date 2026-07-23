import { describe, expect, it } from "vitest";
import { interpolate, resolvePlurals, translate } from "./translate";
import { en, ru } from "./messages";

describe("interpolate", () => {
  it("возвращает шаблон без изменений, если нет params", () => {
    expect(interpolate("Привет, мир")).toBe("Привет, мир");
  });

  it("подставляет плейсхолдеры", () => {
    expect(interpolate("Удалить {count} объектов?", { count: 3 })).toBe(
      "Удалить 3 объектов?",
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

  it("не трогает ICU-блок plural, если он не был разрешён заранее", () => {
    expect(
      interpolate("{count} {count, plural, one{a} other{b}}", { count: 1 }),
    ).toBe("1 {count, plural, one{a} other{b}}");
  });
});

describe("translate — ICU-блоки plural", () => {
  it("оставляет блок как есть, если параметр не передан", () => {
    expect(translate("ru", "column.itemCount")).toBe(
      "{count} {count, plural, one{объект} few{объекта} many{объектов} other{объектов}}",
    );
  });

  it("оставляет блок как есть, если params переданы, но без ключа плюрализации", () => {
    expect(translate("ru", "column.itemCount", { other: 5 })).toBe(
      "{count} {count, plural, one{объект} few{объекта} many{объектов} other{объектов}}",
    );
  });

  it("падает обратно на форму other, если нужная CLDR-категория не описана в блоке", () => {
    expect(resolvePlurals("{count, plural, other{штук}}", { count: 1 }, "ru")).toBe(
      "штук",
    );
  });

  it("оставляет исходный блок, если ни искомая категория, ни other не описаны", () => {
    expect(resolvePlurals("{count, plural, one{штука}}", { count: 5 }, "ru")).toBe(
      "{count, plural, one{штука}}",
    );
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
      "Удалить безвозвратно 5 объектов?",
    );
    expect(translate("en", "panel.delete.confirm", { count: 5 })).toBe(
      "Permanently delete 5 items?",
    );
  });

  it.each([
    [0, "объектов"],
    [1, "объект"],
    [2, "объекта"],
    [3, "объекта"],
    [4, "объекта"],
    [5, "объектов"],
    [9, "объектов"],
    [10, "объектов"],
    [11, "объектов"],
    [20, "объектов"],
    [21, "объект"],
    [22, "объекта"],
    [25, "объектов"],
    [54, "объекта"],
    [100, "объектов"],
    [101, "объект"],
    [111, "объектов"],
  ])("правильно склоняет «объект» для count=%i (%s)", (count, expected) => {
    expect(translate("ru", "column.itemCount", { count })).toBe(`${count} ${expected}`);
  });

  it.each([
    [0, "items"],
    [1, "item"],
    [2, "items"],
    [5, "items"],
  ])("склоняет «item» в английской локали для count=%i (%s)", (count, expected) => {
    expect(translate("en", "column.itemCount", { count })).toBe(`${count} ${expected}`);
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
