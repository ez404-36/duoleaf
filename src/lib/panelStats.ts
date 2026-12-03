/**
 * Чистое вычисление сводки панели для статус-бара (в стиле Total Commander):
 * сколько файлов/папок выделено из общего и суммарный размер выделенных/всех
 * файлов. Вынесено отдельно для юнит-тестирования без DOM.
 */
import type { FileEntry } from "@/types/sftp";

/** Агрегированная сводка активной панели. */
export interface PanelStats {
  /** Число выделенных файлов (не директорий). */
  readonly selFiles: number;
  /** Всего файлов в директории. */
  readonly totalFiles: number;
  /** Число выделенных директорий. */
  readonly selDirs: number;
  /** Всего директорий в директории. */
  readonly totalDirs: number;
  /** Суммарный размер выделенных файлов (байт). */
  readonly selSize: number;
  /** Суммарный размер всех файлов (байт). */
  readonly totalSize: number;
}

/**
 * Считает {@link PanelStats} по записям панели и множеству выделенных имён.
 *
 * Правила:
 * - «Файл» = любая запись, чей `kind !== "directory"` (симлинки/`other`
 *   считаются файлами, а не папками — как в Total Commander, где папка это
 *   только реальная директория).
 * - Размер учитывается только для файлов; директории в размер не входят.
 * - `size === null` (неизвестный размер: SFTP без размера / Windows-деградация)
 *   трактуется как `0` — на границе вычисления, чтобы сумма не превращалась в
 *   `NaN` (root cause, а не маскировка `|| 0` в месте потребления).
 */
export function computePanelStats(
  entries: readonly FileEntry[],
  selected: ReadonlySet<string>,
): PanelStats {
  let selFiles = 0;
  let totalFiles = 0;
  let selDirs = 0;
  let totalDirs = 0;
  let selSize = 0;
  let totalSize = 0;

  for (const entry of entries) {
    const isDir = entry.kind === "directory";
    const isSelected = selected.has(entry.name);
    if (isDir) {
      totalDirs += 1;
      if (isSelected) {
        selDirs += 1;
      }
    } else {
      const size = entry.size ?? 0;
      totalFiles += 1;
      totalSize += size;
      if (isSelected) {
        selFiles += 1;
        selSize += size;
      }
    }
  }

  return { selFiles, totalFiles, selDirs, totalDirs, selSize, totalSize };
}

/** Число папок и не-папок в списке целей групповой операции. */
export interface GroupTargetCounts {
  /** Число директорий среди целей. */
  readonly dirs: number;
  /** Число файлов (любых не-директорий: файлы/симлинки/other). */
  readonly files: number;
}

/**
 * Считает состав целей групповой операции (архивация, групповое
 * переименование). Семантика «файл» совпадает с {@link computePanelStats}:
 * папка — только `kind === "directory"`, остальное считается файлом.
 */
export function countGroupTargets(entries: readonly FileEntry[]): GroupTargetCounts {
  const dirs = entries.filter((entry) => entry.kind === "directory").length;
  return { dirs, files: entries.length - dirs };
}
