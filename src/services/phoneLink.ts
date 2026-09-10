/**
 * Сервис канала Phone Link: команды жизненного цикла и подписка на события
 * трансферов (`phoneLink://event`). Паттерн зеркалит `services/dirSize`
 * (валидация payload на границе через type guards `@/types/phoneLink`).
 */
import { listen } from "@tauri-apps/api/event";
import type { PhoneDirSnapshot, PhoneLinkEvent, PhoneLinkStatus } from "@/types/phoneLink";
import { isPhoneDirSnapshot, isPhoneLinkEvent, isPhoneLinkStatus } from "@/types/phoneLink";
import { invokeCommand } from "@/services/command";

/** Запускает канал с корневой директорией песочницы `root` (local-путь). */
export async function startPhoneLink(root: string): Promise<PhoneLinkStatus> {
  const status = await invokeCommand<unknown>("phone_link_start", { root });
  if (!isPhoneLinkStatus(status)) {
    throw new Error("phone_link_start: некорректный статус канала");
  }
  return status;
}

/** Останавливает канал вручную (идемпотентно). */
export async function stopPhoneLink(): Promise<void> {
  await invokeCommand("phone_link_stop");
}

/** Текущий статус канала (запущен ли, эндпоинты с QR, корень, idle). */
export async function fetchPhoneLinkStatus(): Promise<PhoneLinkStatus> {
  const status = await invokeCommand<unknown>("phone_link_status");
  if (!isPhoneLinkStatus(status)) {
    throw new Error("phone_link_status: некорректный статус канала");
  }
  return status;
}

/** Подменяет корень песочницы на лету (QR/токен не меняются). */
export async function setPhoneLinkRoot(root: string): Promise<PhoneLinkStatus> {
  const status = await invokeCommand<unknown>("phone_link_set_root", { root });
  if (!isPhoneLinkStatus(status)) {
    throw new Error("phone_link_set_root: некорректный статус канала");
  }
  return status;
}

/**
 * Подписывается на события канала (upload/download прогресс, остановка).
 * Возвращает функцию отписки.
 */
export async function listenPhoneLinkEvents(
  onEvent: (event: PhoneLinkEvent) => void,
): Promise<() => void> {
  return listen("phoneLink://event", (event) => {
    // Некорректный payload молча отбрасывается на границе: рассинхрон
    // контракта не должен ронять UI-подписку целиком.
    if (isPhoneLinkEvent(event.payload)) {
      onEvent(event.payload);
    }
  });
}

/**
 * Последний снимок расшаренной папки телефона.
 * `null` — телефон ещё не расшарил папку (или канал остановлен).
 */
export async function fetchPhoneDir(): Promise<PhoneDirSnapshot | null> {
  const snapshot = await invokeCommand<unknown>("phone_link_phone_dir");
  if (snapshot === null || snapshot === undefined) {
    return null;
  }
  if (!isPhoneDirSnapshot(snapshot)) {
    throw new Error("phone_link_phone_dir: некорректный снимок папки");
  }
  return snapshot;
}

/**
 * Запрашивает файл у телефона (read-only) и возвращает его байты.
 * Байты приходят через Tauri IPC как `number[]` — конвертируем в Uint8Array.
 */
export async function fetchPhoneFile(path: string): Promise<Uint8Array> {
  const bytes = await invokeCommand<unknown>("phone_link_fetch_phone_file", { path });
  if (!Array.isArray(bytes) || bytes.some((b) => typeof b !== "number")) {
    throw new Error("phone_link_fetch_phone_file: некорректный ответ");
  }
  return new Uint8Array(bytes as number[]);
}
