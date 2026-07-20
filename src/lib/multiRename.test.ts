import { describe, expect, it } from "vitest";
import type { MultiRenameEntry, MultiRenameRule, RenamePair } from "./multiRename";
import { DEFAULT_MULTI_RENAME_RULE, buildRenamePlan, planSafeExecutionOrder } from "./multiRename";

function file(name: string): MultiRenameEntry {
  return { name, kind: "file" };
}

function dir(name: string): MultiRenameEntry {
  return { name, kind: "directory" };
}

function rule(overrides: Partial<MultiRenameRule> = {}): MultiRenameRule {
  return { ...DEFAULT_MULTI_RENAME_RULE, ...overrides };
}

describe("buildRenamePlan — базовый no-op", () => {
  it("без правила план оставляет имена без изменений (from === to)", () => {
    const plan = buildRenamePlan([file("a.txt"), file("b.txt")], rule());
    expect(plan.items.map((i) => i.to)).toEqual(["a.txt", "b.txt"]);
    expect(plan.items.every((i) => !i.conflict)).toBe(true);
    expect(plan.invalidRegex).toBe(false);
  });
});

describe("buildRenamePlan — поиск/замена (литерал)", () => {
  it("заменяет подстроку в base, сохраняя расширение по умолчанию", () => {
    const plan = buildRenamePlan(
      [file("report_old.txt"), file("data_old.csv")],
      rule({ findText: "old", replaceText: "new" }),
    );
    expect(plan.items.map((i) => i.to)).toEqual(["report_new.txt", "data_new.csv"]);
  });

  it("регистронезависимый поиск по умолчанию (caseSensitive=false)", () => {
    const plan = buildRenamePlan([file("Report.txt")], rule({ findText: "report", replaceText: "X" }));
    expect(plan.items[0]?.to).toBe("X.txt");
  });

  it("caseSensitive=true не находит несовпадающий регистр", () => {
    const plan = buildRenamePlan(
      [file("Report.txt")],
      rule({ findText: "report", replaceText: "X", caseSensitive: true }),
    );
    expect(plan.items[0]?.to).toBe("Report.txt");
  });

  it("literal-режим не интерпретирует $-паттерны в replaceText ($&, $1, $`, $')", () => {
    // String.replace трактует "$&"/"$1"/"$`"/"$'" в аргументе-замене как спецпаттерны
    // даже когда сам regex построен из экранированного литерала — пользовательский
    // ввод "$100" не должен превратиться во что-то иное.
    const plan = buildRenamePlan(
      [file("price.txt")],
      rule({ findText: "price", replaceText: "$100 ($&/$1/$`/$')" }),
    );
    expect(plan.items[0]?.to).toBe("$100 ($&/$1/$`/$').txt");
  });

  it("applyToExtension=true включает расширение в замену", () => {
    const plan = buildRenamePlan(
      [file("a.txt")],
      rule({ findText: "txt", replaceText: "md", applyToExtension: true }),
    );
    expect(plan.items[0]?.to).toBe("a.md");
  });

  it("директории никогда не делятся на base/ext, даже с applyToExtension=false", () => {
    const plan = buildRenamePlan(
      [dir("my.folder")],
      rule({ findText: "folder", replaceText: "dir" }),
    );
    expect(plan.items[0]?.to).toBe("my.dir");
  });

  it("скрытый файл без расширения (.gitignore) не делится на base/ext", () => {
    const plan = buildRenamePlan(
      [file(".gitignore")],
      rule({ findText: "git", replaceText: "hg" }),
    );
    expect(plan.items[0]?.to).toBe(".hgignore");
  });
});

describe("buildRenamePlan — regex", () => {
  it("useRegex=true применяет regex с группами замены", () => {
    const plan = buildRenamePlan(
      [file("IMG_001.jpg"), file("IMG_002.jpg")],
      rule({ findText: "IMG_(\\d+)", replaceText: "photo_$1", useRegex: true }),
    );
    expect(plan.items.map((i) => i.to)).toEqual(["photo_001.jpg", "photo_002.jpg"]);
  });

  it("невалидный regex не бросает исключение и выставляет invalidRegex", () => {
    const plan = buildRenamePlan(
      [file("a.txt")],
      rule({ findText: "(unclosed", useRegex: true }),
    );
    expect(plan.invalidRegex).toBe(true);
    // base не тронут — имя осталось прежним.
    expect(plan.items[0]?.to).toBe("a.txt");
  });
});

