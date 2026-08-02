/**
 * Обёртка над системным буфером обмена (`@tauri-apps/plugin-clipboard-manager`).
 *
 * Не путать с внутренним буфером copy/cut/paste записей ({@link
 * DualPanelManager} `clipboard`-state) — тот хранит выделенные {@link
 * FileEntry} для операций между панелями и никак не связан с системным
 * буфером ОС. Этот сервис — единственная точка записи текста в системный
 * буфер (напр. «Копировать полный путь»).
 */
import { writeText } from "@tauri-apps/plugin-clipboard-manager";

/** Копирует текст в системный буфер обмена. */
export async function copyTextToClipboard(text: string): Promise<void> {
  await writeText(text);
}
