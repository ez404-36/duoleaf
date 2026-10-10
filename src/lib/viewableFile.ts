/**
 * Гейтинг встроенного просмотрщика F3 по уже известным метаданным записи.
 *
 * Просмотрщик сам различает текст и бинарные данные, но для кнопки/шортката
 * нужно отсечь заранее известные форматы, которые Duoleaf не показывает
 * содержательно: офисные документы, медиа, архивы, исполняемые файлы и шрифты.
 * Расширения без явной записи остаются разрешёнными: их фактический тип
 * определяет эвристика просмотрщика (текст или hex-превью).
 */
import type { FileEntry } from "@/types/sftp";
import type { PanelSource } from "@/types/panel";
import { extensionOf } from "./fileIconMap";

/**
 * Зеркало backend-константы `core::viewer::DEFAULT_VIEW_LIMIT` (8 МиБ).
 * Нужна заранее, чтобы «Просмотр» не включался для заведомо нечитаемого файла.
 */
export const VIEWER_SIZE_LIMIT = 8 * 1024 * 1024;

/**
 * Известные расширения без содержательного встроенного просмотра. Список
 * шире `image_mime` в backend: например, ICO/TIFF будут показаны лишь как hex,
 * поэтому для кнопки «Просмотр» они тоже не поддерживаются.
 */
const UNSUPPORTED_EXTENSIONS: ReadonlySet<string> = new Set([
  // Архивы и пакеты.
  "zip", "tar", "gz", "tgz", "bz2", "xz", "7z", "rar", "zst", "deb", "rpm", "apk",
  // Документы/презентации/таблицы вне текстового просмотра.
  "doc", "docx", "odt", "pdf", "epub", "xls", "xlsx", "ods", "ppt", "pptx", "odp",
  // Медиа.
  "mp4", "mkv", "mov", "avi", "webm", "flv", "wmv", "m4v", "mp3", "wav", "flac",
  "ogg", "m4a", "aac", "opus",
  // Бинарные образы/приложения/модули и шрифты.
  "exe", "dll", "so", "bin", "iso", "wasm", "ttf", "otf", "woff", "woff2",
  // Изображения, которые `core::viewer::image_mime` не рендерит.
  "ico", "tiff", "avif", "heic",
]);

/** Изображения, которые встроенный просмотрщик показывает как картинку, а не текст. */
const IMAGE_EXTENSIONS: ReadonlySet<string> = new Set([
  "png", "jpg", "jpeg", "gif", "webp", "bmp", "svg",
]);

/** Минимум метаданных, нужный для решения о редактировании. */
export type EditableFileRef = Pick<FileEntry, "name" | "kind" | "size">;

/**
 * Может ли запись быть открыта встроенным просмотрщиком без внешнего
 * приложения. Для файлов без известного бинарного расширения возвращается
 * `true`: фактическую текстовость знает только просмотрщик после чтения.
 */
export function canViewInApp(entry: FileEntry): boolean {
  if (entry.kind === "directory" || entry.kind === "other") {
    return false;
  }
  if (entry.size !== null && entry.size > VIEWER_SIZE_LIMIT) {
    return false;
  }
  const extension = extensionOf(entry.name);
  return extension === null || !UNSUPPORTED_EXTENSIONS.has(extension);
}

/**
 * Доступно ли содержательное редактирование во встроенном редакторе. Он пишет
 * только локальный текст, поэтому картинки, заведомо бинарные форматы,
 * специальные записи и remote/MTP отключаются сразу. Неизвестное расширение
 * остаётся разрешённым: фактическую текстовость определяет `viewFile`.
 */
export function canEditInApp(entry: EditableFileRef, source: PanelSource): boolean {
  if (source.kind !== "local" || entry.kind === "directory" || entry.kind === "other") {
    return false;
  }
  if (entry.size !== null && entry.size > VIEWER_SIZE_LIMIT) {
    return false;
  }
  const extension = extensionOf(entry.name);
  return (
    (extension === null ||
      (!UNSUPPORTED_EXTENSIONS.has(extension) && !IMAGE_EXTENSIONS.has(extension)))
  );
}
