/**
 * Дефолтные зависимости DualPanelManager, связывающие UI с fs-сервисом (Tauri).
 * Prompt/confirm — временные реализации до появления кастомных диалогов
 * (кандидаты в docs/ui-conventions.md). НЕ импортируется в тестах компонента —
 * тесты подают собственные фейки.
 */
import type { FileEntry } from "@/types/sftp";
import type { PanelSource } from "@/types/panel";
import type { DualPanelDeps } from "./DualPanelManager";
import * as fs from "@/services/fs";
import { joinPath } from "@/lib/fsPath";

/**
 * Копирует/перемещает записи между источниками через backend-команду
 * `fs_copy_entry` (все 4 направления). Директории: создаётся приёмник +
 * рекурсивный обход содержимого (рекурсия ограничена одним уровнем вложенности
 * на UI-стороне в MVP; глубокую рекурсию берёт на себя пост-MVP).
 */
async function copyEntries(
  from: PanelSource,
  to: PanelSource,
  fromDir: string,
  toDir: string,
  entries: readonly FileEntry[],
  move: boolean,
): Promise<void> {
  for (const entry of entries) {
    const srcPath = joinPath(fromDir, entry.name);
    const dstPath = joinPath(toDir, entry.name);
    if (entry.kind === "directory") {
      // Создаём директорию-приёмник и копируем её файлы верхнего уровня.
      await fs.makeDir(to, dstPath);
      const children = await fs.listDir(from, srcPath);
      const files = children.filter((c) => c.kind !== "directory");
      for (const child of files) {
        await fs.copyEntry(
          fs.endpointOf(from, joinPath(srcPath, child.name)),
          fs.endpointOf(to, joinPath(dstPath, child.name)),
          false,
        );
      }
    } else {
      await fs.copyEntry(fs.endpointOf(from, srcPath), fs.endpointOf(to, dstPath), move);
    }
  }
}

/** Строит дефолтные зависимости на основе fs-сервиса. */
export function makeDefaultPanelDeps(): DualPanelDeps {
  return {
    loadDir: (source, path) => fs.listDir(source, path),
    viewFile: (source, path) => {
      if (source.kind === "local") {
        return fs.viewLocalFile(path);
      }
      return Promise.reject(new Error("Просмотр remote-файлов подключается позже"));
    },
    makeDir: (source, path) => fs.makeDir(source, path),
    deletePath: (source, path, isDir) => fs.deletePath(source, path, isDir),
    copyEntries,
    setAttrs: (source, path, change) => fs.setAttrs(source, path, change),
    readLink: (source, path) => fs.readLink(source, path),
    promptName: (title) => Promise.resolve(globalThis.prompt?.(title) ?? null),
    confirm: (message) => Promise.resolve(globalThis.confirm?.(message) ?? false),
  };
}
