/**
 * Чистая логика группового переименования (Multi-Rename Tool, в стиле Total
 * Commander). Не зависит от React/Tauri — юнит-тестируется без DOM, как
 * {@link "./fileSort"} и {@link "./panelShortcuts"}.
 *
 * Пайплайн генерации нового имени для одной записи:
 * 1. Имя делится на `base`/`ext` (расширение не трогается, если не задан
 *    `applyToExtension`; для директорий расширение никогда не отделяется).
 * 2. К `base` применяется поиск/замена (`findText`/`replaceText`, literal или
 *    regex). Невалидный regex не бросает исключение — выставляет флаг
 *    {@link MultiRenamePlan.invalidRegex} и оставляет `base` без изменений.
 * 3. Плейсхолдер `[N]` (счётчик, с шириной `counterDigits`) подставляется —
 *    либо прямо в результат шага 2 (если `namePattern` пуст), либо в шаблон
 *    `namePattern`, где `[C]` — результат шага 2 (исходное/заменённое имя),
 *    `[N]` — счётчик.
 * 4. Регистр (`caseMode`) применяется к итоговому `base` целиком.
 */
import type { FileEntry, FileKind } from "@/types/sftp";

/** Режим изменения регистра итогового имени. */
export type MultiRenameCaseMode = "none" | "upper" | "lower";

/** Правило группового переименования (состояние формы диалога). */
export interface MultiRenameRule {
  /** Что искать в имени (до подстановки счётчика). */
  readonly findText: string;
  /** На что заменить найденное (поддерживает `$1`-группы в режиме regex). */
  readonly replaceText: string;
  /** Трактовать `findText` как регулярное выражение (а не литерал). */
  readonly useRegex: boolean;
  /** Регистрозависимый поиск. */
  readonly caseSensitive: boolean;
  /**
   * Шаблон нового имени с плейсхолдерами `[C]` (текущее имя после
   * поиска/замены) и `[N]` (счётчик). Пустая строка — использовать
   * результат поиска/замены как есть (с подстановкой `[N]`, если он там
   * присутствует).
   */
  readonly namePattern: string;
  /** Начальное значение счётчика `[N]`. */
  readonly counterStart: number;
  /** Шаг счётчика между записями. */
  readonly counterStep: number;
  /** Минимальная ширина счётчика (дополняется нулями слева). */
  readonly counterDigits: number;
  /** Изменение регистра итогового имени. */
  readonly caseMode: MultiRenameCaseMode;
  /** Включать ли расширение файла в обработку (по умолчанию сохраняется). */
  readonly applyToExtension: boolean;
}

/** Правило по умолчанию — открытый диалог без изменений (пустой no-op план). */
export const DEFAULT_MULTI_RENAME_RULE: MultiRenameRule = {
  findText: "",
  replaceText: "",
  useRegex: false,
  caseSensitive: false,
  namePattern: "",
  counterStart: 1,
  counterStep: 1,
  counterDigits: 1,
  caseMode: "none",
  applyToExtension: false,
};

/** Минимальные данные записи, нужные для планирования (имя + тип). */
export type MultiRenameEntry = Pick<FileEntry, "name" | "kind">;

/** Один элемент плана переименования. */
export interface RenamePlanItem {
  readonly entry: MultiRenameEntry;
  /** Исходное имя (без пути). */
  readonly from: string;
  /** Новое имя (без пути). */
  readonly to: string;
  /**
   * Конфликт: пустое итоговое имя, дубликат среди `to` в этом же плане, или
   * совпадение с именем соседа, который сам не переименовывается (иначе
   * реальная перезапись при выполнении).
   */
  readonly conflict: boolean;
}

/** Результат построения плана переименования. */
export interface MultiRenamePlan {
  readonly items: readonly RenamePlanItem[];
  /** `true`, если `findText` в режиме regex не скомпилировался. */
  readonly invalidRegex: boolean;
}

/** Экранирует спецсимволы regex — для литерального поиска/замены. */
function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Экранирует `$` в тексте замены для литерального режима. `String.replace`
 * трактует `$&`/`$1`/`` $` ``/`$'` в аргументе-замене как спецпаттерны даже
 * когда сам regex построен из экранированного литерала — без этого замена
 * "price" → "$100" превратилась бы не в то, что ввёл пользователь.
 */
