/**
 * Чистые операции над путями панелей (TS-зеркало Rust `core::local_fs::path`).
 *
 * Remote-пути — всегда POSIX (`/`). Local-пути в основном POSIX, но на Windows
 * backend отдаёт нативные пути с буквой диска (`C:\`) и обратными слэшами. Эти
 * функции распознают оба стиля:
 *   - POSIX: `/home/user`, корень `/`;
 *   - Windows drive-letter: `C:\Users`, корень `C:\`;
 *   - Windows UNC: `\\server\share\dir`, корень `\\server\share`.
 * Для Windows-путей сохраняется нативный разделитель (`\`), но и `/` тоже
 * трактуется как разделитель (Windows API их эквивалентны). POSIX-ветка
 * поведения не меняется — существующие пути и вызовы работают как прежде.
 */

/** Совпадение вида `C:` в начале строки (буква диска Windows). */
const DRIVE_LETTER_RE = /^[A-Za-z]:/;

/**
 * Отображаемое имя служебной строки «на уровень вверх» (`..`) в списке панели.
 * Это виртуальный ряд: он не приходит из листинга (`entries`), поэтому имя
 * хранится в одном месте и используется и рендером (`FilePanel`), и навигацией
 * курсора (`usePanel.moveCursor`).
 */
export const PARENT_DIR_NAME = "..";

/** Является ли путь Windows-путём (буква диска или UNC `\\`). */
export function isWindowsPath(path: string): boolean {
  return DRIVE_LETTER_RE.test(path) || path.startsWith("\\\\");
}

/**
 * Корень Windows-пути (`C:` → `C:\`, UNC-share → `\\server\share`) или `null`,
 * если путь не Windows. Возвращаемый корень нормализован к нативному
 * разделителю `\`.
 */
function windowsRoot(path: string): string | null {
  if (DRIVE_LETTER_RE.test(path)) {
    // Буква диска: корень — `C:\` (с завершающим разделителем).
    return `${path.slice(0, 2)}\\`;
  }
  if (path.startsWith("\\\\")) {
    // UNC: корень — `\\server\share` (первые два непустых сегмента после `\\`).
    const rest = path.slice(2);
    const segments = rest.split(/[\\/]+/).filter((s) => s !== "");
    if (segments.length >= 2) {
      return `\\\\${segments[0]}\\${segments[1]}`;
    }
    // Неполный UNC (только `\\server`) — считаем корнем весь путь без хвостовых
    // разделителей (нормализуем к `\`).
    return `\\\\${segments.join("\\")}`.replace(/[\\/]+$/, "");
  }
  return null;
}

/** Убирает хвостовые разделители (`/` и `\`), не трогая пустую строку. */
function trimTrailingSep(path: string): string {
  return path.replace(/[\\/]+$/, "");
}

/** Соединяет путь панели с именем дочерней записи (POSIX или Windows). */
export function joinPath(base: string, name: string): string {
  if (isWindowsPath(base)) {
    const cleanName = name.replace(/^[\\/]+/, "");
    const root = windowsRoot(base);
    // База уже является корнем диска (`C:\`) — не удваиваем разделитель.
    if (root !== null && trimTrailingSep(base) === trimTrailingSep(root)) {
      return `${trimTrailingSep(root)}\\${cleanName}`;
    }
    return `${trimTrailingSep(base)}\\${cleanName}`;
  }
  if (base === "" || base === "/") {
    return `/${name.replace(/^\/+/, "")}`;
  }
  return `${base.replace(/\/+$/, "")}/${name.replace(/^\/+/, "")}`;
}

/** Родитель пути. Корень (POSIX `/` или Windows-корень диска) остаётся собой. */
export function parentPath(path: string): string {
  if (isWindowsPath(path)) {
    const root = windowsRoot(path);
    const trimmed = trimTrailingSep(path);
    // Уже корень диска/шары — родитель равен самому корню.
    if (root !== null && trimmed === trimTrailingSep(root)) {
      return root;
    }
    const idx = Math.max(trimmed.lastIndexOf("\\"), trimmed.lastIndexOf("/"));
    if (idx < 0) {
      return path;
    }
    const parent = trimmed.slice(0, idx);
    // Родитель верхнего уровня (`C:\Users` → `C:`) схлопывается в корень диска
    // `C:\`, чтобы не остаться без завершающего разделителя.
    if (root !== null && trimTrailingSep(parent) === trimTrailingSep(root)) {
      return root;
    }
    return parent;
  }
  const trimmed = path.replace(/\/+$/, "");
  if (trimmed === "") {
    return "/";
  }
  const idx = trimmed.lastIndexOf("/");
  if (idx <= 0) {
    return "/";
  }
  return trimmed.slice(0, idx);
}

