/**
 * Ссылки и действия, связанные со страницами релизов Duoleaf на GitHub.
 * Сервис изолирует плагин opener от UI-слоя.
 */
import { openUrl } from "@tauri-apps/plugin-opener";

const RELEASE_TAG_URL_BASE = "https://github.com/ez404-36/duoleaf/releases/tag";

/** URL страницы конкретного релиза. Релизы Duoleaf тегируются как `v{version}`. */
export function releasePageUrl(version: string): string {
  return `${RELEASE_TAG_URL_BASE}/v${version}`;
}

/** Открывает страницу найденного релиза в браузере по умолчанию. */
export async function openReleasePage(version: string): Promise<void> {
  await openUrl(releasePageUrl(version));
}