function escapeReplacementDollar(text: string): string {
  return text.replace(/\$/g, "$$$$");
}

function isDirectoryKind(kind: FileKind): boolean {
  return kind === "directory";
}

/** Делит имя на `base`/`ext`. Директории и `applyToExtension` — без деления. */
function splitBaseExt(
  name: string,
  isDir: boolean,
  applyToExtension: boolean,
): { base: string; ext: string } {
  if (isDir || applyToExtension) {
    return { base: name, ext: "" };
  }
  const dotIndex = name.lastIndexOf(".");
  // dotIndex <= 0: нет точки или точка в начале (скрытый файл без расширения,
  // напр. ".gitignore") — расширения нет.
  if (dotIndex <= 0) {
    return { base: name, ext: "" };
  }
  return { base: name.slice(0, dotIndex), ext: name.slice(dotIndex) };
}

/** Применяет поиск/замену к `base`. Невалидный regex — флаг, не исключение. */
function applyFindReplace(
  base: string,
  rule: MultiRenameRule,
): { text: string; invalidRegex: boolean } {
  if (rule.findText === "") {
    return { text: base, invalidRegex: false };
  }
  const pattern = rule.useRegex ? rule.findText : escapeRegExp(rule.findText);
  const replacement = rule.useRegex ? rule.replaceText : escapeReplacementDollar(rule.replaceText);
  const flags = rule.caseSensitive ? "g" : "gi";
  let regex: RegExp;
  try {
    regex = new RegExp(pattern, flags);
  } catch {
    return { text: base, invalidRegex: true };
  }
  return { text: base.replace(regex, replacement), invalidRegex: false };
}

/** Подставляет `[C]`/`[N]` — либо в `namePattern`, либо напрямую в `processedBase`. */
function applyNamePattern(processedBase: string, counterStr: string, rule: MultiRenameRule): string {
  if (rule.namePattern === "") {
    return processedBase.includes("[N]") ? processedBase.split("[N]").join(counterStr) : processedBase;
  }
  return rule.namePattern.split("[C]").join(processedBase).split("[N]").join(counterStr);
}

/**
 * Форматирует значение счётчика с шириной `digits`, дополняя нулями слева.
 * Для отрицательных значений нули вставляются после знака (`-5` → `-05`, не
 * `0-5` — наивный `String(n).padStart(...)` ломает знак минуса).
 */
function formatCounter(value: number, digits: number): string {
  const negative = value < 0;
  const abs = String(Math.abs(value)).padStart(digits, "0");
  return negative ? `-${abs}` : abs;
}

function applyCaseMode(text: string, mode: MultiRenameCaseMode): string {
  switch (mode) {
    case "upper":
      return text.toUpperCase();
    case "lower":
      return text.toLowerCase();
    case "none":
      return text;
  }
}

/**
 * Строит план группового переименования для `entries` по правилу `rule`.
 * Порядок `entries` определяет значение счётчика `[N]` (первая запись —
 * `counterStart`, далее `+counterStep`).
 *
 * `siblingNames` — имена ВСЕХ записей в директории (не только выделенных
 * `entries`), используются для детекции конфликта с файлами, не участвующими
 * в переименовании. Без этого параметра (по умолчанию — только имена из
 * `entries`) диалог, открытый для части директории, не видит остальные файлы
 * и может построить план, перезаписывающий их при выполнении (backend
 * `rename()` молча перезаписывает существующую цель). Вызывающий должен
 * передавать полный листинг директории (см. {@link MultiRenameDialog}).
 */
