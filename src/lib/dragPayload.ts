/**
 * Полезная нагрузка drag-and-drop записей между панелями и её (де)сериализация
 * в `dataTransfer`. Приватный MIME гарантирует, что мы реагируем только на свои
 * внутренние перетаскивания (внешние файлы ОС игнорируются). Операция зависит
 * от цели drop: в пределах той же панели — перемещение, между панелями —
 * копирование; зажатый Shift переключает операцию на противоположную.
 *
 * Чистая логика — тестируется без DOM.
 */
import type { FileKind } from "@/types/sftp";
import type { PanelSource } from "@/types/panel";
import { isPanelSource } from "@/types/panel";

/** Приватный MIME-тип для внутреннего DnD Duoleaf. */
export const DRAG_MIME = "application/x-duoleaf-entries";

/** Минимум сведений о записи, нужный для копирования (имя + тип). */
export interface DragEntry {
  readonly name: string;
  readonly kind: FileKind;
}

/** Что перетаскивается: источник, директория-источник и записи. */
export interface DragPayload {
  /** Источник панели-отправителя. */
  readonly source: PanelSource;
  /** Директория, из которой тащат (для построения путей на приёмнике). */
  readonly dir: string;
  /** Перетаскиваемые записи. */
  readonly entries: readonly DragEntry[];
}

const KINDS: readonly FileKind[] = ["directory", "file", "symlink", "other"];

function isDragEntry(value: unknown): value is DragEntry {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const v = value as Record<string, unknown>;
  return typeof v.name === "string" && (KINDS as readonly string[]).includes(v.kind as string);
}

/** Сериализует payload в строку для `dataTransfer.setData`. */
export function encodeDragPayload(payload: DragPayload): string {
  return JSON.stringify(payload);
}

/**
 * Разбирает payload из строки `dataTransfer.getData`. Возвращает `null` при
 * невалидном/чужом содержимом (никогда не бросает) — вызывающая сторона просто
 * игнорирует такое перетаскивание.
 */
export function decodeDragPayload(raw: string): DragPayload | null {
  if (raw === "") {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) {
    return null;
  }
  const obj = parsed as Record<string, unknown>;
  if (!isPanelSource(obj.source) || typeof obj.dir !== "string" || !Array.isArray(obj.entries)) {
    return null;
  }
  if (obj.entries.length === 0 || !obj.entries.every(isDragEntry)) {
    return null;
  }
  return { source: obj.source, dir: obj.dir, entries: obj.entries };
}

/**
 * Совпадают ли источник и директория payload с приёмником — тогда drop = no-op
 * (копирование в ту же директорию того же источника бессмысленно).
 */
export function isSameLocation(
  payload: DragPayload,
  targetSource: PanelSource,
  targetDir: string,
): boolean {
  if (payload.dir !== targetDir) {
    return false;
  }
  if (payload.source.kind !== targetSource.kind) {
    return false;
  }
  if (payload.source.kind === "remote" && targetSource.kind === "remote") {
    return payload.source.alias === targetSource.alias;
  }
  if (payload.source.kind === "mtp" && targetSource.kind === "mtp") {
    return (
      payload.source.deviceId === targetSource.deviceId &&
      payload.source.storageId === targetSource.storageId
    );
  }
  return true;
}