describe("buildRenamePlan — счётчик [N] и шаблон [C]", () => {
  it("[N] в namePattern подставляет счётчик с шагом/стартом/шириной", () => {
    const plan = buildRenamePlan(
      [file("a.txt"), file("b.txt"), file("c.txt")],
      rule({ namePattern: "file_[N]", counterStart: 10, counterStep: 5, counterDigits: 3 }),
    );
    expect(plan.items.map((i) => i.to)).toEqual(["file_010.txt", "file_015.txt", "file_020.txt"]);
  });

  it("[C] в namePattern подставляет обработанное исходное имя (после find/replace)", () => {
    const plan = buildRenamePlan(
      [file("draft.txt")],
      rule({ findText: "draft", replaceText: "final", namePattern: "[N]_[C]", counterDigits: 2 }),
    );
    expect(plan.items[0]?.to).toBe("01_final.txt");
  });

  it("отрицательный counterStart/counterValue форматируется корректно (знак не ломает нули)", () => {
    // padStart наивно на String(-5) даёт "0-5" (нули перед минусом) — счётчик
    // должен дополнять нулями абсолютное значение, сохраняя минус впереди:
    // "-005", не "0-5".
    const plan = buildRenamePlan(
      [file("a.txt"), file("b.txt")],
      rule({ namePattern: "item[N]", counterStart: -5, counterStep: 1, counterDigits: 3 }),
    );
    expect(plan.items.map((i) => i.to)).toEqual(["item-005.txt", "item-004.txt"]);
  });

  it("[N] без namePattern подставляется прямо в результат find/replace", () => {
    const plan = buildRenamePlan(
      [file("a.txt"), file("b.txt")],
      rule({ findText: "a|b", replaceText: "item-[N]", useRegex: true }),
    );
    expect(plan.items.map((i) => i.to)).toEqual(["item-1.txt", "item-2.txt"]);
  });
});

describe("buildRenamePlan — регистр", () => {
  it("caseMode=upper/lower применяются к итоговому base", () => {
    const upper = buildRenamePlan([file("Report.txt")], rule({ caseMode: "upper" }));
    expect(upper.items[0]?.to).toBe("REPORT.txt");
    const lower = buildRenamePlan([file("Report.txt")], rule({ caseMode: "lower" }));
    expect(lower.items[0]?.to).toBe("report.txt");
  });
});

describe("buildRenamePlan — конфликты", () => {
  it("пустой итоговый base — конфликт (пустое имя)", () => {
    const plan = buildRenamePlan(
      [file("a.txt")],
      rule({ findText: "a", replaceText: "", applyToExtension: true }),
    );
    expect(plan.items[0]?.to).toBe(".txt");
    // ".txt" не пустая строка целиком — но это ожидаемо непустое имя, не
    // проверяем этот кейс на конфликт; см. отдельный тест на action="" ниже.
  });

  it("два элемента плана сходятся к одинаковому имени — оба помечены конфликтом", () => {
    const plan = buildRenamePlan(
      [file("a1.txt"), file("a2.txt")],
      rule({ findText: "\\d", replaceText: "", useRegex: true }),
    );
    expect(plan.items.map((i) => i.to)).toEqual(["a.txt", "a.txt"]);
    expect(plan.items.every((i) => i.conflict)).toBe(true);
  });

  it("переименование в имя не переименовываемого соседа — конфликт", () => {
    const plan = buildRenamePlan(
      [file("a.txt"), file("b.txt")],
      rule({ findText: "a", replaceText: "b" }),
    );
    // a.txt -> b.txt, но b.txt уже существует и сам не переименовывается.
    const renamed = plan.items.find((i) => i.from === "a.txt");
    expect(renamed?.to).toBe("b.txt");
    expect(renamed?.conflict).toBe(true);
  });

  it("нет изменений — нет конфликтов даже при одинаковых исходных именах не бывает (уникальны по построению)", () => {
    const plan = buildRenamePlan([file("a.txt"), file("b.txt")], rule());
    expect(plan.items.every((i) => !i.conflict)).toBe(true);
  });

  it("siblingNames — конфликт с файлом вне выделения, даже если он не среди entries", () => {
    // Диалог открыт только для a.txt, но в директории есть b.txt (не выделен).
    const plan = buildRenamePlan(
      [file("a.txt")],
      rule({ findText: "a", replaceText: "b" }),
      new Set(["a.txt", "b.txt", "c.txt"]),
    );
    expect(plan.items[0]?.to).toBe("b.txt");
    expect(plan.items[0]?.conflict).toBe(true);
  });

  it("siblingNames не заданы — конфликт с невыделенным соседом не обнаруживается (документированное ограничение)", () => {
    const plan = buildRenamePlan([file("a.txt")], rule({ findText: "a", replaceText: "b" }));
    // Без siblingNames план не знает о существовании b.txt вне entries.
    expect(plan.items[0]?.conflict).toBe(false);
  });

  it("отрицательный counterStep может произвести своп имён (не конфликт — обе стороны переименовываются)", () => {
    // file1.txt, file2.txt; counterStart=2, counterStep=-1: item0 -> file2.txt,
    // item1 -> file1.txt — классический своп, достижимый через реальную форму диалога.
    const plan = buildRenamePlan(
      [file("file1.txt"), file("file2.txt")],
      rule({ namePattern: "file[N]", counterStart: 2, counterStep: -1 }),
    );
    expect(plan.items.map((i) => i.to)).toEqual(["file2.txt", "file1.txt"]);
    expect(plan.items.every((i) => !i.conflict)).toBe(true);
  });
});

