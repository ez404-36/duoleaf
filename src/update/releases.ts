/**
 * Ссылки и действия, связанные со страницей релизов Duoleaf.
 * Сервис изолирует плагин opener от UI-слоя.
 */
import { openUrl } from "@tauri-apps/plugin-opener";

export const RELEASES_URL = "https://github.com/ez404-36/duoleaf/releases";

/** Открывает все публичные релизы приложения в браузере по умолчанию. */
export async function openReleasesPage(): Promise<void> {
  await openUrl(RELEASES_URL);
}