/** Является ли путь корнем (POSIX `/` или Windows-корень диска/шары). */
export function isRoot(path: string): boolean {
  if (isWindowsPath(path)) {
    const root = windowsRoot(path);
    return root !== null && trimTrailingSep(path) === trimTrailingSep(root);
  }
  return path.replace(/\/+$/, "") === "";
}

/**
 * Корень «пространства путей», которому принадлежит `path` — POSIX `/` или
 * Windows-корень диска/шары (`C:\`, `\\server\share`). В отличие от
 * {@link isRoot} (проверка «путь уже корень»), поднимается по цепочке
 * {@link parentPath} до корня. Используется режимом отображения «дерево»
 * (полное дерево директорий панели, а не только поддерево текущей
 * директории) — см. `useFileTree`.
 */
export function pathRoot(path: string): string {
  let cur = path;
  // do-while (не while): всегда пропускаем `path` через parentPath хотя бы
  // раз, даже если он уже root-эквивалентен. Иначе для НЕканонической формы
  // root-пути (`"C:"` без `\`, UNC с хвостовым разделителем `"\\server\share\"`)
  // `isRoot(path)` был бы true с самого начала и функция вернула бы исходную
  // НЕканоническую строку — `parentPath` уже умеет канонизировать root
  // (см. его логику), а `while` с проверкой ДО первого шага эту канонизацию
  // пропускал бы. `parentPath(root) === root` для уже канонического root
  // (см. документацию parentPath), поэтому цикл гарантированно завершается за
  // конечное число шагов.
  do {
    cur = parentPath(cur);
  } while (!isRoot(cur));
  return cur;
}

/**
 * Цепочка директорий от (не включая) корня {@link pathRoot} до `path`
 * включительно, в порядке «от ближайшего к корню» до `path`. Например, для
 * `/home/egor` — `["/home", "/home/egor"]`; для самого корня — `[]`.
 * Используется деревом директорий для авторазворачивания предков текущей
 * директории панели при навигации (см. `useFileTree`).
 */
export function ancestorChain(path: string): string[] {
  const chain: string[] = [];
  let cur = path;
  while (!isRoot(cur)) {
    chain.unshift(cur);
    cur = parentPath(cur);
  }
  return chain;
}

/**
 * Возвращает путь с завершающим разделителем — для отображения в строке пути
 * панели (визуальное «это директория», не влияет на канонический `panel.path`).
 * Разделитель нативный: `\` для Windows-путей, иначе `/`. Пустая строка не
 * трогается (нечего форматировать).
 */
export function withTrailingSep(path: string): string {
  if (path === "") {
    return path;
  }
  const sep = isWindowsPath(path) ? "\\" : "/";
  return trimTrailingSep(path) === "" ? sep : `${trimTrailingSep(path)}${sep}`;
}

/**
 * Обратная операция к {@link withTrailingSep} — приводит набранный/отображаемый
 * путь к каноническому виду для коммита навигации и сравнения с `panel.path`.
 * Корень (POSIX `/` или Windows-корень диска/шары) сохраняет свой разделитель
 * — он часть канонической формы корня, а не «лишний» хвост; у прочих путей
 * хвостовой разделитель убирается.
 */
export function stripTrailingSep(path: string): string {
  if (isWindowsPath(path)) {
    const root = windowsRoot(path);
    const trimmed = trimTrailingSep(path);
    if (root !== null && trimmed === trimTrailingSep(root)) {
      return root;
    }
    return trimmed;
  }
  const trimmed = path.replace(/\/+$/, "");
  return trimmed === "" ? "/" : trimmed;
}

/** Последний компонент пути (basename). Для Windows-корня — сам корень. */
export function baseName(path: string): string {
  if (isWindowsPath(path)) {
    const root = windowsRoot(path);
    const trimmed = trimTrailingSep(path);
    if (root !== null && trimmed === trimTrailingSep(root)) {
      return trimmed;
    }
    const idx = Math.max(trimmed.lastIndexOf("\\"), trimmed.lastIndexOf("/"));
    return idx >= 0 ? trimmed.slice(idx + 1) : trimmed;
  }
  const trimmed = path.replace(/\/+$/, "");
  const idx = trimmed.lastIndexOf("/");
  return idx >= 0 ? trimmed.slice(idx + 1) : trimmed;
}