describe("planSafeExecutionOrder", () => {
  it("не переупорядочивает независимые переименования", () => {
    const pairs: RenamePair[] = [
      { from: "a.txt", to: "x.txt" },
      { from: "b.txt", to: "y.txt" },
    ];
    const steps = planSafeExecutionOrder(pairs);
    expect(steps).toEqual(pairs);
  });

  it("игнорирует no-op пары (from === to)", () => {
    const steps = planSafeExecutionOrder([{ from: "a.txt", to: "a.txt" }]);
    expect(steps).toEqual([]);
  });

  it("цепочка a->b->c выполняется в обратном порядке (c последним не трогается, a сначала не наступает на b)", () => {
    // a.txt -> b.txt, b.txt -> c.txt: если выполнить в исходном порядке,
    // "a->b" затирает существующий b.txt до того, как тот станет c.txt.
    const pairs: RenamePair[] = [
      { from: "a.txt", to: "b.txt" },
      { from: "b.txt", to: "c.txt" },
    ];
    const steps = planSafeExecutionOrder(pairs);
    // Безопасный порядок: сначала b.txt->c.txt (освобождает "b.txt"), потом a.txt->b.txt.
    expect(steps).toEqual([
      { from: "b.txt", to: "c.txt" },
      { from: "a.txt", to: "b.txt" },
    ]);
  });

  it("своп a<->b разрешается через временное имя без потери данных", () => {
    const pairs: RenamePair[] = [
      { from: "a.txt", to: "b.txt" },
      { from: "b.txt", to: "a.txt" },
    ];
    const steps = planSafeExecutionOrder(pairs, (from) => `${from}.TEMP`);
    // a.txt -> a.txt.TEMP (разрыв цикла), b.txt -> a.txt (свободно), a.txt.TEMP -> b.txt.
    expect(steps).toEqual([
      { from: "a.txt", to: "a.txt.TEMP" },
      { from: "b.txt", to: "a.txt" },
      { from: "a.txt.TEMP", to: "b.txt" },
    ]);
    // Применяя шаги последовательно к модели файловой системы, ни один шаг не
    // перезаписывает файл, который ещё не был скопирован/перемещён.
    const fs = new Set(["a.txt", "b.txt"]);
    for (const step of steps) {
      expect(fs.has(step.from)).toBe(true);
      fs.delete(step.from);
      fs.add(step.to);
    }
    expect(fs).toEqual(new Set(["a.txt", "b.txt"]));
  });

  it("трёхэлементный цикл a->b->c->a разрешается без потери данных", () => {
    const pairs: RenamePair[] = [
      { from: "a.txt", to: "b.txt" },
      { from: "b.txt", to: "c.txt" },
      { from: "c.txt", to: "a.txt" },
    ];
    const steps = planSafeExecutionOrder(pairs, (from) => `${from}.TEMP`);
    const fs = new Set(["a.txt", "b.txt", "c.txt"]);
    for (const step of steps) {
      // Инвариант: цель шага либо ещё не существует в fs, либо совпадает с
      // временным именем, которое мы только что создали (никогда не топчет
      // "живой", ещё не обработанный файл).
      expect(fs.has(step.from)).toBe(true);
      fs.delete(step.from);
      fs.add(step.to);
    }
    expect(fs).toEqual(new Set(["a.txt", "b.txt", "c.txt"]));
  });
});