export function buildRenamePlan(
  entries: readonly MultiRenameEntry[],
  rule: MultiRenameRule,
  siblingNames?: ReadonlySet<string>,
): MultiRenamePlan {
  let invalidRegex = false;

  const items: RenamePlanItem[] = entries.map((entry, index) => {
    const isDir = isDirectoryKind(entry.kind);
    const { base, ext } = splitBaseExt(entry.name, isDir, rule.applyToExtension);
    const { text: processedBase, invalidRegex: bad } = applyFindReplace(base, rule);
    if (bad) {
      invalidRegex = true;
    }
    const counterValue = rule.counterStart + index * rule.counterStep;
    const counterStr = formatCounter(counterValue, rule.counterDigits);
    const namedBase = applyNamePattern(processedBase, counterStr, rule);
    const finalBase = applyCaseMode(namedBase, rule.caseMode);
    return { entry, from: entry.name, to: `${finalBase}${ext}`, conflict: false };
  });

  const toCounts = new Map<string, number>();
  for (const item of items) {
    toCounts.set(item.to, (toCounts.get(item.to) ?? 0) + 1);
  }

  // Полный набор имён в директории — по умолчанию только имена из `entries`
  // (обратная совместимость с вызовами без siblingNames), но правильное
  // использование — передать ВСЕ записи директории (см. JSDoc параметра).
  const allSiblingNames = siblingNames ?? new Set(entries.map((e) => e.name));
  // Имена, которые освобождаются, т.к. владеющая ими запись сама
  // переименовывается в другое имя (в т.ч. цепочки/перестановки — они не
  // являются конфликтом на уровне плана, т.к. исполняются безопасным
  // порядком, см. {@link planSafeExecutionOrder}).
  const vacatingNames = new Set(
    items.filter((item) => item.from !== item.to).map((item) => item.from),
  );

  const withConflicts = items.map((item) => {
    const emptyName = item.to === "";
    const duplicateInPlan = (toCounts.get(item.to) ?? 0) > 1;
    const collidesWithStaticSibling =
      item.from !== item.to && allSiblingNames.has(item.to) && !vacatingNames.has(item.to);
    return {
      ...item,
      conflict: emptyName || duplicateInPlan || collidesWithStaticSibling,
    };
  });

  return { items: withConflicts, invalidRegex };
}

/** Пара переименования (исходное/новое имя, без пути). */
export interface RenamePair {
  readonly from: string;
  readonly to: string;
}

/** Один шаг безопасного порядка выполнения (см. {@link planSafeExecutionOrder}). */
export type RenameStep = RenamePair;

/** Генератор временного имени по умолчанию — коллизионно-устойчивый суффикс. */
function defaultTempName(from: string): string {
  return `${from}.mrt-tmp-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Строит безопасный порядок выполнения набора переименований, учитывающий
 * зависимости между целями (цепочки `a→b→c`, перестановки `a↔b`).
 *
 * Backend `rename()`/`fs_local_rename` молча **перезаписывает** существующую
 * цель (POSIX `rename(2)`-семантика) — наивное последовательное выполнение
 * `pairs` в исходном порядке необратимо уничтожает данные, если чья-то цель
 * совпадает с именем записи, которая сама ещё не была переименована (напр.
 * своп `a↔b`: переименование `a→b` первым стирает оригинальный `b` до того,
 * как тот успевает переименоваться в `a`).
 *
 * Алгоритм: на каждом шаге выполняется любая пара, чья цель `to` не
 * совпадает с исходным именем ни одной ещё не выполненной пары (безопасно —
 * ничего не будет перезаписано). Если прогресс невозможен (обнаружен цикл),
 * один элемент сначала переименовывается во временное уникальное имя (разрыв
 * цикла), затем цикл продолжается обычным образом, а временное имя
 * переименовывается в финальную цель последним шагом.
 *
 * Пары с `from === to` игнорируются (no-op). `makeTempName` инъецируется для
 * детерминированных тестов.
 */
export function planSafeExecutionOrder(
  pairs: readonly RenamePair[],
  makeTempName: (from: string) => string = defaultTempName,
): RenameStep[] {
  const pending = new Map<string, string>(pairs.filter((p) => p.from !== p.to).map((p) => [p.from, p.to]));
  const steps: RenameStep[] = [];

  while (pending.size > 0) {
    let progressed = false;
    for (const [from, to] of pending) {
      if (!pending.has(to)) {
        steps.push({ from, to });
        pending.delete(from);
        progressed = true;
        break;
      }
    }
    if (!progressed) {
      // Цикл (напр. своп a↔b или более длинная цепочка, замкнутая на себя):
      // разрываем его, уведя первый элемент во временное имя.
      const first = pending.entries().next().value;
      if (first === undefined) {
        break;
      }
      const [from, to] = first;
      const temp = makeTempName(from);
      steps.push({ from, to: temp });
      pending.delete(from);
      pending.set(temp, to);
    }
  }
  return steps;
}
