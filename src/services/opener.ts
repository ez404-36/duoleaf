/**
 * Открытие локального файла приложением, ассоциированным ОС с его типом.
 * Сервис изолирует плагин opener от UI-слоя и зависимостей менеджера.
 */
import { openPath } from "@tauri-apps/plugin-opener";

/** Открывает файл по локальному пути приложением по умолчанию. */
export async function openFileWithDefaultApp(path: string): Promise<void> {
  await openPath(path);
}
