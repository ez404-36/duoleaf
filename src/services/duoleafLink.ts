/**
 * Сервис канала Phone Link: команды жизненного цикла и подписка на события
 * трансферов (`duoleafLink://event`). Паттерн зеркалит `services/dirSize`
 * (валидация payload на границе через type guards `@/types/duoleafLink`).
 */
import { listen } from "@tauri-apps/api/event";
import type { DeviceDirSnapshot, DuoleafLinkEvent, DuoleafLinkStatus } from "@/types/duoleafLink";
import { isDeviceDirSnapshot, isDuoleafLinkEvent, isDuoleafLinkStatus } from "@/types/duoleafLink";
import { invokeCommand } from "@/services/command";

/**
 * Дефолтный порт веб-интерфейса канала Phone Link.
 *
 * 46000 выбран как «тихий» порт: не назначен IANA, лежит НИЖЕ эфемерного
 * диапазона (49152+, где ОС случайно раздаёт порты клиентским соединениям),
 * вдали от популярных dev-портов (3000/5000/8000/8080/…) и KDE Connect
 * (1716). Если порт занят, старт канала вернёт ошибку — тогда можно
 * очистить поле (пусто = ОС выберет свободный сама).
 */
export const DEFAULT_DUOLEAF_LINK_PORT = 46000;

/** Запускает канал с корневой директорией песочницы `root` (local-путь). */
export async function startDuoleafLink(
  root: string,
  port?: number,
): Promise<DuoleafLinkStatus> {
  // `port: null` → backend `Option<u16>` = None → bind на порт 0 (ОС сама).
  const status = await invokeCommand<unknown>("duoleaf_link_start", {
    root,
    port: port ?? null,
  });
  if (!isDuoleafLinkStatus(status)) {
    throw new Error("duoleaf_link_start: некорректный статус канала");
  }
  return status;
}

/** Останавливает канал вручную (идемпотентно). */
export async function stopDuoleafLink(): Promise<void> {
  await invokeCommand("duoleaf_link_stop");
}

/** Текущий статус канала (запущен ли, эндпоинты с QR, корень, idle). */
export async function fetchDuoleafLinkStatus(): Promise<DuoleafLinkStatus> {
  const status = await invokeCommand<unknown>("duoleaf_link_status");
  if (!isDuoleafLinkStatus(status)) {
    throw new Error("duoleaf_link_status: некорректный статус канала");
  }
  return status;
}

/** Подменяет корень песочницы на лету (QR/токен не меняются). */
export async function setDuoleafLinkRoot(root: string): Promise<DuoleafLinkStatus> {
  const status = await invokeCommand<unknown>("duoleaf_link_set_root", { root });
  if (!isDuoleafLinkStatus(status)) {
    throw new Error("duoleaf_link_set_root: некорректный статус канала");
  }
  return status;
}

/**
 * Подписывается на события канала (upload/download прогресс, остановка).
 * Возвращает функцию отписки.
 */
export async function listenDuoleafLinkEvents(
  onEvent: (event: DuoleafLinkEvent) => void,
): Promise<() => void> {
  return listen("duoleafLink://event", (event) => {
    // Некорректный payload молча отбрасывается на границе: рассинхрон
    // контракта не должен ронять UI-подписку целиком.
    if (isDuoleafLinkEvent(event.payload)) {
      onEvent(event.payload);
    }
  });
}

/**
 * Последний снимок расшаренной папки телефона.
 * `null` — телефон ещё не расшарил папку (или канал остановлен).
 */
export async function fetchDeviceDir(): Promise<DeviceDirSnapshot | null> {
  const snapshot = await invokeCommand<unknown>("duoleaf_link_device_dir");
  if (snapshot === null || snapshot === undefined) {
    return null;
  }
  if (!isDeviceDirSnapshot(snapshot)) {
    throw new Error("duoleaf_link_device_dir: некорректный снимок папки");
  }
  return snapshot;
}

/**
 * Запрашивает файл у телефона (read-only) и возвращает его байты.
 * Байты приходят через Tauri IPC как `number[]` — конвертируем в Uint8Array.
 */
export async function fetchDeviceFile(path: string): Promise<Uint8Array> {
  const bytes = await invokeCommand<unknown>("duoleaf_link_fetch_device_file", { path });
  if (!Array.isArray(bytes) || bytes.some((b) => typeof b !== "number")) {
    throw new Error("duoleaf_link_fetch_device_file: некорректный ответ");
  }
  return new Uint8Array(bytes as number[]);
}
